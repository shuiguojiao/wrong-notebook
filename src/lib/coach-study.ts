import { z } from 'zod';

const line = z.string().trim().min(1).max(500);
export const diagnosis = z.object({
    verdict: z.enum(['accurate', 'partial', 'off', 'uncertain']),
    evidence: line, gap: line, action: line,
    task: z.string().trim().min(15).max(1500),
});
export const assessment = z.object({
    result: z.enum(['met', 'partial', 'retry', 'uncertain']),
    evidence: line, next: line,
});
export const responseText = z.string().trim().min(1).max(2000);
export const studies = z.array(diagnosis.extend({
    key: z.string().uuid(), date: z.string().datetime(), reflection: responseText,
    attempt: assessment.extend({ answer: responseText, date: z.string().datetime() }).optional(),
})).max(10);
export type Studies = z.infer<typeof studies>;
export type StudyView = { history: Studies; original: string; draft: string };
export const storedStudies = z.string().max(150000).refine(value => {
    try { return studies.safeParse(JSON.parse(value)).success; } catch { return false; }
});
export function reflectionDraft(notes?: string | null) {
    return notes?.match(/学生反思[：:]([^\r\n]*)/)?.[1].trim().slice(0, 2000) ?? '';
}

export type StudyInput = { language: 'zh' | 'en' } & (
    { question: string; original: string; reference: string; reflection: string; past: string[]; grade?: string | null }
    | { task: string; answer: string }
);
