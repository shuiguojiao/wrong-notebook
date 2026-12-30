import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { mapImageFields } from "@/lib/image-storage";
import { prisma } from "@/lib/prisma";
import { resolveUser } from "@/lib/api-handler";
import { internalError, forbidden } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getAppTimeZone } from "@/lib/config";
import { formatDateTime } from "@/lib/date-time";
import { normalizeFigureAlign, normalizeFigureScale } from "@/lib/figure-scale";
import { normalizeCustomAnswerSpacePx } from "@/lib/exam/exam-answer-space";
import { normalizeExamScore } from "@/lib/exam/exam-score";
import { exportSpeeches } from "@/lib/tts/speech-cache";
import { sortTagsByParent } from "@/lib/tags/tag-hierarchy";
import { collectExtensions } from "@/lib/backup-extensions";
import { createImageExporter } from "@/lib/backup/image-export";
import { BACKUP_VERSION, backupReportSchema, backupSourcePageSchema } from "@/lib/backup/format";
import type { BackupFile } from "@/lib/backup/format";

const logger = createLogger('api:export');

export async function GET(req: Request) {
    const resolved = await resolveUser();
    if ("error" in resolved) return resolved.error;
    const { user, session } = resolved;

    const { searchParams } = new URL(req.url);
    const exportAll = searchParams.get('all') === 'true';

    // 只有管理员可以导出全部数据
    if (exportAll && session.user.role !== 'admin') {
        return forbidden("Admin role required");
    }

    try {
        const userFilter = exportAll ? {} : { userId: user.id };

        const subjects = await prisma.subject.findMany({
            where: userFilter,
        });

        // 系统标签按 tagSet 分组导出，避免不同体系的系统标签混淆
        const systemTags = await prisma.knowledgeTag.findMany({
            where: {
                isSystem: true,
            },
        });
        const customTags = await prisma.knowledgeTag.findMany({
            where: {
                ...userFilter,
                isSystem: false,
            },
        });

        const errorItems = await prisma.errorItem.findMany({
            where: userFilter,
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            include: {
                tags: true,
            },
        });

        const sourcePages = await prisma.sourcePage.findMany({ where: userFilter, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
        const questionRegions = await prisma.questionRegion.findMany({
            where: { errorItem: userFilter },
            orderBy: [{ errorItemId: 'asc' }, { order: 'asc' }, { id: 'asc' }],
        });

        const problemReports = await prisma.problemReport.findMany({ where: userFilter });

        const reviewSchedules = await prisma.reviewSchedule.findMany({
            where: exportAll
                ? { errorItem: { userId: { not: undefined } } }
                : { errorItem: { userId: user.id } },
        });

        const practiceRecords = await prisma.practiceRecord.findMany({
            where: userFilter,
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });

        const examPapers = await prisma.examPaper.findMany({
            where: userFilter,
            include: {
                questions: { orderBy: { order: 'asc' } },
            },
        });

        const rewardEntries = await prisma.rewardEntry.findMany({ where: userFilter, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
        const companionLessons = await prisma.companionLesson.findMany({ where: userFilter, orderBy: [{ dayKey: 'asc' }, { id: 'asc' }] });

        const examAttempts = await prisma.examAttempt.findMany({
            where: userFilter, include: { answers: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        });

        const paperGroups = await prisma.paperGroup.findMany({
            where: userFilter,
        });

        // 未完成的多题批次（分题草稿、分题失败、已开始但仍有题未入库），version 6 起导出
        const pendingBatchWhere = { ...userFilter, OR: [{ status: { not: 'started' } }, { tasks: { some: { status: { not: 'saved' } } } }] } satisfies Prisma.ImportBatchWhereInput;
        const importBatches = await prisma.importBatch.findMany({
            where: pendingBatchWhere,
            select: {
                id: true, clientRequestId: true, userId: true, source: true, splitter: true, status: true, mode: true, language: true,
                subjectId: true, targetSubjectId: true, paperLevel: true, sourceText: true, imageData: true, imageInfo: true, draft: true,
                error: true, attempts: true, createdAt: true, startedAt: true, finishedAt: true,
            },
            orderBy: { createdAt: 'asc' },
        });

        // 尚未处理的识别导入任务（待校对草稿、失败可重试的任务）；单独的已保存任务只是记录，不导出。
        // 未完成批次中已保存的题一并导出（含所关联的错题），恢复后批次的题数、已保存数与题目链接保持不变
        const importTasks = await prisma.importTask.findMany({
            // 直接按关联批次筛选，避免大量批次 ID 与否定条件组合触发 SQLite 参数上限。
            where: { ...userFilter, OR: [{ status: { not: 'saved' } }, { batch: { is: pendingBatchWhere } }] },
            select: {
                id: true, clientRequestId: true, userId: true, mode: true, status: true, language: true, subjectId: true, targetSubjectId: true,
                paperLevel: true, imageData: true, imageInfo: true, result: true, error: true, timings: true,
                attempts: true, createdAt: true, finishedAt: true, batchId: true, batchItemKey: true, inputText: true,
                errorItemId: true, duplicate: true,
            },
            orderBy: { createdAt: 'asc' },
        });

        // 与动画讲解文字一致的云端语音（MP3），导入后无需重新合成
        const ttsSpeeches = await exportSpeeches(errorItems.flatMap((item) => [
            ...(item.svgAnimation ? [{ language: 'zh' as const, svg: item.svgAnimation }] : []),
            ...(item.svgAnimationEn ? [{ language: 'en' as const, svg: item.svgAnimationEn }] : []),
        ]));

        // fork 项目注册的扩展数据（上游为空对象），导出文件版本 7 起携带
        const extensions = await collectExtensions({ userIds: exportAll ? null : [user.id] });

        const exportData = {
            version: BACKUP_VERSION,
            exportedAt: new Date().toISOString(),
            scope: exportAll ? 'all' : 'user',
            user: {
                id: user.id,
                email: user.email,
                name: user.name,
                educationStage: user.educationStage,
                enrollmentYear: user.enrollmentYear,
                gradeRecognitionMode: user.gradeRecognitionMode,
                fixedGradeSemester: user.fixedGradeSemester,
                role: user.role,
                confirmBeforeImport: user.confirmBeforeImport,
                questionDuplicateThreshold: user.questionDuplicateThreshold,
                masteryThreshold: user.masteryThreshold,
                reviewDailyMinutes: user.reviewDailyMinutes,
                reviewVariantsEnabled: user.reviewVariantsEnabled,
                weeklyGoalDays: user.weeklyGoalDays,
                rewardsEnabled: user.rewardsEnabled,
                companionEnabled: user.companionEnabled,
                enableGeogebra: user.enableGeogebra,
                enableSvgAnimation: user.enableSvgAnimation,
                themePreference: user.themePreference,
                // 设备授权只在当前实例有效，恢复后需主动重新开启每日提醒。
                reminderEnabled: user.reminderChannel === 'web_push' ? false : user.reminderEnabled,
                reminderChannel: user.reminderChannel,
                reminderCredential: user.reminderChannel === 'web_push' ? null : user.reminderCredential,
                reminderTime: user.reminderTime,
                reminderLastSentAt: user.reminderLastSentAt,
                reminderLastResult: user.reminderLastResult,
                integritySurfaceLedger: user.integritySurfaceLedger,
            },
            subjects,
            systemTags: sortTagsByParent(systemTags),
            customTags: sortTagsByParent(customTags),
            errorItems: errorItems.map((item) => ({
                ...item,
                mistakeCause: item.mistakeCause ?? null,
                coachStudy: item.coachStudy ?? null,
                mistakeLesson: item.mistakeLesson ?? null,
                reviewStage: item.reviewStage,
                reviewWrongStreak: item.reviewWrongStreak,
                nextReviewAt: item.nextReviewAt,
                reviewCompletedAt: item.reviewCompletedAt,
                reviewSyncedAt: item.reviewSyncedAt,
                reviewOverride: item.reviewOverride,
                reviewOverrideAt: item.reviewOverrideAt,
                figureScale: normalizeFigureScale(item.figureScale),
                figureAlign: normalizeFigureAlign(item.figureAlign),
                answerSpacePx: normalizeCustomAnswerSpacePx(item.answerSpacePx),
            })),
            sourcePages: sourcePages.map(page => backupSourcePageSchema.parse(page)),
            questionRegions,
            problemReports: problemReports.map(report => backupReportSchema.parse(report)),
            reviewSchedules,
            rewardEntries,
            companionLessons,
            // 保留仅有首轮点评的记录，不能按是否改答过滤。
            practiceRecords: practiceRecords.map((record) => ({ ...record, durationSec: record.durationSec ?? null, confidence: record.confidence ?? null, answerImageUrl: record.answerImageUrl ?? null, recognizedAnswer: record.recognizedAnswer ?? null, coachLog: record.coachLog ?? null, notes: record.notes ?? null, gradeReason: record.gradeReason ?? null })),
            examPapers: examPapers.map((paper) => ({
                ...paper,
                questions: paper.questions.map((question) => ({
                    ...question,
                    figureScale: normalizeFigureScale(question.figureScale),
                    figureAlign: normalizeFigureAlign(question.figureAlign),
                    answerSpacePx: normalizeCustomAnswerSpacePx(question.answerSpacePx),
                    score: normalizeExamScore(question.score ?? null),
                })),
            })),
            // 用量归属是本实例内部记录，不携带到其他实例；图片与重判次数完整导出。
            // 整页问题状态与定位缓存一并导出，图片遍历统一转为可移植 data URL。
            examAttempts: examAttempts.map(({ gradingUsageId: _usageId, ...attempt }) => attempt),
            paperGroups,
            ttsSpeeches,
            importTasks,
            importBatches,
            extensions,
        } satisfies BackupFile;

        logger.info({
            userId: user.id,
            scope: exportAll ? 'all' : 'user',
            subjectsCount: subjects.length,
            systemTagsCount: systemTags.length,
            customTagsCount: customTags.length,
            errorItemsCount: errorItems.length,
            reviewSchedulesCount: reviewSchedules.length,
            practiceRecordsCount: practiceRecords.length,
            examPapersCount: examPapers.length,
            importTasksCount: importTasks.length,
            importBatchesCount: importBatches.length,
            ttsSpeechesCount: ttsSpeeches.length,
        }, 'Data export completed');

        // 备份仍携带图片内容，不泄漏本机文件引用，旧版本也能读取。
        const images = createImageExporter();
        const portableData: BackupFile = await mapImageFields(exportData, images.read);
        if (images.missingImages > 0) portableData.missingImages = images.missingImages;
        const jsonString = JSON.stringify(portableData, null, 2);
        const filename = exportAll
            ? `wrong-notebook-export-all-${formatDateTime(new Date(), 'yyyy-MM-dd', getAppTimeZone())}.json`
            : `wrong-notebook-export-${formatDateTime(new Date(), 'yyyy-MM-dd', getAppTimeZone())}.json`;

        return new NextResponse(jsonString, {
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'X-Missing-Images': String(images.missingImages),
                'Content-Disposition': `attachment; filename="${filename}"`,
            },
        });
    } catch (error) {
        logger.error({ error, userId: user.id }, 'Export failed');
        return internalError("Failed to export data");
    }
}
