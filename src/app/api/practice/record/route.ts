import { NextResponse } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withUser } from "@/lib/api-handler";
import type { AuthenticatedContext } from "@/lib/api-handler";
import { internalError, notFound, validationError } from "@/lib/api-errors";
import { createLogger } from "@/lib/logger";
import { PRACTICE_RESULTS, scheduleMasteryEvaluation } from "@/lib/mastery";
import { MAX_FIGURE_SVG_LENGTH, sanitizeFigureSvg } from "@/lib/figure-svg";
import { canCoach, storedCoachSchema } from "@/lib/chinese-coach";
import { reviewPlanOf } from "@/lib/review-schedule";
import { syncReviewState } from "@/lib/review-state";
import { answerImageSchema } from "@/lib/handwriting/image";
import { practiceRecordSourceSchema, reviewMistakeFields } from "@/lib/schemas/practice";
import { checkLegacyQuestion } from "@/lib/question/legacy-check";
import { storeImage } from "@/lib/image-storage";
import { runSerializedTransaction } from "@/lib/db-write-queue";
import { recordRewardsForPractice, rewardEntryResponse } from "@/lib/rewards/service";
import { isReviewAttemptSource } from "@/lib/review-source";
import { MAX_VARIANT_TOKEN_LENGTH, readReviewVariantToken } from "@/lib/practice/review-variant-token";

const logger = createLogger('api:practice:record');

const recordSchema = z.object({
    errorItemId: z.string().min(1).optional(),
    result: z.enum(PRACTICE_RESULTS as [string, ...string[]]).optional(),
    durationSec: z.number().int().min(0).max(2147483647).optional(),
    ...reviewMistakeFields,
    confidence: z.enum(['sure', 'unsure']).optional(),
    isCorrect: z.boolean().nullable().optional(),
    subject: z.string().max(50).nullable().optional(),
    difficulty: z.string().max(20).nullable().optional(),
    questionText: z.string().max(20000).nullable().optional(),
    answerText: z.string().max(20000).nullable().optional(),
    analysis: z.string().max(50000).nullable().optional(),
    figureSvg: z.string().max(MAX_FIGURE_SVG_LENGTH).nullable().optional(),
    userAnswer: z.string().max(5000).nullable().optional(),
    answerImage: answerImageSchema.nullable().optional(),
    recognizedAnswer: z.string().max(20000).nullable().optional(),
    notes: z.string().max(20000).nullable().optional(),
    coachLog: storedCoachSchema.optional(),
    gradeReason: z.string().max(20000).nullable().optional(),
    source: practiceRecordSourceSchema.optional(),
    variantToken: z.string().min(1).max(MAX_VARIANT_TOKEN_LENGTH).optional(),
    includeReviewPlan: z.boolean().optional(),
    takenAt: z.string().datetime({ offset: true }).optional(),
}).refine(data => !isReviewAttemptSource(data.source) || (!!data.errorItemId && ['correct', 'wrong'].includes(data.result ?? '')), {
    message: 'Review requires an item and a correct/wrong result',
}).refine(data => data.source !== 'variant_review' || !!data.variantToken, {
    path: ['variantToken'], message: 'Variant token is required',
});

