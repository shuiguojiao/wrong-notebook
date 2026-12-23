import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAIService } from '@/lib/ai';
import { consumeAiQuota } from '@/lib/ai-quota';
import { conflict, internalError, notFound, validationError } from '@/lib/api-errors';
import { withUser } from '@/lib/api-handler';
import type { AuthenticatedContext } from '@/lib/api-handler';
import { canCoach } from '@/lib/chinese-coach';
import { diagnosis, gradedAttempt, readStudies, reflectionDraft, responseText, retestOpensAt, studies, studyRows } from '@/lib/coach-study';
import type { Studies } from '@/lib/coach-study';
import { answerImageSchema } from '@/lib/handwriting/image';
import { removeUnreferencedImages } from '@/lib/image-maintenance';
import { imageDataUrl, storeImage } from '@/lib/image-storage';
import { createLogger } from '@/lib/logger';
import { prisma } from '@/lib/prisma';
import { withRecoverableResponse } from '@/lib/recoverable-response';

const logger = createLogger('api:review:study');

const schema = z.object({
    id: z.string().min(1).max(150), language: z.enum(['zh', 'en']).default('zh'),
    operation: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('load') }),
        z.object({ kind: z.literal('diagnose'), key: z.string().uuid().nullable(), reflection: responseText }),
        z.object({
            kind: z.literal('submit'), key: z.string().uuid(),
            answer: z.string().trim().max(2000).default(''), images: z.array(answerImageSchema).max(4).default([]),
        }).refine(value => !!value.answer || !!value.images.length),
        z.object({ kind: z.literal('grade'), key: z.string().uuid() }),
    ]),
});

async function handle(req: Request, { user }: AuthenticatedContext) {
    const parsed = schema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return validationError('Invalid request');
    const { id, operation, language } = parsed.data;
    const where = { id, userId: user.id };
    const item = await prisma.errorItem.findFirst({ where, select: {
        questionText: true, ocrText: true, subject: { select: { subjectKey: true, name: true } },
        questionType: true, answerText: true, wrongAnswerText: true, userNotes: true,
        coachStudy: true, gradeSemester: true,
    } });
    if (!item) return notFound('Item not found');
    const question = (item.questionText || item.ocrText || '').trim();
    const reference = item.answerText?.trim();
    const original = item.wrongAnswerText?.trim();
    if (!canCoach(item) || !original || !reference || !question) return validationError('Incomplete item');
    let stored = item.coachStudy;
    const history = readStudies(stored);
    const view = (extra?: { unreadable: boolean }) => NextResponse.json({
        history: studyRows(history), original, draft: history[0]?.reflection ?? reflectionDraft(item.userNotes), ...extra,
    });
    // 只比较复测记录本身：掌握度、复习进度等后台更新不应让学生的答案保存失败。
    const save = async (next: Studies) => {
        const value = JSON.stringify(studies.parse(next));
        const saved = await prisma.errorItem.updateMany({ where: { ...where, coachStudy: stored }, data: { coachStudy: value } });
        if (saved.count) stored = value;
        return saved.count > 0;
    };

    if (operation.kind === 'load') return view();
    const current = history[0];
    if ((current?.key ?? null) !== operation.key) return conflict('Reload study');

    if (operation.kind === 'diagnose') {
        const limited = await consumeAiQuota(user, 'grade');
        if (limited) return limited;
        const { reflection } = operation;
        try {
            const report = diagnosis.parse(await getAIService().studyChinese({ question, original, reference, reflection,
                grade: item.gradeSemester, past: history.map(row => row.task), language }));
            history.unshift({ ...report, reflection, key: crypto.randomUUID(), date: new Date().toISOString() });
        } catch (error) {
            logger.error({ error }, 'Study diagnosis failed');
            return internalError('Coach unavailable');
        }
        const dropped = history.splice(10).flatMap(row => row.attempt?.images ?? []);
        if (!await save(history)) return conflict('Reload study');
        await cleanup(dropped);
        return view();
    }

    if (!current || current.attempt?.result) return conflict('Reload study');
    if (operation.kind === 'submit') {
        if (Date.now() < retestOpensAt(current)) return conflict('Retest not open yet');
        // 先保存首答再调用模型，额度不足、超时或刷新都不会丢失作答。
        const previous = current.attempt?.images ?? [];
        const images = await Promise.all(operation.images.map(async image => ({ image: await storeImage(image) })));
        current.attempt = { answer: operation.answer, date: new Date().toISOString(), ...(images.length ? { images } : {}) };
        if (!await save(history)) return conflict('Reload study');
        await cleanup(previous);
    }
    const attempt = current.attempt;
    if (!attempt) return conflict('Reload study');

    const refs = (attempt.images ?? []).filter(({ image }) => image);
    // 备份缺图恢复后可能既无文字也无图片，只能重新作答。
    if (!attempt.answer && !refs.length) return view({ unreadable: true });
    const limited = await consumeAiQuota(user, 'grade');
    if (limited) return limited;
    try {
        const images = await Promise.all(refs.map(({ image }) => imageDataUrl(image)));
        const graded = gradedAttempt.parse(await getAIService().studyChinese({
            task: current.task, gap: current.gap, rubric: current.rubric, answer: attempt.answer, language,
            ...(images.length ? { images } : {}),
        }));
        if (!graded.assessment) return view({ unreadable: true });
        current.attempt = {
            ...graded.assessment, date: attempt.date,
            answer: [attempt.answer, graded.transcription].filter(Boolean).join('\n'),
        };
    } catch (error) {
        logger.error({ error }, 'Study grading failed');
        return internalError('Coach unavailable');
    }
    if (!await save(history)) return conflict('Reload study');
    await cleanup(attempt.images ?? []);
    return view();
}

async function cleanup(images: { image: string }[]) {
    if (!images.length) return;
    try { await removeUnreferencedImages(prisma, images.map(({ image }) => image)); }
    catch (error) { logger.warn({ error }, 'Study image cleanup failed'); }
}

export const POST = withRecoverableResponse(withUser(handle));
