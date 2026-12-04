/** 计入间隔复习、每日进度和复习用时的来源，不包含即时再挑战。 */
export const REVIEW_SOURCES = ['review', 'variant_review'] as const;
/** 调度还重放历次练习、试卷与录入；正向白名单允许 Prisma 按 SQLite 参数上限拆分关联查询。 */
export const REVIEW_TIMELINE_SOURCES = [...REVIEW_SOURCES, 'practice', 'manual', 'exam', 'duplicate_import'] as const;
type ReviewSource = typeof REVIEW_SOURCES[number];

export function isReviewSource(source: string | undefined): source is ReviewSource {
    return REVIEW_SOURCES.some(reviewSource => reviewSource === source);
}

/** 需要原题与对错结果的复习作答；再挑战只留记录，不进入调度和进度口径。 */
export function isReviewAttemptSource(source: string | undefined): boolean {
    return isReviewSource(source) || source === 'review_retry';
}