async function handlePost(req: Request, { user }: AuthenticatedContext) {
    try {
        const parsed = recordSchema.safeParse(await req.json().catch(() => null));
        if (!parsed.success) {
            return validationError("Invalid practice record", parsed.error.issues);
        }
        const { errorItemId, variantToken } = parsed.data;
        let subject = parsed.data.subject;
        const source = parsed.data.source ?? 'practice';
        const retry = source === 'review_retry';
        const original = source === 'review' || retry;
        const review = isReviewAttemptSource(source);
        const variant = source === 'variant_review' && errorItemId && variantToken
            ? readReviewVariantToken(variantToken, user.id, errorItemId) : null;
        if (source === 'variant_review' && !variant) return validationError("Invalid variant token");
        const { difficulty, questionText, answerText, analysis, figureSvg: rawFigure } = variant ?? parsed.data;
        const figureSvg = sanitizeFigureSvg(rawFigure);
        // 兼容旧客户端只传 isCorrect 的情况
        const result = parsed.data.result
            ?? (parsed.data.isCorrect === true ? 'correct' : parsed.data.isCorrect === false ? 'wrong' : undefined);

        const userId = user.id;

        // 关联原题时校验归属，防止写入他人的错题
        if (errorItemId) {
            const item = await prisma.errorItem.findUnique({
                where: { id: errorItemId },
                select: { userId: true, questionType: true, subject: { select: { name: true, subjectKey: true } } },
            });
            if (!item || item.userId !== userId) {
                return notFound("Item not found");
            }
            if (parsed.data.coachLog && (source !== 'review' || !canCoach(item))) return validationError("Invalid coach record");
            subject ??= item.subject?.name ?? null;
        }

        const answerImageUrl = parsed.data.answerImage ? await storeImage(parsed.data.answerImage) : null;
        const isCorrect = result ? result === 'correct' : parsed.data.isCorrect;

        // 会话保存与计划读取在同一事务中完成，避免保存后查询失败导致客户端重试并重复记账。
        const saveRecord = async (db: Prisma.TransactionClient) => {
            const record = await db.practiceRecord.create({
                data: {
                    userId,
                    subject,
                    difficulty: original ? null : difficulty,
                    isCorrect,
                    source,
                    result,
                    durationSec: review ? parsed.data.durationSec ?? null : null,
                    confidence: review && !retry && result === 'correct' ? parsed.data.confidence ?? 'unsure' : null,
                    answerImageUrl,
                    recognizedAnswer: parsed.data.recognizedAnswer ?? null,
                    ...(errorItemId ? {
                        errorItemId,
                        questionText: original ? null : questionText,
                        answerText: original ? null : answerText,
                        analysis: original ? null : analysis,
                        figureSvg: original ? null : figureSvg,
                        wrongAnswerText: parsed.data.userAnswer ?? null,
                        notes: parsed.data.notes ?? null,
                        ...(source === 'review' && parsed.data.coachLog ? { coachLog: parsed.data.coachLog } : {}),
                        gradeReason: parsed.data.gradeReason ?? null,
                    } : {}),
                    ...(parsed.data.takenAt ? { createdAt: new Date(parsed.data.takenAt) } : {}),
                },
            });

            const rewards = (await recordRewardsForPractice(db, userId, record.id)).map(rewardEntryResponse);
            if (errorItemId) {
                let causeChanged = false;
                if (review && !retry && result === 'wrong') {
                    const { mistakeCause, mistakeLesson } = parsed.data;
                    const update: Prisma.ErrorItemUpdateInput = {};
                    if (mistakeLesson) update.mistakeLesson = mistakeLesson;
                    if (mistakeCause !== undefined) {
                        const item = await db.errorItem.findUniqueOrThrow({ where: { id: errorItemId }, select: { mistakeCause: true } });
                        causeChanged = item.mistakeCause !== mistakeCause;
                        if (causeChanged) {
                            update.mistakeCause = mistakeCause;
                            update.reviewSyncedAt = null;
                        }
                    }
                    if (Object.keys(update).length) await db.errorItem.update({ where: { id: errorItemId }, data: update });
                }
                // 再挑战不重算计划，避免同一窗口的负载变化挪动下次复习日。
                const item = review ? await db.errorItem.findUniqueOrThrow({ where: { id: errorItemId }, select: {
                    reviewStage: true, reviewWrongStreak: true, nextReviewAt: true, reviewCompletedAt: true, mistakeLesson: true,
                } }) : null;
                const state = retry && item ? item : await syncReviewState(db, errorItemId);
                // 本次计划已用新错因重算；保留与详情页修改错因一致的失效标记。
                if (causeChanged) await db.errorItem.update({ where: { id: errorItemId }, data: { reviewSyncedAt: null } });
                return { ...record, rewards, ...(item ? { mistakeLesson: item.mistakeLesson } : {}), reviewPlan: reviewPlanOf(state) };
            }
            return { ...record, rewards };
        };
        const record = await runSerializedTransaction(saveRecord);
        if (!retry && errorItemId && result) scheduleMasteryEvaluation([errorItemId]);
        if (!retry && original && errorItemId) await checkLegacyQuestion(errorItemId, userId);

        return NextResponse.json({
            ...record,
            answerImageUrl: record.answerImageUrl && errorItemId
                ? `/api/error-items/${encodeURIComponent(errorItemId)}/image?record=${encodeURIComponent(record.id)}&field=answer`
                : null,
        });
    } catch (error) {
        logger.error({ error }, 'Error saving practice record');
        return internalError("Failed to save record");
    }
}

export const POST = withUser(handlePost);
