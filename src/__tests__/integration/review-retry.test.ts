// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createAgentTestDatabase } from '../helpers/agent-database';

const mocks = vi.hoisted(() => ({ db: undefined as PrismaClient | undefined, evaluate: vi.fn(), schedule: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ get prisma() { return mocks.db; } }));
vi.mock('next-auth', () => ({ getServerSession: async () => ({ user: { email: 'retry@example.com' }, expires: '2099-01-01' }) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/config', () => ({ getAppTimeZone: () => 'Asia/Shanghai', getAppConfig: () => ({}) }));
vi.mock('@/lib/ai', () => ({ getAIService: () => ({ evaluateMastery: mocks.evaluate }) }));
vi.mock('@/lib/mastery', async original => ({ ...(await original<typeof import('@/lib/mastery')>()), scheduleMasteryEvaluation: mocks.schedule }));

import { POST as SAVE } from '@/app/api/practice/record/route';
import { DELETE as UNDO } from '@/app/api/review/undo/route';
import { evaluateErrorItemMastery } from '@/lib/mastery';
import { getPracticeHistory, getPracticeRecord } from '@/lib/practice-history';
import { getReviewQueue } from '@/lib/review-due';
import { getStudentProgress } from '@/lib/student-progress-service';
import { getReviewEstimates } from '@/lib/review-estimates';
import { syncReviewState, syncReviewStates } from '@/lib/review-state';
import { getDayRange, shiftCalendarDate } from '@/lib/date-time';

let database: ReturnType<typeof createAgentTestDatabase>;
let db: PrismaClient;
const now = new Date();
const post = (body: object) => new Request('http://localhost', { method: 'POST', body: JSON.stringify(body) });
const retry = (extra: object = {}) => SAVE(post({ source: 'review_retry', errorItemId: 'item', result: 'correct', durationSec: 900, userAnswer: 'x=3', ...extra }));
const readItem = () => db.errorItem.findUniqueOrThrow({ where: { id: 'item' } });
beforeAll(() => { database = createAgentTestDatabase(); db = database.client; mocks.db = db; }, 120000);
afterAll(async () => database.dispose());
beforeEach(async () => {
    mocks.evaluate.mockReset().mockResolvedValue({ probability: 0.42, reason: '评估原复习记录' });
    mocks.schedule.mockClear();
    await db.user.deleteMany();
    await db.user.create({ data: { id: 'u', email: 'retry@example.com', password: 'test-only', aiDataConsentAt: now } });
    await db.subject.create({ data: { id: 'math', name: '数学', subjectKey: 'math', userId: 'u' } });
    await db.errorItem.create({ data: { id: 'item', userId: 'u', subjectId: 'math', difficultyStars: 4,
        originalImageUrl: '', questionText: '原题方程', answerText: 'x=3', analysis: '两边减二', mistakeLesson: '先圈出条件',
        createdAt: shiftCalendarDate(now, 'Asia/Shanghai', -10) } });
    await db.practiceRecord.create({ data: { id: 'first', userId: 'u', errorItemId: 'item', source: 'review', result: 'wrong', durationSec: 60,
        createdAt: new Date(now.getTime() - 3000) } });
    await db.$transaction(tx => syncReviewState(tx, 'item'));
    await evaluateErrorItemMastery('item');
});

describe('再挑战记录边界', () => {
    it.each(['correct', 'wrong'])('%s 保留作答与用时，不改计划、掌握度、今日进度或今天明天估时', async result => {
        const before = await readItem();
        const progressBefore = await getStudentProgress('u', 50);
        const queueBefore = await getReviewQueue('u');
        const estimatesBefore = await getReviewEstimates(db, 'u');
        const response = await retry({ result, confidence: 'sure', mistakeCause: 'calculation', mistakeLesson: '不应覆盖原提醒', difficulty: 'hard', questionText: '不应替换原题' });
        expect(response.status).toBe(200);
        const saved = await response.json();
        expect(saved).toMatchObject({ source: 'review_retry', result, errorItemId: 'item', durationSec: 900, confidence: null,
            wrongAnswerText: 'x=3', questionText: null, difficulty: null, mistakeLesson: '先圈出条件', reviewPlan: { nextReviewAt: before.nextReviewAt?.toISOString() } });
        expect(saved.rewards.map((entry: { type: string; points: number }) => [entry.type, entry.points])).toEqual(result === 'correct' ? [['retry', 1]] : []);
        expect(await readItem()).toEqual(before);
        expect(mocks.schedule).not.toHaveBeenCalled();
        expect(await getStudentProgress('u', 50)).toEqual(progressBefore);
        // 无论单题同步还是导入后的全量重放，都不能把再挑战读入调度。
        const timeline = (item: Awaited<ReturnType<typeof readItem>>) => [item.nextReviewAt, item.reviewStage, item.reviewWrongStreak, item.reviewCompletedAt];
        await db.$transaction(tx => syncReviewStates(tx, { userId: 'u' }));
        expect(timeline(await readItem())).toEqual(timeline(before));
        expect(await getReviewQueue('u')).toEqual(queueBefore);
        expect(await getReviewEstimates(db, 'u')).toEqual(estimatesBefore);
        await evaluateErrorItemMastery('item');
        expect(mocks.evaluate).toHaveBeenLastCalledWith(expect.objectContaining({ history: [expect.objectContaining({ source: 'review', result: 'wrong' })] }));
        expect((await readItem()).masteryProbability).toBe(before.masteryProbability);
        const history = await getPracticeHistory('u', { days: 1, subject: null });
        expect(history.days[0]).toMatchObject({ summary: { total: 2, reviewDurationSec: 60 },
            records: expect.arrayContaining([expect.objectContaining({ source: 'review_retry', preview: '原题方程', durationSec: 900 })]) });
        expect(await getPracticeRecord('u', saved.id)).toMatchObject({ source: 'review_retry', questionText: '原题方程', answerText: 'x=3', analysis: '两边减二', userAnswer: 'x=3' });
    });
    it('撤销再挑战同时移除记录与奖励，不重算调度或触发掌握评估', async () => {
        const saved = await (await retry()).json();
        const before = await readItem();
        const response = await UNDO(new Request(`http://localhost?recordId=${saved.id}`, { method: 'DELETE' }));
        expect(response.status).toBe(200);
        expect(await db.practiceRecord.findUnique({ where: { id: saved.id } })).toBeNull();
        expect(await db.rewardEntry.count({ where: { refKey: `record:${saved.id}` } })).toBe(0);
        expect(await readItem()).toEqual(before);
        expect(mocks.schedule).not.toHaveBeenCalled();
        expect((await (await retry()).json()).rewards).toMatchObject([{ type: 'retry', points: 1 }]);
    });
    it('同一天再次做对不给奖励，应用时区换日后可重新得到一颗', async () => {
        expect((await (await retry()).json()).rewards).toMatchObject([{ type: 'retry', points: 1 }]);
        expect((await (await retry()).json()).rewards).toEqual([]);
        const tomorrow = getDayRange(shiftCalendarDate(now, 'Asia/Shanghai', 1), 'Asia/Shanghai').start;
        expect((await (await retry({ takenAt: tomorrow.toISOString() })).json()).rewards).toMatchObject([{ type: 'retry', points: 1 }]);
    });
    it.each([{ errorItemId: undefined }, { result: 'not_attempted' }, { result: undefined }, { errorItemId: 'missing' }])('拒绝无效再挑战：%j', async extra => {
        const count = await db.practiceRecord.count();
        const response = await retry(extra);
        expect(response.status).toBe(extra.errorItemId === 'missing' ? 404 : 400);
        expect(await db.practiceRecord.count()).toBe(count);
    });
});
