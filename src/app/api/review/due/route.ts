import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError, badRequest } from "@/lib/api-errors";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, MIN_PAGE_SIZE } from "@/lib/constants/pagination";
import { reviewDueQuerySchema } from "@/lib/schemas/practice";
import { createLogger } from "@/lib/logger";
import { getMasteryThreshold } from "@/lib/mastery";
import { PRACTICE_RECORD_COUNT, masteryStatusOf } from "@/lib/mastery-status";
import { prisma } from "@/lib/prisma";
import { reviewQuestionPreview, reviewQuestionPreviewMarkdown } from '@/lib/question/review-preview';
import { getReviewQueue } from "@/lib/review-due";
import { canCoach, readCoachLog } from '@/lib/chinese-coach';
import { getDueStudyRetests } from '@/lib/coach-study-due';
import { reviewKind } from "@/lib/review-schedule";
import { shouldUseVariant } from "@/lib/review-variant";
import { isAIServiceConfigured } from "@/lib/ai";
import { isAiQuotaAvailable } from "@/lib/ai-quota";

const logger = createLogger('api:review:due');

/** 今日待复习：按分钟额度、优先级及科目轮流出题 */
async function handleGet(req: Request, { user }: AuthenticatedContext) {
    const { searchParams } = new URL(req.url);
    const parsedQuery = reviewDueQuerySchema.safeParse({
        subjectId: searchParams.get("subjectId") ?? undefined,
        page: searchParams.get("page") ?? undefined,
        pageSize: searchParams.get("pageSize") ?? undefined,
        format: searchParams.get("format") ?? undefined,
        mode: searchParams.get("mode") ?? undefined,
        itemId: searchParams.get("itemId") ?? undefined,
    });
    if (!parsedQuery.success) {
        return badRequest("Invalid query parameters");
    }
    const { subjectId } = parsedQuery.data;
    const page = Math.max(1, parsedQuery.data.page ?? 1);
    const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(MIN_PAGE_SIZE, parsedQuery.data.pageSize ?? DEFAULT_PAGE_SIZE));

    try {
        // 今日单科入口从全局额度快照筛选，和今天页、错题本封面保持一致。
        const { entries, ...budget } = await getReviewQueue(user.id, parsedQuery.data.mode === 'extra' ? subjectId : undefined, parsedQuery.data.mode,
            undefined, undefined, undefined, parsedQuery.data.itemId);
        const due = subjectId ? entries.filter(entry => entry.subjectId === subjectId) : entries;
        budget.estimatedMinutes = due.reduce((sum, entry) => sum + entry.estimatedSec, 0) / 60;
        if (parsedQuery.data.format === 'ids' || parsedQuery.data.format === 'overview') {
            const snapshot = due;
            const checkVariants = parsedQuery.data.format === 'ids' && parsedQuery.data.mode !== 'brave' && parsedQuery.data.mode !== 'single'
                && user.reviewVariantsEnabled && snapshot.length > 0;
            const questions = await prisma.errorItem.findMany({
                where: { userId: user.id, id: { in: snapshot.map(({ id }) => id) } },
                select: { id: true, questionText: true, ocrText: true, subjectId: true,
                    ...(parsedQuery.data.format === 'overview' ? { mistakeLesson: true } : {}),
                    ...(checkVariants ? { questionType: true, answerText: true } : {}),
                    subject: { select: { name: true, ...(checkVariants ? { subjectKey: true } : {}) } } },
            });
            const stages = new Map(snapshot.map(({ id, plan }) => [id, plan.stage]));
            const variantIds = new Set(checkVariants ? questions.filter(item => shouldUseVariant({
                reviewKind: reviewKind(item), reviewStage: stages.get(item.id) ?? 0, answerText: item.answerText,
                aiReady: true, enabled: checkVariants,
            })).map(item => item.id) : []);
            // 只在原调度已到期时插入换文复测。后续普通复习不抹掉待测状态，实际完成变式后结束。
            const candidates = checkVariants ? questions.filter(q => canCoach(q) && q.answerText?.trim()).map(q => q.id) : [];
            const pending = candidates.length ? await prisma.errorItem.findMany({
                where: { userId: user.id, id: { in: candidates } },
                select: { id: true, practiceRecords: {
                    where: { userId: user.id, OR: [{ coachLog: { not: null } }, { source: 'variant_review' }] },
                    orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true, coachLog: true },
                } },
            }) : [];
            const retests = new Set<string>();
            for (const { id, practiceRecords: [record] } of pending) {
                if (!record || readCoachLog(record.coachLog)?.start.status !== 'revise') continue;
                if (Date.now() - record.createdAt.getTime() < 48 * 3600_000) {
                    variantIds.delete(id);
                    continue;
                }
                retests.add(id);
                variantIds.add(id);
            }
            const variantsReady = variantIds.size > 0 && await isAiQuotaAvailable(user) && isAIServiceConfigured();
            const previews = new Map(questions.map(item => [item.id, {
                questionPreview: reviewQuestionPreview(item.questionText || item.ocrText),
                questionPreviewMarkdown: reviewQuestionPreviewMarkdown(item.questionText || item.ocrText),
                subjectId: item.subjectId, subjectName: item.subject?.name ?? null,
                ...(parsedQuery.data.format === 'overview' ? { mistakeLesson: item.mistakeLesson ?? null } : {}),
            }]));
            const studyRetests = parsedQuery.data.format === 'overview' ? {
                companionEnabled: !!user.companionEnabled,
                studyRetests: await getDueStudyRetests(user.id, subjectId),
                hasQuestions: snapshot.length > 0 || !!await prisma.errorItem.findFirst({ where: { userId: user.id }, select: { id: true } }),
            } : {};
            return NextResponse.json({ ...budget, ...studyRetests, items: snapshot.map(({ id, plan, estimatedSec }) => ({
                id, estimatedSec, nextReviewAt: plan.nextReviewAt, ...previews.get(id),
                ...(variantsReady && variantIds.has(id) ? { useVariant: true, ...(retests.has(id) ? { coachRetest: true } : {}) } : {}),
            })) });
        }
        const masteryThreshold = await getMasteryThreshold(user.id);

        const pageEntries = due.slice((page - 1) * pageSize, page * pageSize);
        const items = await prisma.errorItem.findMany({
            where: { id: { in: pageEntries.map(({ id }) => id) } },
            include: {
                subject: true,
                tags: true,
                _count: PRACTICE_RECORD_COUNT,
            },
        });
        const itemById = new Map(items.map((item) => [item.id, item]));

        return NextResponse.json({
            items: pageEntries.flatMap(({ id, plan }) => {
                const found = itemById.get(id);
                if (!found) return [];
                const { _count, coachStudy: _coachStudy, ...item } = found;
                void _coachStudy; // 含评分要点和未开放的复测题，只由复测接口处理后下发。
                return [{
                    ...item,
                    masteryStatus: masteryStatusOf(_count.practiceRecords, item.masteryProbability, masteryThreshold),
                    reviewStage: plan.stage,
                    nextReviewAt: plan.nextReviewAt,
                }];
            }),
            ...budget,
            total: due.length,
            page,
            pageSize,
            totalPages: Math.ceil(due.length / pageSize),
        });
    } catch (error) {
        logger.error({ error }, 'Failed to list due reviews');
        return internalError("Failed to list due reviews");
    }
}

export const GET = withUser(handleGet);
