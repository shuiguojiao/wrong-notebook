import { z } from 'zod';
import { normalizeQuestionType } from '@/lib/question/question-type';
import { inferSubjectFromName } from '@/lib/tags/knowledge-tags';

export function canCoach(item: { subject?: { name: string; subjectKey?: string | null } | null; questionType?: string | null }) {
    const subject = item.subject?.subjectKey || inferSubjectFromName(item.subject?.name ?? null);
    return subject === 'chinese' && !['single_choice', 'multiple_choice', 'true_false', 'fill_blank', 'cloze'].includes(normalizeQuestionType(item.questionType) ?? '');
}

export const focusAreas = ['scope', 'evidence', 'reasoning', 'expression', 'meaning'] as const;
export const feedbackSchema = z.object({
    focus: z.enum(focusAreas),
    status: z.enum(['revise', 'complete', 'missing', 'unreadable']),
    observation: z.string().trim().min(1).max(400),
    question: z.string().trim().max(240),
    hint: z.string().trim().max(240),
    transcription: z.string().trim().max(5000),
}).refine(v => v.status !== 'revise' || !!v.question);

export type CoachFeedback = z.infer<typeof feedbackSchema>;
export interface CoachInput {
    text: string;
    reference: string;
    first: string;
    revision?: string;
    images?: string[];
    focus?: CoachFeedback['focus'];
    language: 'zh' | 'en';
}

export const coachLogSchema = z.object({
    start: feedbackSchema,
    hinted: z.boolean(),
    revision: z.string().trim().min(1).max(10002),
    comparison: feedbackSchema,
});
export type CoachLog = z.infer<typeof coachLogSchema>;

export function readCoachLog(value?: string | null): CoachLog | null {
    if (!value) return null;
    try { return coachLogSchema.safeParse(JSON.parse(value)).data ?? null; }
    catch { return null; }
}

export const storedCoachSchema = z.string().max(60000).refine(value => !!readCoachLog(value));
