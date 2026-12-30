// @vitest-environment node
import type { PrismaClient } from '@prisma/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAgentTestDatabase } from '../helpers/agent-database';

const mocks = vi.hoisted(() => ({ db: undefined as PrismaClient | undefined, email: '' }));
vi.mock('@/lib/prisma', () => ({ get prisma() { return mocks.db; } }));
vi.mock('next-auth', () => ({ getServerSession: async () => mocks.email ? { user: { email: mocks.email } } : null }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/config', () => ({ getAppTimeZone: () => 'Asia/Shanghai' }));

import { GET, POST } from '@/app/api/companion/route';
import { getCompanionTemplate } from '@/lib/companion/catalog';
import { companionSnapshot } from '@/lib/companion/service';
import { getReviewQueue } from '@/lib/review-due';
import type { CompanionSnapshot } from '@/lib/companion/types';

const url = 'http://localhost/api/companion';
const dayKey = '2026-12-30';
const now = new Date('2026-12-30T15:40:00Z');
const userId = 'student';
const item = {
    id: 'private-item', userId, subjectId: 'math', originalImageUrl: 'private-image',
    questionText: 'private-题目：公园两头都要装路灯。', answerText: 'private-答案', wrongAnswerText: 'private-错答',
    mistakeLesson: 'private-先算段数', createdAt: new Date('2026-12-20T04:00:00Z'),
    reviewSyncedAt: now, nextReviewAt: new Date('2026-12-29T04:00:00Z'),
    reviewStage: 1, reviewWrongStreak: 1, masteryProbability: 0.4,
};
const complete = { kind: 'complete', dayKey, templateKey: 'flags', choice: 0 };
const read = { kind: 'read', dayKey };
const post = (body: object) => POST(new Request(url, { method: 'POST', body: JSON.stringify(body) }));
async function snapshot(language = 'zh'): Promise<CompanionSnapshot> {
    const response = await GET(new Request(`${url}?lang=${language}`));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    return response.json();
}

let database: ReturnType<typeof createAgentTestDatabase>;
let db: PrismaClient;
beforeAll(() => { database = createAgentTestDatabase(); db = database.client; mocks.db = db; }, 120000);
afterAll(async () => { await database?.dispose(); });
beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(now);
    mocks.email = 'student@example.com';
    await db.user.deleteMany();
    await db.user.createMany({ data: [userId, 'other'].map(id => ({
        id, email: `${id}@example.com`, password: 'test-only', companionEnabled: true,
    })) });
    await db.subject.createMany({ data: [
        { id: 'math', userId, name: '数学', subjectKey: 'math' },
        { id: 'chinese', userId, name: '语文', subjectKey: 'chinese' },
    ] });
    await db.errorItem.create({ data: item });
});
afterEach(() => { vi.useRealTimers(); });

describe('伙伴课堂选课与权限', () => {
    it('未登录或关闭伙伴时不能查询、上课或读信，关闭不清空手账', async () => {
        mocks.email = '';
        expect((await GET()).status).toBe(401);
        expect((await post(complete)).status).toBe(401);
        mocks.email = 'student@example.com';
        const prior = { userId, dayKey: '2026-12-27', templateKey: 'reading' };
        await db.companionLesson.create({ data: prior });
        await db.user.update({ where: { id: userId }, data: { companionEnabled: false } });
        expect((await GET()).status).toBe(403);
        expect((await post(complete)).status).toBe(403);
        expect((await post({ ...read, dayKey: prior.dayKey })).status).toBe(403);
        expect(await db.companionLesson.findMany()).toMatchObject([{ ...prior, readAt: null }]);
    });

    it('只返回今天队列匹配的双语课例，每科一课，不泄露原题、错答或未开放回信', async () => {
        await db.errorItem.createMany({ data: [
            { ...item, id: 'second', questionText: '数轴' },
            { ...item, id: 'reading', subjectId: 'chinese', questionText: '人物描写' },
        ] });
        for (const language of ['zh', 'en'] as const) {
            const data = await snapshot(language);
            expect(data.today).toBe(dayKey);
            expect(data.entries).toEqual([]);
            expect(data.offers).toHaveLength(2);
            for (const key of ['flags', 'reading']) {
                expect(data.offers).toContainEqual({ ...getCompanionTemplate(key, language), letter: [] });
            }
            expect(JSON.stringify(data)).not.toContain('private-');
        }
    });

    it('排除待核题、缺少答案、未完成或无法解析的独立复测，已批改后正常选课', async () => {
        const study = {
            key: '22a19f70-7202-4838-a0d7-d1514b23b960', date: now.toISOString(), reflection: 'private-反思',
            verdict: 'partial', evidence: 'private-依据', gap: '遗漏', action: '核对',
            task: 'private-独立复测：两头都要装路灯，一共需要几盏？',
        };
        const attempt = { answer: 'private-复测作答', date: now.toISOString() };
        await db.errorItem.update({ where: { id: item.id }, data: { checkStatus: 'flagged' } });
        await db.errorItem.createMany({ data: [
            { ...item, id: 'empty', answerText: '   ' },
            { ...item, id: 'broken', coachStudy: '{' },
            { ...item, id: 'pending', coachStudy: JSON.stringify([study]) },
            { ...item, id: 'submitted', coachStudy: JSON.stringify([{ ...study, attempt }]) },
        ] });
        expect((await snapshot()).offers).toEqual([]);
        const graded = { ...attempt, result: 'met', evidence: '正确', next: '完成' };
        await db.errorItem.update({ where: { id: 'submitted' }, data: { coachStudy: JSON.stringify([{ ...study, attempt: graded }]) } });
        const data = await snapshot();
        expect(data.offers.map(lesson => lesson.key)).toEqual(['flags']);
        expect(JSON.stringify(data)).not.toContain('private-');
    });

    it('最近收到改答追问时，等待语文换文复测开放后再选课', async () => {
        await db.errorItem.update({ where: { id: item.id }, data: { subjectId: 'chinese', questionText: '人物描写' } });
        const coachLog = JSON.stringify({ hinted: false, firstCorrect: false, start: {
            focus: 'evidence', status: 'revise', observation: '缺少依据', question: '从哪一句看出来？', hint: '', transcription: '',
        } });
        await db.practiceRecord.create({ data: { userId, errorItemId: item.id, coachLog, createdAt: now } });
        expect((await snapshot()).offers).toEqual([]);
        vi.setSystemTime(new Date(now.getTime() + 48 * 3600_000));
        expect((await snapshot()).offers[0].key).toBe('reading');
    });

    it('不能借用别人的题上课，也不能查看或标记别人的信', async () => {
        expect((await post(complete)).status).toBe(200);
        mocks.email = 'other@example.com';
        expect(await snapshot()).toEqual({ today: dayKey, entries: [], offers: [] });
        expect((await post(complete)).status).toBe(409);
        vi.setSystemTime(new Date('2027-01-01T00:00:00Z'));
        expect((await snapshot()).entries).toEqual([]);
        expect((await post(read)).status).toBe(404);
        expect(await db.companionLesson.findMany()).toMatchObject([{ userId, dayKey, readAt: null }]);
    });
});

