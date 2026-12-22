import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getAIService } from '@/lib/ai';
import { consumeAiQuota } from '@/lib/ai-quota';
import { internalError, notFound, validationError } from '@/lib/api-errors';
import { withUser } from '@/lib/api-handler';
import type { AuthenticatedContext } from '@/lib/api-handler';
import { canCoach, focusAreas } from '@/lib/chinese-coach';
import { answerImageSchema } from '@/lib/handwriting/image';
import { prisma } from '@/lib/prisma';
import { withRecoverableResponse } from '@/lib/recoverable-response';

const requestSchema = z.object({
    id: z.string().min(1).max(150),
    first: z.string().trim().min(1).max(25000),
    revision: z.string().trim().max(5000).optional(),
    images: z.array(answerImageSchema).max(4).default([]),
    language: z.enum(['zh', 'en']).default('zh'),
    focus: z.enum(focusAreas).optional(),
}).refine(v => v.revision === undefined ? !v.images.length && !v.focus : !!v.focus && (!!v.revision || !!v.images.length));

async function handlePost(req: Request, { user }: AuthenticatedContext) {
    const body = requestSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return validationError('Invalid coach request');
    const { id, ...input } = body.data;
    const item = await prisma.errorItem.findFirst({
        where: { id, userId: user.id },
        select: { questionText: true, ocrText: true, answerText: true, questionType: true, subject: { select: { subjectKey: true, name: true } } },
    });
    if (!item) return notFound('Item not found');
    const text = (item.questionText || item.ocrText || '').trim();
    if (!canCoach(item) || !text || !item.answerText?.trim()) return validationError('Unsupported question');
    const limited = await consumeAiQuota(user, 'grade');
    if (limited) return limited;
    try {
        return NextResponse.json(await getAIService().coachChinese({ ...input, text, reference: item.answerText }));
    } catch {
        return internalError('Coach unavailable');
    }
}

export const POST = withRecoverableResponse(withUser(handlePost));
