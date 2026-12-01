// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ directory: '', databaseUrl: '' }));

vi.mock('@/lib/prisma', async () => {
    const { PrismaClient } = await import('@prisma/client');
    const { mkdtempSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    state.directory = mkdtempSync(join(tmpdir(), 'error-list-payload-'));
    state.databaseUrl = `file:${join(state.directory, 'test.db')}`;
    return { prisma: new PrismaClient({ datasources: { db: { url: state.databaseUrl } } }) };
});
vi.mock('next-auth', () => ({
    getServerSession: vi.fn(async () => ({ user: { email: 'list@example.com' }, expires: '2099-01-01' })),
}));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import { GET } from '@/app/api/error-items/list/route';
import { GET as FIGURE } from '@/app/api/error-items/[id]/figure/route';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth';

const image = `data:image/png;base64,${'A'.repeat(128 * 1024)}`;
const animation = `<svg>${' '.repeat(64 * 1024)}</svg>`;
const figure = '<svg xmlns="http://www.w3.org/2000/svg"><circle r="5" /></svg>';
const get = (query = '') => GET(new Request(`http://localhost/api/error-items/list?subjectId=math&${query}`));

describe('错题列表大字段与打印回归（真实 SQLite）', () => {
    beforeAll(async () => {
        // 一次创建独立测试库；正式迁移由生产构建流程验证。
        execFileSync(process.execPath, [path.resolve('node_modules/prisma/build/index.js'), 'db', 'push', '--skip-generate'], {
            env: { ...process.env, DATABASE_URL: state.databaseUrl },
            stdio: 'pipe',
        });
        const questions = Array.from({ length: 52 }, (_, index) => ({
            id: `question-${index}`, userId: 'reader', subjectId: 'math',
            createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 52 - index)),
            questionText: `题目 ${index}：求解方程`, originalImageUrl: image,
            answerText: 'x = 1', analysis: '等式两边同时运算', figureSvg: figure, figureScale: 65, figureAlign: 'left',
            svgAnimation: animation, svgAnimationEn: animation, ocrText: '完整 OCR',
            lastPractice: '{"questionText":"历史练习"}',
            mistakeStatus: 'wrong_attempt', difficultyStars: 3, masteryProbability: index === 2 ? 0.1 : index === 3 ? null : index === 4 ? 0.5 : index === 5 ? 0.7 : 0.8,
            knowledgePoints: '["旧知识点"]', source: '语文.pdf｜第1页',
        }));
        // 批量事务只提交一次，避免 NAS 上逐条写入大图片触发大量同步磁盘操作。
        await prisma.$transaction([
            prisma.user.create({ data: { id: 'reader', email: 'list@example.com', password: 'unused-test-hash' } }),
            prisma.user.create({ data: { id: 'other', email: 'other@example.com', password: 'unused-test-hash' } }),
            prisma.subject.create({ data: { id: 'math', name: '数学', userId: 'reader' } }),
            prisma.errorItem.createMany({ data: questions }),
            prisma.knowledgeTag.create({ data: {
                id: 'tag', name: '方程', subject: 'math',
                errorItems: { connect: questions.map(({ id }) => ({ id })) },
            } }),
            prisma.errorItem.create({ data: { id: 'private', userId: 'other', questionText: '其他用户的题目', originalImageUrl: image } }),
            prisma.practiceRecord.createMany({ data: [
                { userId: 'reader', errorItemId: 'question-0', result: null },
                { userId: 'reader', errorItemId: 'question-1', result: 'correct' },
                { userId: 'reader', errorItemId: 'question-2', result: 'correct' },
                { userId: 'reader', errorItemId: 'question-3', result: 'correct' },
                { userId: 'reader', errorItemId: 'question-4', result: 'correct' },
                { userId: 'reader', errorItemId: 'question-5', result: 'correct' },
            ] }),
        ]);
    }, 30_000);

    afterAll(async () => {
        await prisma.$disconnect();
        await rm(state.directory, { recursive: true, force: true });
    });

    it('全部题目跨错题本按首次录入时间分页，编辑不提前、同时间顺序稳定且隔离用户', async () => {
        await prisma.subject.create({ data: { id: 'english-timeline', name: '英语', userId: 'reader' } });
        await prisma.errorItem.createMany({ data: [
            { id: 'timeline-a', userId: 'reader', subjectId: 'math', questionText: '数学新题', originalImageUrl: '', createdAt: new Date('2026-12-01T12:00:00Z') },
            { id: 'timeline-b', userId: 'reader', subjectId: 'english-timeline', questionText: '英语新题', originalImageUrl: '', createdAt: new Date('2026-12-01T12:00:00Z') },
            { id: 'timeline-c', userId: 'reader', questionText: '未分类旧题', originalImageUrl: '', createdAt: new Date('2026-11-30T12:00:00Z'), updatedAt: new Date('2026-12-02T12:00:00Z') },
        ] });
        try {
            const request = (query: string) => GET(new Request(`http://localhost/api/error-items/list?${query}`));
            const first = await (await request('page=1&pageSize=2')).json();
            const second = await (await request('page=2&pageSize=2')).json();
            expect(first.items.map((item: { id: string }) => item.id)).toEqual(['timeline-b', 'timeline-a']);
            expect(first.items.map((item: { subject: { name: string } }) => item.subject.name)).toEqual(['英语', '数学']);
            expect(second.items[0]).toMatchObject({ id: 'timeline-c', subject: null, createdAt: '2026-11-30T12:00:00.000Z' });
            expect(first.total).toBe(55);
            const filtered = await (await request('subjectId=english-timeline&timeRange=all')).json();
            expect(filtered.items.map((item: { id: string }) => item.id)).toEqual(['timeline-b']);
        } finally {
            await prisma.errorItem.deleteMany({ where: { id: { in: ['timeline-a', 'timeline-b', 'timeline-c'] } } });
            await prisma.subject.delete({ where: { id: 'english-timeline' } });
        }
    });

    it('18 道题完整返回且响应小于 12 KiB，只携带原图链接、来源和列表字段', async () => {
        const response = await get('page=1&pageSize=18');
        const text = await response.text();
        const data = JSON.parse(text);

        expect(response.status).toBe(200);
        expect(data).toMatchObject({ total: 52, page: 1, pageSize: 18, totalPages: 3 });
        expect(data.items).toHaveLength(18);
        expect(data.items[0]).toMatchObject({
            id: 'question-0', questionText: '题目 0：求解方程', masteryStatus: 'new',
            mistakeStatus: 'wrong_attempt', difficultyStars: 3, tags: [{ name: '方程' }], source: '语文.pdf｜第1页',
        });
        expect(data.items[0].originalImageUrl).toMatch(/^\/api\/error-items\/question-0\/image\?v=\d+$/);
        expect(text).not.toContain('base64');
        expect(data.items[1].masteryStatus).toBe('mastered');
        for (const item of data.items) {
            for (const field of ['updatedAt', 'ocrText', 'answerText', 'analysis', 'figureSvg', 'svgAnimation', 'svgAnimationEn', 'lastPractice', '_count']) {
                expect(Object.keys(item)).not.toContain(field);
            }
        }
        expect(Buffer.byteLength(text)).toBeLessThan(12 * 1024);
    });

    it('缺少原图不生成缩略图地址，外链原样返回，替换图片后链接更新', async () => {
        await prisma.errorItem.update({ where: { id: 'question-50' }, data: { originalImageUrl: '' } });
        await prisma.errorItem.update({ where: { id: 'question-51' }, data: { originalImageUrl: 'https://example.invalid/source.png' } });
        const data = await (await get('pageSize=100')).json();
        expect(data.items.find((item: { id: string }) => item.id === 'question-50').originalImageUrl).toBe('');
        expect(data.items.find((item: { id: string }) => item.id === 'question-51').originalImageUrl).toBe('https://example.invalid/source.png');
        const previous = data.items[0].originalImageUrl;
        await prisma.errorItem.update({ where: { id: 'question-0' }, data: { updatedAt: new Date('2030-01-01') } });
        const refreshed = await (await get('pageSize=1')).json();
        expect(refreshed.items[0].originalImageUrl).not.toBe(previous);
    });

    it('只返回轻量配图地址，按需读取净化 SVG，并校验用户权限', async () => {
        const list = await (await get('pageSize=1')).json();
        expect(list.items[0]).toMatchObject({ hasSource: true, figurePreviewUrl: '/api/error-items/question-0/figure' });
        expect(list.items[0]).not.toHaveProperty('figureSvg');
        const readFigure = (id: string) => FIGURE(undefined, { params: Promise.resolve({ id }) });
        await prisma.errorItem.update({ where: { id: 'question-0' }, data: { figureSvg: '<svg onload="alert(1)"><script>alert(1)</script><circle r="5"/></svg>' } });
        const response = await readFigure('question-0');
        expect(response.status).toBe(200);
        const data = await response.json();
        expect(data.svg).toContain('<circle');
        expect(data.svg).not.toContain('script');
        expect(data.svg).not.toContain('onload');
        await prisma.errorItem.update({ where: { id: 'question-0' }, data: { figureSvg: figure } });
        expect((await readFigure('private')).status).toBe(404);
        expect((await readFigure('missing')).status).toBe(404);
        vi.mocked(getServerSession).mockResolvedValueOnce(null);
        expect((await readFigure('question-0')).status).toBe(401);
    });
    it('没有配图但有出处与完全无图分别标识，无效旧配图按需回退为空', async () => {
        await prisma.errorItem.update({ where: { id: 'question-50' }, data: { figureSvg: null } });
        await prisma.errorItem.update({ where: { id: 'question-51' }, data: { figureSvg: null, originalImageUrl: '' } });
        const data = await (await get('pageSize=100')).json();
        expect(data.items.find((item: { id: string }) => item.id === 'question-50')).toMatchObject({ hasSource: false });
        expect(data.items.find((item: { id: string }) => item.id === 'question-51')).toMatchObject({ hasSource: false });
        expect(data.items.find((item: { id: string }) => item.id === 'question-51')).not.toHaveProperty('figurePreviewUrl');
        await prisma.errorItem.update({ where: { id: 'question-50' }, data: { originalImageUrl: image, figureSvg: '<svg><script>bad()</script></svg>' } });
        const refreshed = await (await get('pageSize=100')).json();
        expect(refreshed.items.find((item: { id: string }) => item.id === 'question-50')).toMatchObject({ hasSource: true });
        expect(await (await FIGURE(undefined, { params: Promise.resolve({ id: 'question-50' }) })).json()).toEqual({ svg: null });
    });
    it('第二页保持相同排序、数量和用户范围', async () => {
        const data = await (await get('page=2&pageSize=18')).json();
        expect(data).toMatchObject({ total: 52, page: 2, totalPages: 3 });
        expect(data.items).toHaveLength(18);
        expect(data.items[0].id).toBe('question-18');
        expect(data.items[17].id).toBe('question-35');
    });

    it('不指定错题本时仍然隔离其他用户的题目', async () => {
        const response = await GET(new Request('http://localhost/api/error-items/list?pageSize=100'));
        const data = await response.json();
        expect(data.total).toBe(52);
        expect(data.items).toHaveLength(52);
        expect(data.items.map((item: { id: string }) => item.id)).not.toContain('private');
    });

    it('打印视图保留题干、配图、答案、解析和错题本名称，原图换成懒加载链接', async () => {
        const response = await get('view=print&pageSize=1');
        const data = await response.json();
        expect(response.status).toBe(200);
        expect(data.items[0].originalImageUrl).toMatch(/^\/api\/error-items\/question-0\/image\?v=\d+$/);
        expect(data.items[0]).toMatchObject({
            id: 'question-0', questionText: '题目 0：求解方程',
            figureSvg: figure, figureScale: 65, figureAlign: 'left', answerText: 'x = 1', analysis: '等式两边同时运算',
            subject: { name: '数学' }, tags: [{ name: '方程' }],
        });
        expect(Object.keys(data.items[0])).not.toContain('svgAnimation');
        expect(Object.keys(data.items[0])).not.toContain('lastPractice');
        expect(Object.keys(data.items[0])).not.toContain('updatedAt');
    });

    it('打印全部题目时不携带 base64 原图，响应保持轻量', async () => {
        const response = await get('view=print&pageSize=200');
        const text = await response.text();
        const data = JSON.parse(text);
        expect(data.items).toHaveLength(52);
        expect(text).not.toContain('base64');
        // 52 张 128 KiB 原图若随列表返回会超过 6 MiB
        expect(Buffer.byteLength(text)).toBeLessThan(64 * 1024);
    });

    it.each([
        ['unmastered', 49, ['new', 'reviewing']],
        ['new', 47, ['new']],
        ['reviewing', 2, ['reviewing']],
        ['mastered', 3, ['mastered']],
    ] as const)('列表与打印兼容 %s，返回原始单题状态', async (mastery, total, statuses) => {
        for (const view of ['', '&view=print']) {
            const response = await get(`mastery=${mastery}&pageSize=200${view}`);
            const data = await response.json();
            expect(response.status).toBe(200);
            expect(data.total).toBe(total);
            expect([...new Set(data.items.map((item: { masteryStatus: string }) => item.masteryStatus))].sort()).toEqual([...statuses].sort());
            expect(data.items.map((item: { id: string }) => item.id)).not.toContain('private');
            if (mastery === 'new' || mastery === 'unmastered') {
                // 概率高但只有空结果记录的题，仍属于 new。
                expect(data.items.map((item: { id: string }) => item.id)).toContain('question-0');
            }
        }
    });

    it('合并状态与搜索、知识点、题型及用户阈值共同生效', async () => {
        const filtered = await (await get('mastery=unmastered&query=题目 2：&tag=方程&questionTypes=none')).json();
        expect(filtered.total).toBe(1);
        expect(filtered.items[0]).toMatchObject({ id: 'question-2', masteryStatus: 'reviewing' });
        await prisma.user.update({ where: { id: 'reader' }, data: { masteryThreshold: 80 } });
        try {
            const data = await (await get('mastery=unmastered&pageSize=200')).json();
            expect(data.total).toBe(51);
            expect(data.items.find((item: { id: string }) => item.id === 'question-5')).toMatchObject({ masteryStatus: 'reviewing' });
            expect(data.items.map((item: { id: string }) => item.id)).not.toContain('question-1');
        } finally {
            await prisma.user.update({ where: { id: 'reader' }, data: { masteryThreshold: 50 } });
        }
    });

    it('未登录时不能获取列表或打印内容', async () => {
        vi.mocked(getServerSession).mockResolvedValueOnce(null).mockResolvedValueOnce(null);
        expect((await get()).status).toBe(401);
        expect((await get('view=print')).status).toBe(401);
    });
});
