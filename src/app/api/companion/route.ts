import { NextResponse } from 'next/server';
import { z } from 'zod';
import { badRequest, conflict, forbidden, notFound } from '@/lib/api-errors';
import { withUser } from '@/lib/api-handler';
import { getCompanionTemplate } from '@/lib/companion/catalog';
import { companionSnapshot, finishCompanionLesson, markLetterRead } from '@/lib/companion/service';

const dayKey = z.iso.date();
const action = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('complete'), dayKey, templateKey: z.string().min(1).max(80), choice: z.union([z.literal(0), z.literal(1)]) }),
    z.strictObject({ kind: z.literal('read'), dayKey }),
]);

export const GET = withUser(async (request, { user }) => {
    if (!user.companionEnabled) return forbidden();
    const language = z.enum(['zh', 'en']).safeParse(new URL(request.url).searchParams.get('lang') ?? 'zh');
    if (!language.success) return badRequest('Invalid language');
    return NextResponse.json(await companionSnapshot(user.id, language.data), { headers: { 'Cache-Control': 'private, no-store' } });
});

export const POST = withUser(async (request, { user }) => {
    if (!user.companionEnabled) return forbidden();
    const parsed = action.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return badRequest('Invalid companion action');
    const input = parsed.data;
    if (input.kind === 'read') {
        if (!await markLetterRead(user.id, input.dayKey)) return notFound();
    } else {
        const lesson = getCompanionTemplate(input.templateKey, 'zh');
        if (!lesson || lesson.correct !== input.choice) return badRequest('Invalid lesson or choice');
        if (!await finishCompanionLesson(user.id, input.dayKey, input.templateKey)) return conflict('Lesson no longer available');
    }
    return NextResponse.json({ ok: true });
});
