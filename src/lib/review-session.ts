import type { MasteryStatus } from '@/lib/mastery-status';
import type { PracticeRecordResponse, ReviewSessionItem } from '@/types/api';

export type ReviewOutcome = ReviewSessionItem & { result: 'correct' | 'wrong' | 'skipped'; source?: string; recordId?: string; durationSec?: number; rewards?: PracticeRecordResponse['rewards']; masteryBefore?: MasteryStatus; masteryAfter?: MasteryStatus };

/** single 为从题目详情发起的单题复习，不读写当天那一组的进度。 */
export type ReviewMode = 'today' | 'extra' | 'brave' | 'single';

export const REVIEW_CHUNK_SIZE = 10;

/** 固定顺序并去重，完成记录不得改变本次会话的队列。 */
export function createReviewSnapshot(items: ReviewSessionItem[], mode: ReviewMode = 'today'): ReviewSessionItem[] {
    const unique = [...new Map(items.map(item => [item.id, item])).values()];
    const chunk = mode === 'brave' ? unique : unique.slice(0, mode === 'extra' ? 5 : REVIEW_CHUNK_SIZE);
    return chunk.map(item => ({ ...item }));
}

/** 只接纳当前题一次；重复保存回调和过期回调不推进进度。 */
export function completeReview(items: ReviewSessionItem[], outcomes: ReviewOutcome[], outcome: ReviewOutcome): ReviewOutcome[] {
    if (items[outcomes.length]?.id !== outcome.id) return outcomes;
    return [...outcomes, outcome];
}

export function getReviewProgress(items: ReviewSessionItem[], outcomes: ReviewOutcome[]) {
    const completed = outcomes.length;
    return {
        total: items.length, completed, current: items[completed] ?? null,
        percent: items.length ? completed / items.length * 100 : 0,
        correct: outcomes.filter(item => item.result === 'correct').length,
        wrong: outcomes.filter(item => item.result === 'wrong').length,
        skipped: outcomes.filter(item => item.result === 'skipped').length,
    };
}

export function savedReviewOutcome(id: string, record: PracticeRecordResponse): ReviewOutcome | null {
    if (!record.id || !record.reviewPlan || (record.result !== 'correct' && record.result !== 'wrong')) return null;
    return { id, result: record.result, nextReviewAt: record.reviewPlan.nextReviewAt, recordId: record.id, durationSec: record.durationSec ?? 0, rewards: record.rewards, ...(record.source ? { source: record.source } : {}), ...(record.mistakeLesson !== undefined ? { mistakeLesson: record.mistakeLesson } : {}) };
}

/** 掌握变化必须同时有前后状态；跳过不参与，用未知值保留异步评估边界。 */
export function getReviewSummary(outcomes: ReviewOutcome[]) {
    const saved = outcomes.filter(outcome => outcome.result !== 'skipped');
    const known = saved.every(outcome => outcome.masteryBefore != null && outcome.masteryAfter != null);
    return {
        answered: saved.length,
        durationSec: saved.reduce((sum, outcome) => sum + (outcome.durationSec ?? 0), 0),
        mastered: known ? saved.filter(outcome => outcome.masteryBefore !== 'mastered' && outcome.masteryAfter === 'mastered').length : null,
    };
}

/** 只有完整结束的普通复习组提供再挑战，按原队列顺序重做错题。 */
export function createReviewRetryQueue(items: ReviewSessionItem[], outcomes: ReviewOutcome[], mode: ReviewMode): ReviewSessionItem[] {
    if (mode === 'brave' || !items.length || outcomes.length !== items.length) return [];
    return items.flatMap(item => {
        const wrong = outcomes.find(outcome => outcome.id === item.id && outcome.result === 'wrong');
        return wrong ? [{ ...item, useVariant: false, mistakeLesson: wrong.mistakeLesson ?? item.mistakeLesson }] : [];
    });
}
