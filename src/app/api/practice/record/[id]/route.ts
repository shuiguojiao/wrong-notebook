import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { notFound, internalError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { getPracticeRecord } from "@/lib/practice-history";
import { syncReviewState } from "@/lib/review-state";
import { scheduleMasteryEvaluation } from "@/lib/mastery";

const logger = createLogger('api:practice:record:id');

type RouteContext = { params: Promise<{ id: string }> };

/**
 * DELETE /api/practice/record/:id
 * 删除一条举一反三记录（用于更正录错的结果），并重新评估原题掌握概率
 */
async function handleDelete(
    _req: Request,
    ctx: AuthenticatedContext & RouteContext
) {
    const { user } = ctx;
    const { id } = await ctx.params;

    const record = await prisma.practiceRecord.findUnique({ where: { id }, select: { userId: true, errorItemId: true, source: true } });
    if (!record || record.userId !== user.id) {
        return notFound("Practice record not found");
    }

    await prisma.$transaction(async db => {
        await db.practiceRecord.delete({ where: { id } });
        if (record.errorItemId && record.source !== 'review_retry') await syncReviewState(db, record.errorItemId);
    });
    if (record.errorItemId && record.source !== 'review_retry') {
        scheduleMasteryEvaluation([record.errorItemId]);
    }

    return NextResponse.json({ success: true });
}

export const DELETE = withUser<RouteContext>(async (req, ctx) => {
    try {
        return await handleDelete(req, ctx);
    } catch (error) {
        logger.error({ error }, 'Error deleting practice record');
        return internalError("Failed to delete practice record");
    }
});

/** 只读回看本人作答。 */
export const GET = withUser<RouteContext>(async (_req, { user, params }) => {
    const { id } = await params;
    const record = await getPracticeRecord(user.id, id);
    return record ? NextResponse.json(record) : notFound("Practice record not found");
});