describe('伙伴课堂完成与回信', () => {
    it('拒绝错选、未知课例、无效日期和多余字段，不记入手账', async () => {
        expect((await GET(new Request(`${url}?lang=fr`))).status).toBe(400);
        for (const invalid of [{ choice: 1 }, { choice: '0' }, { choice: 2 }, { templateKey: 'unknown' },
            { dayKey: '2026-02-30' }, { userId: 'other' }]) {
            expect((await post({ ...complete, ...invalid })).status).toBe(400);
        }
        expect(await db.companionLesson.count()).toBe(0);
    });

    it('提交时重新核验候选，拒绝跨日、非候选课例和已移出复习队列的题', async () => {
        expect((await snapshot()).offers[0].key).toBe('flags');
        for (const stale of [{ dayKey: '2026-12-29' }, { dayKey: '2026-12-31' }, { templateKey: 'reading' }]) {
            expect((await post({ ...complete, ...stale })).status).toBe(409);
        }
        await db.errorItem.update({ where: { id: item.id }, data: { nextReviewAt: new Date('2027-01-03T00:00:00Z') } });
        expect((await post(complete)).status).toBe(409);
        expect((await snapshot()).offers).toEqual([]);
        expect(await db.companionLesson.count()).toBe(0);
    });

    it('并发完成同课或断线重发只记一次，保留原题、复习进度、练习记录和奖励', async () => {
        const before = await db.errorItem.findMany();
        const queue = await getReviewQueue(userId);
        const responses = await Promise.all([post(complete), post(complete)]);
        expect(responses.map(r => r.status)).toEqual([200, 200]);
        expect((await post(complete)).status).toBe(200);
        expect((await snapshot()).offers).toEqual([]);
        expect(await db.companionLesson.findMany()).toMatchObject([{ userId, dayKey, templateKey: 'flags' }]);
        expect(await db.errorItem.findMany()).toEqual(before);
        expect(await getReviewQueue(userId)).toEqual(queue);
        expect(await db.practiceRecord.count()).toBe(0);
        expect(await db.rewardEntry.count()).toBe(0);
    });

    it('两台设备并发提交不同课程，只有一课生效，另一课重试不能覆盖', async () => {
        await db.errorItem.create({ data: { ...item, id: 'reading', subjectId: 'chinese', questionText: '人物描写' } });
        const actions = [complete, { ...complete, templateKey: 'reading' }];
        const results = await Promise.all(actions.map(post));
        expect(results.map(r => r.status).sort()).toEqual([200, 409]);
        const winner = actions[results.findIndex(r => r.ok)];
        expect((await post(actions[results.findIndex(r => !r.ok)])).status).toBe(409);
        expect(await db.companionLesson.findMany()).toMatchObject([{ userId, dayKey, templateKey: winner.templateKey }]);
    });

    it('按应用时区跨年两天后才可读信，重读保留首次时间，同课满一周才重新出现', async () => {
        expect((await post(complete)).status).toBe(200);
        const entry = { dayKey, opensOn: '2027-01-01', read: false, letter: null };
        expect((await snapshot()).entries).toMatchObject([entry]);
        vi.setSystemTime(new Date('2026-12-31T15:59:59Z'));
        expect((await post(read)).status).toBe(404);
        expect((await snapshot()).entries).toMatchObject([entry]);
        const opens = new Date('2026-12-31T16:00:00Z');
        vi.setSystemTime(opens);
        expect((await snapshot('en')).entries).toMatchObject([{ ...entry, letter: getCompanionTemplate('flags', 'en')!.letter }]);
        expect((await post(read)).status).toBe(200);
        vi.setSystemTime(new Date('2027-01-05T15:59:59Z'));
        expect((await post(read)).status).toBe(200);
        expect((await db.companionLesson.findFirstOrThrow()).readAt).toEqual(opens);
        expect(await snapshot()).toMatchObject({ offers: [], entries: [{ read: true }] });
        const next = await companionSnapshot(userId, 'zh', new Date('2027-01-05T16:00:00Z'));
        expect(next.offers.map(lesson => lesson.key)).toEqual(['flags']);
    });
});
