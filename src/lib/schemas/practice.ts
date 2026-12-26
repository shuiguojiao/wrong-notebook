import { z } from "zod";
import { mistakeLessonSchema, strictMistakeCauseSchema } from "@/lib/question/mistake-cause";

export const practiceRecordSourceSchema = z.enum(['practice', 'manual', 'review', 'variant_review', 'review_retry']);

const DIFFICULTIES = ["easy", "medium", "hard", "harder"] as const;

/** POST /api/practice/generate 请求体 */
export const generatePracticeSchema = z.object({
    errorItemId: z.string().trim().min(1),
    language: z.enum(["zh", "en"]).optional(),
    difficulty: z.enum(DIFFICULTIES).optional(),
    mode: z.enum(['practice', 'variant_review']).default('practice'),
});

/** GET /api/practice/generate 查询参数 */
export const generatePracticeQuerySchema = z.object({
    errorItemId: z.string().trim().min(1),
});

/** GET /api/review/due 查询参数 */
export const reviewDueQuerySchema = z.object({
    format: z.enum(['ids', 'overview']).optional(),
    mode: z.enum(['today', 'extra', 'brave', 'single']).optional(),
    /** mode 为 single 时必填 */
    itemId: z.string().trim().min(1).optional(),
    subjectId: z.string().trim().min(1).optional(),
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(1).optional(),
}).refine(query => query.mode !== 'single' || !!query.itemId, { path: ['itemId'] });

/** 复习错答的补充信息；错因只接受五种合法值。 */
export const reviewMistakeFields = {
    mistakeCause: strictMistakeCauseSchema.optional(),
    mistakeLesson: mistakeLessonSchema,
};
