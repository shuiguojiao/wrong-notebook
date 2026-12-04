import { NextResponse } from "next/server";
import { imageDataUrl } from "@/lib/image-storage";
import { prisma } from "@/lib/prisma";
import { getAIService } from "@/lib/ai";
import { notFound, badRequest, internalError, taskAlreadyRunning } from "@/lib/api-errors";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { createLogger } from "@/lib/logger";
import { describeQuestion, findRunningTask, reserveBackgroundTask, runReservedTask } from "@/lib/background-tasks";
import { serializeWrite } from "@/lib/db-write-queue";
import { consumeAiQuota } from "@/lib/ai-quota";
import { checkSavedQuestion, parseCheckIssues } from "@/lib/question/check-store";
import { withRecoverableResponse } from "@/lib/recoverable-response";
import { sanitizeFigureSvg } from "@/lib/figure-svg";

const logger = createLogger('api:error-items:figure');

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/error-items/:id/figure
 * 用原题图片让 AI 重新判断是否有配图，并重绘 SVG 配图后保存
 */
async function handlePost(
    _req: Request,
    { user, params }: RouteContext & AuthenticatedContext
) {
    const { id } = await params;

    try {
        const item = await prisma.errorItem.findUnique({
            where: { id },
            select: { userId: true, shortId: true, originalImageUrl: true, questionText: true, checkIssues: true,
                questionRegions: { where: { page: { userId: user.id } }, orderBy: { order: "asc" }, take: 1, select: { page: { select: { imageUrl: true } } } } },
        });
        if (!item || item.userId !== user.id) {
            return notFound("Item not found");
        }

        // 按需把本地文件或旧 Base64 还原为 data URL；文字录入的题目可能没有原图，无法重绘
        // 补全后仍缺的共用图可能位于小问裁剪外，使用同一题所属的整页出处。
        const sharedFigure = parseCheckIssues(item.checkIssues).some(issue => issue.code === "missing_figure" && issue.evidence === "stem_needs_figure" && !issue.dismissed && !issue.resolved);
        const imageUrl = sharedFigure ? item.questionRegions?.[0]?.page.imageUrl || item.originalImageUrl : item.originalImageUrl;
        const match = (await imageDataUrl(imageUrl || '')).match(/^data:([^;]+);base64,([\s\S]+)$/);
        if (!match) {
            return badRequest("NO_ORIGINAL_IMAGE");
        }

        // 按目标防重复：同一错题同一时刻只允许一个「重绘配图」任务（reserve 失败返回 409，不扣额度、不调用 AI）
        const target = `error-item:${id}:figure`;
        const handle = reserveBackgroundTask({
            userId: user.id,
            kind: 'figure',
            subject: describeQuestion(item),
            link: `/error-items/${id}`,
            target,
        });
        if (!handle) {
            return taskAlreadyRunning(findRunningTask(user.id, target) ?? { id: '', kind: 'figure', startedAt: '', target });
        }

        const limited = await serializeWrite(() => consumeAiQuota(user, 'figure'));
        if (limited) {
            handle.cancel();
            return limited;
        }

        const updated = await runReservedTask(handle, () =>
            getAIService().generateFigureSvg(match[2], match[1], item.questionText).then((figure) =>
                prisma.errorItem.update({
                    where: { id },
                    data: { hasFigure: figure.hasFigure, figureSvg: figure.figureSvg },
                    select: { hasFigure: true, figureSvg: true },
                })
            )
        );

        await checkSavedQuestion(id);
        logger.info({ errorItemId: id, hasFigure: updated.hasFigure, svgLength: updated.figureSvg?.length ?? 0 }, 'Figure regenerated');
        return NextResponse.json(updated);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        logger.error({ error: message }, 'Error regenerating figure');
        // AI 错误码交给前端映射为提示文案
        return internalError(message.startsWith('AI_') ? message.split(':')[0] : "Failed to regenerate figure");
    }
}

/** 耗时 AI 请求：浏览器中断连接后，前端可通过 /api/requests/:id 取回响应 */
export const POST = withRecoverableResponse(withUser(handlePost));

/** 按需读取配图，列表仅携带此接口地址，不加载原图或解答。 */
export const GET = withUser(async (_req, { user, params }: RouteContext & AuthenticatedContext) => {
    const { id } = await params;
    const item = await prisma.errorItem.findFirst({ where: { id, userId: user.id }, select: { figureSvg: true } });
    if (!item) return notFound("Item not found");
    return NextResponse.json({ svg: sanitizeFigureSvg(item.figureSvg) }, { headers: { 'Cache-Control': 'private, no-store' } });
});
