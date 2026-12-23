// @vitest-environment node
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createAgentTestDatabase } from '../helpers/agent-database';

const mocks = vi.hoisted(() => ({
    db: undefined as PrismaClient | undefined,
    config: { aiDailyLimit: 0, aiMonthlyTokenLimit: 0 },
    study: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({ get prisma() { return mocks.db; } }));
vi.mock('next-auth', () => ({ getServerSession: async () => ({ user: { email: 'study@example.com' }, expires: '2099-01-01' }) }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/config', () => ({ getAppTimeZone: () => 'Asia/Shanghai', getAppConfig: () => mocks.config }));
vi.mock('@/lib/ai', () => ({ isAIServiceConfigured: () => true, getAIService: () => ({ studyChinese: mocks.study }) }));

import { GET as DUE } from '@/app/api/review/due/route';
import { GET as ITEM } from '@/app/api/error-items/[id]/route';
import { POST } from '@/app/api/review/study/route';
import { isLocalImage, readStoredImage } from '@/lib/image-storage';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const report = { verdict: 'partial', evidence: '选了甲', gap: '漏看人数', action: '圈出人数',
    task: '甲乙丙三位学生中，两位参加比赛，请选出两人并说明理由。', rubric: ['选满两人'] };
const met = { transcription: '', assessment: { result: 'met', evidence: '选满两人', next: '继续圈画' } };
let database: ReturnType<typeof createAgentTestDatabase>;
let db: PrismaClient;
let images: string;
beforeAll(() => {
    images = mkdtempSync(path.join(tmpdir(), 'coach-study-'));
    vi.stubEnv('IMAGE_STORAGE_DIR', images);
    database = createAgentTestDatabase(); db = database.client; mocks.db = db;
}, 120000);
afterAll(async () => { await database.dispose(); rmSync(images, { recursive: true, force: true }); vi.unstubAllEnvs(); });
beforeEach(async () => {
    mocks.config = { aiDailyLimit: 0, aiMonthlyTokenLimit: 0 };
    mocks.study.mockReset().mockResolvedValue(report);
    await db.user.deleteMany();
    await db.user.create({ data: { id: 'u', email: 'study@example.com', password: 'test-only', aiDataConsentAt: new Date() } });
    await db.subject.create({ data: { id: 'chinese', name: '语文', subjectKey: 'chinese', userId: 'u' } });
    await db.errorItem.create({ data: { id: 'q', userId: 'u', subjectId: 'chinese', questionType: 'reading', originalImageUrl: '',
        questionText: '原题限定两人', answerText: '甲乙', wrongAnswerText: '甲' } });
});

const call = (operation: object) => POST(new Request('http://localhost', { method: 'POST', body: JSON.stringify({ id: 'q', operation }) }));
const stored = async () => JSON.parse((await db.errorItem.findUniqueOrThrow({ where: { id: 'q' } })).coachStudy!);
const retests = async () => (await (await DUE(new Request('http://localhost/api/review/due?format=overview'))).json()).studyRetests;
async function diagnose(open = true) {
    const view = await (await call({ kind: 'diagnose', key: null, reflection: '看漏了' })).json();
    if (open) {
        const history = await stored();
        history[0].date = new Date(Date.now() - 49 * 3600_000).toISOString();
        await db.errorItem.update({ where: { id: 'q' }, data: { coachStudy: JSON.stringify(history) } });
    }
    return view.history[0].key as string;
}

describe('语文陌生题复测', () => {
    it('未满 48 小时不下发题面也不能交卷，到期后进今天页，做完离开', async () => {
        const key = await diagnose(false);
        const locked = await (await call({ kind: 'load' })).json();
        expect(locked.history[0].task).toBeNull();
        expect(JSON.stringify(locked)).not.toContain('选满两人');
        expect((await call({ kind: 'submit', key, answer: '甲乙' })).status).toBe(409);
        expect(await retests()).toEqual([]);
        const item = await (await ITEM(new Request('http://localhost'), { params: Promise.resolve({ id: 'q' }) })).json();
        expect(item.questionText).toBe('原题限定两人');
        expect(item).not.toHaveProperty('coachStudy');

        const history = await stored();
        history[0].date = new Date(Date.now() - 49 * 3600_000).toISOString();
        await db.errorItem.update({ where: { id: 'q' }, data: { coachStudy: JSON.stringify(history) } });
        expect(await retests()).toMatchObject([{ id: 'q', ungraded: false }]);
        mocks.study.mockResolvedValue(met);
        const done = await (await call({ kind: 'submit', key, answer: '甲乙' })).json();
        expect(done.history[0]).toMatchObject({ task: report.task, attempt: { answer: '甲乙', result: 'met' } });
        expect(mocks.study).toHaveBeenLastCalledWith({ task: report.task, gap: report.gap, rubric: report.rubric, answer: '甲乙', language: 'zh' });
        expect(await retests()).toEqual([]);
        expect((await call({ kind: 'submit', key, answer: '再改' })).status).toBe(409);
    });

    it('批改期间后台更新本题，结果照常保存', async () => {
        const key = await diagnose();
        mocks.study.mockImplementation(async () => {
            expect((await stored())[0].attempt.answer).toBe('甲乙');
            await db.errorItem.update({ where: { id: 'q' }, data: { masteryProbability: 0.6 } });
            return met;
        });
        expect((await call({ kind: 'submit', key, answer: '甲乙' })).status).toBe(200);
        expect((await stored())[0].attempt.result).toBe('met');
    });

    it('模型失败或额度用完时答案已保存，之后可只重批', async () => {
        const key = await diagnose();
        mocks.study.mockRejectedValue(new Error('timeout'));
        expect((await call({ kind: 'submit', key, answer: '甲乙' })).status).toBe(500);
        expect((await (await call({ kind: 'load' })).json()).history[0].attempt).toMatchObject({ answer: '甲乙', hasImages: false });
        expect(await retests()).toMatchObject([{ id: 'q', ungraded: true }]);
        mocks.config.aiDailyLimit = 1;
        expect((await call({ kind: 'submit', key, answer: '甲和乙' })).status).toBe(429);
        expect((await stored())[0].attempt.answer).toBe('甲和乙');
        mocks.config.aiDailyLimit = 0;
        mocks.study.mockResolvedValue(met);
        const view = await (await call({ kind: 'grade', key })).json();
        expect(view.history[0].attempt).toMatchObject({ answer: '甲和乙', result: 'met' });
    });

    it('手写原图先落盘，难辨可重写，批改后只留转写', async () => {
        const key = await diagnose();
        mocks.study.mockResolvedValue({ transcription: '', assessment: null });
        const unreadable = await (await call({ kind: 'submit', key, images: [PNG] })).json();
        expect(unreadable).toMatchObject({ unreadable: true, history: [{ attempt: { hasImages: true } }] });
        const [{ image }] = (await stored())[0].attempt.images;
        expect(isLocalImage(image)).toBe(true);
        expect(await readStoredImage(image)).not.toBeNull();
        expect(mocks.study).toHaveBeenLastCalledWith(expect.objectContaining({ images: [PNG] }));
        mocks.study.mockResolvedValue({ ...met, transcription: '甲、乙' });
        const view = await (await call({ kind: 'submit', key, images: [PNG] })).json();
        expect(view.history[0].attempt).toMatchObject({ answer: '甲、乙', result: 'met', hasImages: false });
        await expect(readStoredImage(image)).rejects.toMatchObject({ code: 'ENOENT' });
    });
});
