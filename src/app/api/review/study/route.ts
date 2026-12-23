import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAIService } from '@/lib/ai';
import { consumeAiQuota } from '@/lib/ai-quota';
import { conflict, internalError, notFound, validationError } from '@/lib/api-errors';
import { withUser } from '@/lib/api-handler';
import type { AuthenticatedContext } from '@/lib/api-handler';
import { canCoach } from '@/lib/chinese-coach';
import { assessment, diagnosis, reflectionDraft, responseText, studies } from '@/lib/coach-study';
import { prisma } from '@/lib/prisma';
import { withRecoverableResponse } from '@/lib/recoverable-response';

const schema = z.object({
    id: z.string().min(1).max(150), language: z.enum(['zh', 'en']).default('zh'),
    operation: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('load') }),
        z.object({ kind: z.literal('diagnose'), key: z.string().uuid().nullable(), reflection: responseText }),
        z.object({ kind: z.literal('submit'), key: z.string().uuid(), answer: responseText }),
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
        coachStudy: true, gradeSemester: true, updatedAt: true,
    } });
    if (!item) return notFound('Item not found');
    const question = (item.questionText || item.ocrText || '').trim();
    const reference = item.answerText?.trim();
    const original = item.wrongAnswerText?.trim();
    if (!canCoach(item) || !original || !reference || !question) return validationError('Incomplete item');
    const history = studies.parse(JSON.parse(item.coachStudy ?? '[]'));
    const current = history[0];
    const view = () => NextResponse.json({ history, original, draft: current?.reflection ?? reflectionDraft(item.userNotes) });
    if (operation.kind === 'load') return view();
    if ((current?.key ?? null) !== operation.key || (operation.kind === 'submit' && (!current || current.attempt))) {
        return conflict('Reload study');
    }
    const limited = await consumeAiQuota(user, 'grade');
    if (limited) return limited;
    try {
        const ai = getAIService();
        if (operation.kind === 'diagnose') {
            const { reflection } = operation;
            const report = diagnosis.parse(await ai.studyChinese({ question, original, reference, reflection,
                grade: item.gradeSemester, past: history.map(row => row.task), language }));
            history.unshift({ ...report, reflection, key: crypto.randomUUID(), date: new Date().toISOString() });
            history.splice(10);
        } else {
            const { answer } = operation;
            const feedback = assessment.parse(await ai.studyChinese({ task: current.task, answer, language }));
            current.attempt = { ...feedback, answer, date: new Date().toISOString() };
        }
    } catch {
        return internalError('Coach unavailable');
    }
    const saved = await prisma.errorItem.updateMany({
        where: { ...where, updatedAt: item.updatedAt, coachStudy: item.coachStudy },
        data: { coachStudy: JSON.stringify(studies.parse(history)) },
    });
    return saved.count ? view() : conflict('Reload study');
}

export const POST = withRecoverableResponse(withUser(handle));
