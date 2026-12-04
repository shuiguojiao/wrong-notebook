import { describe, expect, it } from 'vitest';
import { completeReview, createReviewRetryQueue, createReviewSnapshot, getReviewProgress, savedReviewOutcome } from '@/lib/review-session';
import type { ReviewOutcome } from '@/lib/review-session';

const items = Array.from({ length: 25 }, (_, index) => ({ id: String(index), nextReviewAt: '2026-11-08T00:00:00Z' }));

describe('复习会话队列与小结', () => {
    it.each([['today', 10], ['extra', 5], ['brave', 25]] as const)('%s 按原顺序截取 %i 题，不修改源队列', (mode, count) => {
        expect(createReviewSnapshot(items, mode)).toEqual(items.slice(0, count));
        expect(items).toHaveLength(25);
    });
    it('固定开始顺序，去重并复制，源列表变化不改变会话', () => {
        const source = items.map(item => ({ ...item }));
        const snapshot = createReviewSnapshot([...source, source[0]]);
        source[0].id = 'changed';
        source.shift();
        expect(snapshot).toEqual(items.slice(0, 10));
    });
    it('依次完成，忽略重复或过期回调，不跳题', () => {
        const first = { ...items[0], result: 'correct' as const };
        const outcomes = completeReview(items, [], first);
        expect(completeReview(items, outcomes, first)).toBe(outcomes);
        expect(completeReview(items, outcomes, { ...items[2], result: 'wrong' })).toBe(outcomes);
        expect(getReviewProgress(items, outcomes)).toMatchObject({ current: items[1], completed: 1, total: 25, percent: 4 });
    });
    it('小结分别统计对错和跳过，并保留每题日期', () => {
        const outcomes: ReviewOutcome[] = [
            { ...items[0], result: 'correct', nextReviewAt: null },
            { ...items[1], result: 'wrong', nextReviewAt: '2026-11-09T00:00:00Z' },
            { ...items[2], result: 'skipped' },
        ];
        expect(getReviewProgress(items.slice(0, 3), outcomes)).toMatchObject({ correct: 1, wrong: 1, skipped: 1, current: null, percent: 100 });
        expect(outcomes[2].nextReviewAt).toBe(items[2].nextReviewAt);
    });
    it('仅使用服务端保存后返回的计划，完成全部轮次时保留 null', () => {
        expect(savedReviewOutcome('a', { rewards: [], id: 'r1', result: 'correct', reviewPlan: { stage: 6, nextReviewAt: null } })).toEqual({ id: 'a', recordId: 'r1', durationSec: 0, result: 'correct', nextReviewAt: null, rewards: [] });
        expect(savedReviewOutcome('a', { rewards: [], id: 'r1', result: 'wrong' })).toBeNull();
        expect(savedReviewOutcome('a', { rewards: [], id: 'r1', result: 'not_attempted', reviewPlan: { stage: 0, nextReviewAt: 'date' } })).toBeNull();
    });
    it('空队列的进度合法', () => {
        expect(getReviewProgress([], [])).toMatchObject({ percent: 0, total: 0, completed: 0, current: null });
    });
});


describe('再挑战队列', () => {
    const group = items.slice(0, 3).map(item => ({ ...item, useVariant: true }));
    const outcomes: ReviewOutcome[] = group.map((item, index) => ({ ...item, result: index === 1 ? 'wrong' : 'correct', mistakeLesson: '移项变号' }));
    it.each(['today', 'extra'] as const)('%s 完成后只按原队列取错题，保留提醒且强制用原题', mode => {
        expect(createReviewRetryQueue(group, outcomes, mode)).toEqual([{ ...group[1], useVariant: false, mistakeLesson: '移项变号' }]);
        expect(group[1].useVariant).toBe(true);
    });
    it('未完成、无错题、全跳过、勇者会话均不提供再挑战', () => {
        expect(createReviewRetryQueue(group, outcomes.slice(0, 2), 'today')).toEqual([]);
        expect(createReviewRetryQueue(group, outcomes.map(item => ({ ...item, result: 'correct' })), 'today')).toEqual([]);
        expect(createReviewRetryQueue(group, outcomes.map(item => ({ ...item, result: 'skipped' })), 'today')).toEqual([]);
        expect(createReviewRetryQueue(group, outcomes, 'brave')).toEqual([]);
    });
    it('错题与跳过分开，重复完成回调不能推进再挑战', () => {
        const queue = createReviewRetryQueue(group, outcomes.map((item, index) => index === 0 ? { ...item, result: 'skipped' } : item), 'today');
        const result: ReviewOutcome = { ...queue[0], result: 'correct', source: 'review_retry' };
        const completed = completeReview(queue, [], result);
        expect(completeReview(queue, completed, result)).toBe(completed);
        expect(queue.map(item => item.id)).toEqual(['1']);
    });
});
