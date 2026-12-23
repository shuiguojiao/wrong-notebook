import { z } from 'zod';
import { answerImageSchema } from '@/lib/handwriting/image';

/** 出题后至少隔两天才开放独立复测，避免刚看完诊断就作答。 */
export const RETEST_DELAY_MS = 48 * 3600_000;

const line = z.string().trim().min(1).max(500);
const rubric = z.array(line).min(1).max(4);
export const diagnosis = z.object({
    verdict: z.enum(['accurate', 'partial', 'off', 'uncertain']),
    evidence: line, gap: line, action: line,
    task: z.string().trim().min(15).max(1500),
    rubric,
});
export const assessment = z.object({
    result: z.enum(['met', 'partial', 'retry', 'uncertain']),
    evidence: line, next: line,
});
/** 图片难辨时没有批改结果，由学生重写或重拍。 */
export const gradedAttempt = z.object({ transcription: z.string().trim().max(5000), assessment: assessment.nullable() });
export const responseText = z.string().trim().min(1).max(2000);

const storedImage = z.union([z.literal(''), z.string().regex(/^local-image:[a-f0-9]{64}\.(?:jpg|png|webp)$/), answerImageSchema]);
/** 答案先保存，result 缺失表示尚未批改；原图只保留到批改成功。 */
const attemptSchema = assessment.partial().extend({
    answer: z.string().trim().max(8000), date: z.string().datetime(),
    images: z.array(z.object({ image: storedImage })).max(4).optional(),
}).refine(value => !!value.answer || !!value.images?.length)
    .refine(value => (!!value.result && !!value.evidence && !!value.next) || (!value.result && !value.evidence && !value.next));
export const studies = z.array(diagnosis.extend({
    // 旧记录没有评分要点，批改时仅依据诊断出的缺口。
    rubric: rubric.optional(),
    key: z.string().uuid(), date: z.string().datetime(), reflection: responseText,
    attempt: attemptSchema.optional(),
})).max(10);
export type Studies = z.infer<typeof studies>;
type Study = Studies[number];
export type StudyRow = Omit<Study, 'rubric' | 'task' | 'attempt'> & {
    /** 未到开放时间时不下发题面。 */
    task: string | null;
    opensAt: string;
    attempt?: Omit<NonNullable<Study['attempt']>, 'images'> & { hasImages: boolean };
};
export type StudyView = { history: StudyRow[]; original: string; draft: string; unreadable?: boolean };

/** 完整备份内嵌未批改的手写原图，上限按图片数量放宽。 */
export const storedStudies = z.string().max(100_000_000).refine(value => {
    try { return studies.safeParse(JSON.parse(value)).success; } catch { return false; }
});
export function reflectionDraft(notes?: string | null) {
    return notes?.match(/学生反思[：:]([^\r\n]*)/)?.[1].trim().slice(0, 2000) ?? '';
}

export function readStudies(value?: string | null): Studies {
    return studies.parse(JSON.parse(value ?? '[]'));
}

export function retestOpensAt(row: Pick<Study, 'date'>) {
    return Date.parse(row.date) + RETEST_DELAY_MS;
}

/** 最新一轮已开放且未完成批改时，需要学生处理。 */
export function isRetestDue(history: Studies, now = Date.now()) {
    const [current] = history;
    return !!current && !current.attempt?.result && now >= retestOpensAt(current);
}

/** 去掉评分要点和图片引用，未开放的题面留在服务端。 */
export function studyRows(history: Studies, now = Date.now()): StudyRow[] {
    return history.map((row) => {
        const { rubric: _rubric, attempt, task, ...rest } = row;
        void _rubric;
        const opensAt = retestOpensAt(row);
        const { images, ...answered } = attempt ?? {};
        return {
            ...rest, opensAt: new Date(opensAt).toISOString(),
            task: attempt || now >= opensAt ? task : null,
            ...(attempt ? { attempt: { ...(answered as Omit<typeof attempt, 'images'>), hasImages: !!images?.length } } : {}),
        };
    });
}

export type StudyInput = { language: 'zh' | 'en' } & (
    { question: string; original: string; reference: string; reflection: string; past: string[]; grade?: string | null }
    | { task: string; answer: string; gap: string; rubric?: string[]; images?: string[] }
);
