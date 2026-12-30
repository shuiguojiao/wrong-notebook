import { NextResponse } from "next/server";
import { mapImageFields, portableImage } from "@/lib/image-storage";
import { getErrorMessage } from "@/lib/error-message";
import { prisma } from "@/lib/prisma";
import { resolveUser } from "@/lib/api-handler";
import { internalError, badRequest, forbidden, taskAlreadyRunning } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { findRunningTask, reserveBackgroundTask } from "@/lib/background-tasks";
import { importSpeeches } from "@/lib/tts/speech-cache";
import { parseBackupFile } from "@/lib/backup/format";
import { normalizeBackupForImport } from "@/lib/backup/import-parser";
import { importBackupData, scheduleImportMasteryEvaluation } from "@/lib/backup/import-writer";

const logger = createLogger('api:import');

export async function POST(req: Request) {
    const resolved = await resolveUser();
    if ("error" in resolved) return resolved.error;
    const { user, session } = resolved;

    const { searchParams } = new URL(req.url);
    const importAll = searchParams.get('all') === 'true';

    // 只有管理员可以导入全部数据
    if (importAll && session.user.role !== 'admin') {
        return forbidden("Admin role required");
    }

    try {
        const contentLength = req.headers.get('content-length');
        if (contentLength && parseInt(contentLength, 10) > 50 * 1024 * 1024) {
            return badRequest("Request body too large (max 50MB)");
        }

        const rawBody: unknown = await req.json();
        const parsed = parseBackupFile(rawBody);
        if (!parsed.success) {
            return badRequest("Invalid import data format");
        }
        // 第 28 版按用户与日期合并伙伴手账，旧备份不改动伙伴设置和已有手账。
        if (!importAll && parsed.data.companionLessons?.some(lesson => lesson.userId !== parsed.data.user.id)) {
            return badRequest("Invalid companion lesson owner");
        }
        // 第 25 版支持只含首轮点评的教练记录，兼容第 24 版的完整改答。
        // 第 23 版恢复变式复习设置与记录；旧备份缺省开启。
        // 第 22 版恢复错因与下次注意，旧备份缺省为空。
        // 第 21 版可恢复设备通知渠道与时间；设备订阅、密钥与投递账本留在原实例。
        // 第 20 版按 ID 合并奖励账目，并恢复周目标与奖励偏好。
        // 第 18 版同时恢复试卷作答、照片、问题页、定位缓存及练习关联。
        // 第 17 版可选的存量展示账本与 checkIssues 元数据兼容恢复；同日额度只取较大值。
        // 第 17 版恢复出处页、区域关联及检查记录；≤16 版本缺省为无出处、未检查。
        // 第 16 版恢复 confidence 与手动调整；导入事务末尾统一重放，兼容所有 ≤15 版本。
        // 第 15 版恢复手写答案图片及转写；旧版缺省 null，图片随可移植备份落盘。
        // 第 14 版同时恢复问题反馈；旧版没有该数据时跳过。
        // 第 13 版恢复提醒偏好与凭据；旧版默认关闭，发送账本不被备份重置。
        // 只接受携带内容的可移植图片，禁止通过备份引用本机其他用户的文件。
        const body = await mapImageFields(parsed.data, portableImage);

        // 非管理员模式：验证导出数据属于当前用户
        if (!importAll && body.user.email !== user.email) {
            return badRequest("Import data does not belong to current user");
        }

        // 作答判题原图与整页照片统一经过 mapImageFields 校验和导入。
        const normalized = normalizeBackupForImport(body, body.user.email === user.email);

        // 按目标防重复：同一用户同一时刻只允许一个数据导入任务（reserve 失败返回 409，不写库）
        const target = `user:${user.id}:data-import`;
        const handle = reserveBackgroundTask({
            userId: user.id,
            kind: 'data_import',
            target,
        });
        if (!handle) {
            return taskAlreadyRunning(findRunningTask(user.id, target) ?? { id: '', kind: 'data_import', startedAt: '', target });
        }

        try {
            // 使用事务确保数据一致性
            const { stats, masteryIds } = await prisma.$transaction(
                (tx) => importBackupData({ tx, user, importAll, normalized }),
                { timeout: 60000 },
            );

            scheduleImportMasteryEvaluation(masteryIds);
            // 语音缓存不在数据库中，数据导入成功后再写入；失败只记录日志，不影响已导入的数据
            stats.ttsSpeechesImported = await importSpeeches(body.ttsSpeeches).catch((error: unknown) => {
                logger.warn({ error }, 'Failed to import TTS speeches');
                return 0;
            });
            handle.succeed();

            logger.info({
                userId: user.id,
                scope: importAll ? 'all' : 'user',
                ...stats,
            }, 'Data import completed');

            return NextResponse.json({
                success: true,
                stats,
            });
        } catch (error) {
            handle.fail(error);
            throw error;
        }
    } catch (error) {
        if (getErrorMessage(error) === 'LOCAL_IMAGE_REFERENCE_NOT_PORTABLE') return badRequest('Invalid image in backup');
        // Prisma 异常可能包含写入参数，其中有提醒凭据，不记录异常对象。
        logger.error({ userId: user.id, result: 'failed' }, 'Import failed');
        return internalError("Failed to import data");
    }
}
