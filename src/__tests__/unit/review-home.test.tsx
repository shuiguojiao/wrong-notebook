import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Home from '@/app/page';
import { LanguageProvider, loadEnTranslations } from '@/contexts/LanguageContext';

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/hooks/use-stats-data', () => ({ useStatsData: () => ({ data: null, loading: false, error: false }) }));
vi.mock('@/lib/api-client', () => ({ apiClient: { get: (url: string, ...args: unknown[]) => url === '/api/checks/pending' ? Promise.resolve({ total: 0, items: [] }) : mocks.get(url, ...args) } }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { name: '小林' } } }) }));
vi.mock('@/components/student/today-task-status', () => ({ TodayTaskStatus: () => <div data-testid="today-task-status" /> }));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock('@/components/student/today-entry', () => ({ TodayEntry: () => null }));
let root: Root;
let container: HTMLDivElement;
const budget = { dailyMinutes: 30, consumedMinutes: 0, remainingMinutes: 30, estimatedMinutes: 25, tomorrowMinutes: 18, todayDurationSec: 0, todayReviewed: 0, backlogHint: false, dayKey: 'u:2026-11-08' };
const items = Array.from({ length: 25 }, (_, index) => ({
    id: String(index), estimatedSec: 60, questionPreview: `题干 ${index}`, nextReviewAt: '2026-11-08T00:00:00Z',
    subjectId: index < 15 ? 'math' : 'english', subjectName: index < 15 ? '数学' : '英语',
}));
function queueOnce(value: object) { mocks.get.mockImplementationOnce(async () => []).mockResolvedValueOnce(value); }
async function render() { await act(async () => root.render(<LanguageProvider><Home /></LanguageProvider>)); }
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })); localStorage.setItem('app-language', 'zh'); sessionStorage.clear();
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    mocks.get.mockReset().mockImplementation(async (url: string) => url === '/api/notebooks' ? [] : { ...budget, items });
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe('今天页复习区域', () => {
    it.each([
        { count: 10, label: '开始复习', greeting: '小林，今天 25 分钟 搞定' },
        { count: 11, label: '先做 10 题 · 约 11 分钟', greeting: '小林，先做 10 题' },
    ])('$count 题按阈值显示按钮与问候，估时只加前十题并向上取整', async ({ count, label, greeting }) => {
        queueOnce({ ...budget, items: items.slice(0, count).map((item, index) => ({ ...item, estimatedSec: index < 10 ? 61 : 1800 })) });
        await render();
        expect(container.querySelector('a[href="/review/session?autostart=1"]')?.textContent).toBe(label);
        expect(container.querySelector('h1')?.textContent).toBe(greeting);
        expect(container.textContent?.includes(`今天共 ${count} 题，约 25 分钟`)).toBe(count > 10);
    });
    it.each([390, 834, 1180])('%spx 保留窄屏清单默认状态，横屏右列默认收起', async width => {
        vi.stubGlobal('matchMedia', (query: string) => ({ matches: width >= (query.includes('1024') ? 1024 : 768), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
        await render();
        expect(container.querySelector('details')?.open).toBe(width >= 768 && width < 1024);
    });
    it('英文大队列显示先做十题与全天灰字', async () => {
        localStorage.setItem('app-language', 'en');
        await loadEnTranslations();
        await render();
        expect(container.querySelector('h1')?.textContent).toBe('小林, Start with 10 questions');
        expect(container.querySelector('a[href="/review/session?autostart=1"]')?.textContent).toBe('Start with 10 questions · About 10 minutes');
        expect(container.textContent).toContain('25 questions today, about 25 minutes');
    });
    it.each([false, true])('注意卡按队列顺序取非空原文，宽屏 %s 最多三条、窄屏最多两条且没有跳转', async wide => {
        vi.stubGlobal('matchMedia', () => ({ matches: wide, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
        queueOnce({ ...budget, items: items.slice(0, 6).map((item, index) => ({ ...item, mistakeLesson: [null, '   ', '  移项要变号  ', '先看条件', '检查单位', '最后检查'][index] })) });
        await render();
        const card = container.querySelector('section[aria-label="复习前先看一眼"]')!;
        expect([...card.querySelectorAll('li')].map(node => node.firstElementChild?.textContent)).toEqual(wide ? ['  移项要变号  ', '先看条件', '检查单位'] : ['  移项要变号  ', '先看条件']);
        expect(card.querySelector('li .text-muted-foreground')?.textContent).toBe('数学');
        expect(card.querySelector('a, button')).toBeNull();
        const paper = card.closest('[data-paper]')!;
        if (!wide) expect(paper.nextElementSibling?.textContent).toBe('明天约 18 分钟');
        else expect(paper.nextElementSibling?.querySelector('#today-questions')).toBeTruthy();
    });
    it('没有下次注意或只有空白时不显示注意卡', async () => {
        queueOnce({ ...budget, items: items.slice(0, 2).map(item => ({ ...item, mistakeLesson: '  ' })) });
        await render();
        expect(container.querySelector('section[aria-label="复习前先看一眼"]')).toBeNull();
    });
    it('概览新字段传递到今日题目列表并渲染公式', async () => {
        queueOnce({ ...budget, items: [{ ...items[0], questionPreview: '旧公式摘要', questionPreviewMarkdown: '计算 $\\frac{1}{2}+x_1^2$' }] });
        await render();
        const link = container.querySelector('ol a')!;
        expect(link.querySelector('.katex')).not.toBeNull();
        expect(link.textContent).not.toContain('旧公式摘要');
        expect(link.getAttribute('href')).toBe('/error-items/0');
    });
    it('便签显示同源分钟与科目题数，整行进入单科，手机清单收起且可展开前六题及全部', async () => {
        await render();
        expect(mocks.get).toHaveBeenCalledWith('/api/review/due?format=overview');
        expect(container.querySelector('select')).toBeNull();
        expect(container.textContent).not.toContain('只复习某一科');
        expect(container.textContent).not.toContain('需要看一眼');
        const start = [...container.querySelectorAll('a')].find(node => node.textContent === '先做 10 题 · 约 10 分钟')!;
        expect(start.getAttribute('href')).toBe('/review/session?autostart=1');
        expect([...container.querySelectorAll('a')].filter(node => node.textContent === '先做 10 题 · 约 10 分钟')).toHaveLength(1);
        expect(container.textContent).toContain('今天要复习'); expect(container.textContent).toContain('15 题'); expect(container.textContent).toContain('10 题');
        expect(container.querySelector('[aria-label="已复习 0 题，应复习 15 题"]')?.textContent).toBe('0/15');
        expect(container.querySelector('[aria-label="已复习 0 题，应复习 10 题"]')?.textContent).toBe('0/10');
        const subject = [...container.querySelectorAll('a')].find(node => node.textContent?.startsWith('数学'))!;
        expect(subject.getAttribute('href')).toBe('/review/session?subjectId=math&autostart=1');
        expect(container.querySelector('details')?.open).toBe(false);
        expect(container.querySelectorAll('ol li')).toHaveLength(6);
        await act(async () => [...container.querySelectorAll('button')].find(node => node.textContent === '查看全部 25 题')!.click());
        expect(container.querySelectorAll('ol li')).toHaveLength(25);
        expect(container.querySelector('h1')?.textContent).toBe('小林，先做 10 题');
        expect(container.querySelector('mark')?.textContent).toBe('先做 10 题');
        expect(container.querySelector('summary')?.textContent).toBe('看看是哪 25 题');
        expect(container.textContent?.match(/看看是哪 25 题/g)).toHaveLength(1);
        expect([...container.querySelectorAll('button')].some(node => node.textContent === '看看是哪 25 题')).toBe(false);
        expect(container.textContent).toContain('明天约 18 分钟');
        const details = container.querySelector('details')!;
        await act(async () => details.querySelector('summary')!.click());
        expect(details.open).toBe(true);
        expect(container.querySelector('ol a')?.getAttribute('href')).toBe('/error-items/0');
        for (const text of ['复习中', '做错了', '第 1 / 6 轮', '再练一道', '间隔', '默认 20']) expect(container.textContent).not.toContain(text);
    });
    it('依据所有错题本省略共同前缀，卡片与题目列表显示一致', async () => {
        mocks.get.mockImplementation(async (url: string) => url === '/api/notebooks'
            ? [{ name: '小明·数学' }, { name: '小明·英语' }]
            : { ...budget, items: items.map(item => ({ ...item, subjectName: `小明·${item.subjectName}` })) });
        await render();
        expect(container.textContent).not.toContain('小明·');
        expect(container.querySelector('section ul a')?.textContent).toContain('数学');
        expect(container.querySelector('section ul a')?.getAttribute('href')).toBe('/review/session?subjectId=math&autostart=1');
        expect(container.querySelector('ol a')?.textContent).toContain('数学');
    });
    it('队列外错题本没有共同前缀时保留名称', async () => {
        mocks.get.mockImplementation(async (url: string) => url === '/api/notebooks'
            ? [{ name: '小明·数学' }, { name: '小明·英语' }, { name: '语文' }]
            : { ...budget, items: items.map(item => ({ ...item, subjectName: `小明·${item.subjectName}` })) });
        await render();
        expect(container.querySelector('section ul a')?.textContent).toContain('小明·数学');
    });
    it('错题本列表加载失败仍能复习，保留完整名称和编码后的科目参数', async () => {
        mocks.get.mockImplementation(async (url: string) => {
            if (url === '/api/notebooks') throw new Error('离线');
            return { ...budget, items: [{ ...items[0], subjectId: 'math & 中文', subjectName: '小明·数学' }] };
        });
        await render();
        const row = container.querySelector('section ul a')!;
        expect(row.textContent).toContain('小明·数学');
        expect(new URL(row.getAttribute('href')!, 'http://localhost').searchParams.get('subjectId')).toBe('math & 中文');
        expect(container.querySelector('[role="alert"]')).toBeNull();
    });
    it('未分类科目保留统计但不生成错误的筛选入口', async () => {
        queueOnce({ ...budget, items: [{ id: 'legacy', nextReviewAt: null }] });
        await render();
        expect(container.querySelector('section ul')?.textContent).toContain('未分类');
        expect(container.querySelector('section ul a')).toBeNull();
    });
    it('科目进度显示已复习与应复习数，完成后显示对勾与完成，整行入口保持不变', async () => {
        queueOnce({ ...budget, items: items.slice(0, 2), reviewedSubjects: [
            { subjectId: 'math', subjectName: '数学', count: 1 },
            { subjectId: 'english', subjectName: '英语', count: 3 },
        ] });
        await render();
        const done = container.querySelector('[role="img"][aria-label="完成"]')!;
        expect(done.textContent).toBe('完成');
        expect(done.querySelector('svg')).not.toBeNull();
        const pending = container.querySelector('[role="img"][aria-label="已复习 1 题，应复习 3 题"]')!;
        expect(pending.textContent).toBe('1/3');
        expect(pending.querySelector('svg')).toBeNull();
        expect(pending.closest('a')?.getAttribute('href')).toBe('/review/session?subjectId=math&autostart=1');
        expect(container.querySelector('input[type="checkbox"]')).toBeNull();
        expect(container.querySelector('section ul')?.textContent).toContain('英语 · 3 题完成');
        expect(container.querySelector('a[href*="subjectId=english"]')).toBeNull();
    });
    it.each(['zh', 'en'])('%s 平板清单默认收起，只用列表标题展开与折叠', async language => {
        localStorage.setItem('app-language', language);
        await loadEnTranslations();
        vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
        await render();
        expect(container.querySelector('details')?.open).toBe(false);
        expect(container.querySelectorAll('ol li')).toHaveLength(6);
        expect(container.querySelector('section[aria-label] button[aria-controls="today-questions"]')).toBeNull();
        expect(container.textContent).not.toContain(language === 'zh' ? '看看是哪 25 题' : 'See today’s 25 questions');
        const toggle = container.querySelector('summary')!;
        expect(toggle.textContent).toBe(language === 'zh' ? '今天的 25 题' : "Today's 25 questions");
        await act(async () => toggle.click());
        expect(container.querySelector('details')?.open).toBe(true);
        await act(async () => toggle.click());
        expect(container.querySelector('details')?.open).toBe(false);
    });
    it('明日用时与紧凑状态紧跟复习卡，不再夹入奖励组件', async () => {
        await render();
        const card = container.querySelector('section[aria-label="今天要复习"]')!.closest('[data-paper]')!;
        expect(card.nextElementSibling?.textContent).toBe('明天约 18 分钟');
        expect(card.nextElementSibling?.nextElementSibling?.getAttribute('data-testid')).toBe('today-task-status');
    });
    it('全部完成时只显示完成卡，不重复展示已完成科目卡', async () => {
        queueOnce({ ...budget, items: [], todayReviewed: 2, reviewedSubjects: [{ subjectId: 'math', subjectName: '数学', count: 2 }] });
        await render();
        expect(container.querySelector('section[aria-label="今天要复习"]')).toBeNull();
        expect(container.textContent).toContain('今天的错题清空啦');
        expect(container.querySelectorAll('[data-stamp="done"]')).toHaveLength(1);
    });
    it('没有到期题时不显示题量、科目标签或开始按钮', async () => {
        queueOnce({ ...budget, items: [] }); await render();
        expect(container.textContent).toContain('今天没有需要复习的错题');
        expect(container.querySelector('a[href*="/review/session"]')).toBeNull(); expect(container.querySelector('select')).toBeNull();
        expect(container.querySelector('details')).toBeNull(); expect(container.textContent).not.toContain('25 题');
    });
    it('完成后返回且已无到期题时展示完成状态，不显示开始入口', async () => {
        sessionStorage.setItem('review-completed', '2'); queueOnce({ ...budget, todayReviewed: 2, todayDurationSec: 125, items: [] }); await render();
        expect(container.textContent).toContain('今天的错题清空啦');
        expect(container.textContent).toContain('2 题 · 用了 3 分钟');
        expect(container.querySelector('a[href*="mode=extra"]')?.getAttribute('href')).toBe('/review/session?mode=extra&autostart=1');
    });
    it('加载失败可重试，重试期间保持加载提示', async () => {
        mocks.get.mockImplementationOnce(async () => []).mockRejectedValueOnce(new Error('离线')); await render();
        expect(container.querySelector('[role="alert"]')).toBeTruthy();
        await act(async () => container.querySelector('button')!.click());
        expect(container.querySelector('[role="alert"]')).toBeNull(); expect(container.querySelector('details')).toBeTruthy();
    });
    it('返回首页后显示已完成题数提示，不存新的用户偏好', async () => {
        sessionStorage.setItem('review-completed', '3'); await render();
        expect(container.textContent).toContain('本次已完成 3 题'); expect(sessionStorage.getItem('review-completed')).toBeNull();
    });
    it('没排进今天的题常驻显示数量和其中要重测的题数，没有积压时不显示', async () => {
        queueOnce({ ...budget, items, backlog: { count: 40, retests: 12 } }); await render();
        expect(container.textContent).toContain('还有 40 题在排队，其中 12 题要重测');
        await act(async () => root.unmount()); root = createRoot(container);
        queueOnce({ ...budget, items, backlog: { count: 3, retests: 0 } }); await render();
        expect(container.textContent).toContain('还有 3 题在排队，每天会自动安排一些'); expect(container.textContent).not.toContain('重测');
        await act(async () => root.unmount()); root = createRoot(container);
        queueOnce({ ...budget, items, backlog: { count: 0, retests: 0 } }); await render();
        expect(container.textContent).not.toContain('题在排队');
    });
    it('积压提示按账户和应用日历日只展示一次', async () => {
        queueOnce({ ...budget, items, backlogHint: true }); await render();
        expect(container.textContent).toContain('有些题已经往后排了');
        await act(async () => root.unmount()); root = createRoot(container);
        queueOnce({ ...budget, items, backlogHint: true }); await render();
        expect(container.textContent).not.toContain('有些题已经往后排了');
        await act(async () => root.unmount()); root = createRoot(container);
        queueOnce({ ...budget, dayKey: 'u:2026-11-09', items, backlogHint: true }); await render();
        expect(container.textContent).toContain('有些题已经往后排了');
    });

});
