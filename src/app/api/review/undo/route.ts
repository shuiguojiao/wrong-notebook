import { NextResponse } from 'next/server';
import { z } from 'zod';
import { withUser } from '@/lib/api-handler';
import { isReviewAttemptSource } from '@/lib/review-source';
import { conflict, notFound, validationError } from '@/lib/api-errors';
import { scheduleMasteryEvaluation } from '@/lib/mastery';
import { runSerializedTransaction } from '@/lib/db-write-queue';
import { removeRewardsForRecord } from '@/lib/rewards/service';
import { reviewPlanOf } from '@/lib/review-schedule';
import { syncReviewState } from '@/lib/review-state';

const undoSchema = z.object({ recordId: z.string().trim().min(1).max(200) });

/** 撤销只接受本人一分钟内的最后一条复习记录；校验、删除和计划重算在同一事务内完成。 */
export const DELETE = withUser(async (req, { user }) => {
    const parsed = undoSchema.safeParse({ recordId: new URL(req.url).searchParams.get('recordId') });
    if (!parsed.success) return validationError('无效的复习记录', parsed.error.issues);

    const result = await runSerializedTransaction(async db => {
        const record = await db.practiceRecord.findFirst({
            where: { id: parsed.data.recordId, userId: user.id, errorItem: { userId: user.id } },
            select: { id: true, source: true, errorItemId: true, createdAt: true },
        });
        if (!record) return { error: notFound('未找到复习记录') };
        const age = Date.now() - record.createdAt.getTime();
        if (!isReviewAttemptSource(record.source) || !record.errorItemId || age < 0 || age > 60_000) {
            return { error: conflict('只能撤销刚刚保存的复习结果') };
        }
        const latest = await db.practiceRecord.findFirst({
            where: { userId: user.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], select: { id: true },
        });
        if (latest?.id !== record.id) return { error: conflict('已有新的作答记录，无法撤销') };
        await removeRewardsForRecord(db, user.id, record.id);
        await db.practiceRecord.delete({ where: { id: record.id } });
        const retry = record.source === 'review_retry';
        const state = retry ? await db.errorItem.findUniqueOrThrow({ where: { id: record.errorItemId }, select: {
            reviewStage: true, reviewWrongStreak: true, nextReviewAt: true, reviewCompletedAt: true,
        } }) : await syncReviewState(db, record.errorItemId);
        return { errorItemId: record.errorItemId, retry, reviewPlan: reviewPlanOf(state) };
    });
    if (result.error) return result.error;
    if (!result.retry) scheduleMasteryEvaluation([result.errorItemId]);
    return NextResponse.json({ success: true, reviewPlan: result.reviewPlan });
});
