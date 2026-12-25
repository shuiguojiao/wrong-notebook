// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { ReviewSession } from '@/components/review/review-session';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), push: vi.fn(), confirm: vi.fn(), toast: vi.fn(), store: new Map<string, unknown>() }));
vi.mock('@/lib/api-client', () => ({ apiClient: { get: mocks.get, post: mocks.post, delete: vi.fn() } }));
vi.mock('@/lib/feedback', () => ({ confirmDialog: mocks.confirm, toast: { info: mocks.toast, success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push, replace: vi.fn() }), usePathname: () => '/review/session', useSearchParams: () => new URLSearchParams() }));
// jsdom 没有 IndexedDB，只替换读写层；真实存储由浏览器端到端测试覆盖。
vi.mock('@/lib/review-draft-store', async original => ({
    ...await original<typeof import('@/lib/review-draft-store')>(),
    readReviewDraft: async (key: string) => mocks.store.get(key),
    writeReviewDraft: async (key: string, value: unknown) => { mocks.store.set(key, structuredClone(value)); },
    deleteReviewDraft: async (key: string) => { mocks.store.delete(key); },
    purgeReviewDrafts: async (day: string) => { for (const key of mocks.store.keys()) if (!key.startsWith(`${day}|`)) mocks.store.delete(key); },
}));

const day = 'u:2026-12-25';
let dayKey = day;
let root: Root;
let container: HTMLDivElement;
let questionText = '原题题干';
let queue: { id: string; subjectName: string; nextReviewAt: null; useVariant?: boolean }[];
const active = () => container.querySelector<HTMLElement>('[data-review-question]:not([hidden])')!;
const field = () => active().querySelector<HTMLTextAreaElement>('textarea[id^="review-answer-"]')!;
async function settle() { await act(async () => { await vi.advanceTimersByTimeAsync(500); }); }
async function open(subjectId = '') {
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    await act(async () => root.render(<LanguageProvider><ReviewSession initialSubjectId={subjectId} /></LanguageProvider>));
    await settle();
}
/** 不经过“返回”，模拟刷新或系统回收页面。 */
async function reload(subjectId = '') { await act(async () => root.unmount()); container.remove(); await open(subjectId); }
async function click(text: string) {
    await act(async () => [...container.querySelectorAll('button')].find(node => !node.closest('[hidden]') && node.textContent?.trim() === text)!.click());
}
async function type(text: string) {
    await act(async () => active().querySelector<HTMLButtonElement>('[role="tab"][id$="-typing-tab"]')!.click());
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), text);
        field().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await settle();
}

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    localStorage.clear(); localStorage.setItem('app-language', 'zh');
    mocks.store.clear(); mocks.push.mockReset(); mocks.toast.mockReset(); mocks.confirm.mockReset().mockResolvedValue(true);
    dayKey = day; questionText = '原题题干';
    queue = ['a', 'b', 'c'].map(id => ({ id, subjectName: '数学', nextReviewAt: null }));
    mocks.post.mockReset().mockImplementation(async (url: string) => url === '/api/practice/record'
        ? { id: 'r', rewards: [], result: 'wrong', reviewPlan: { stage: 0, nextReviewAt: null } } : { correct: false, reason: '不对' });
    mocks.get.mockReset().mockImplementation(async (url: string) => url.startsWith('/api/review/due') ? { items: queue, dayKey }
        : url === '/api/settings' ? {} : { id: url.split('/').at(-1), questionText, answerText: '标准答案', analysis: '解析' });
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('复习草稿与进度恢复', () => {
    it('写到一半刷新后答案还在，并提示已恢复', async () => {
        await open(); await type('写到一半'); await reload();
        expect(field().value).toBe('写到一半'); expect(mocks.toast).toHaveBeenCalledTimes(1);
    });
    it('做完一题后刷新，回到同一组的下一题；队列已变也不重新开始', async () => {
        await open(); await click('不会做'); await click('方法不会'); await click('明天再见'); await settle();
        expect(active().dataset.reviewQuestion).toBe('b'); await type('第二题');
        queue = [queue[2], queue[1]]; await reload();
        expect(active().dataset.reviewQuestion).toBe('b'); expect(field().value).toBe('第二题');
        expect(container.textContent).toContain('2 / 3');
        expect([...mocks.store.keys()].some(key => key.endsWith('|a'))).toBe(false);
    });
    it('提交后没确认就刷新，回到提交前的作答', async () => {
        await open(); await type('已提交'); await click('核对答案'); await reload();
        expect(active().querySelector('[data-answering="true"]')).toBeTruthy(); expect(field().value).toBe('已提交');
    });
    it('跳过、主动返回后不再恢复本题草稿', async () => {
        await open(); await type('不要了'); await click('跳过'); await settle();
        expect([...mocks.store.keys()].some(key => key.endsWith('|a'))).toBe(false);
        await type('也不要了'); await click('返回'); await settle();
        expect(mocks.push).toHaveBeenCalledWith('/');
        await reload(); expect(active().dataset.reviewQuestion).toBe('a'); expect(mocks.toast).not.toHaveBeenCalled();
    });
    it('刚恢复就返回，还没触发的自动保存不会把草稿写回', async () => {
        await open(); await type('不要了');
        await act(async () => root.unmount()); container.remove();
        container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
        await act(async () => root.render(<LanguageProvider><ReviewSession initialSubjectId="" /></LanguageProvider>));
        expect(field().value).toBe('不要了');
        await click('返回'); await settle();
        expect([...mocks.store.keys()].some(key => key.endsWith('|a'))).toBe(false);
    });
    it('换了账户或日期时不恢复，并清掉旧草稿', async () => {
        await open(); await type('昨天写的'); dayKey = 'u:2026-12-26'; await reload();
        expect(mocks.toast).not.toHaveBeenCalled();
        expect([...mocks.store.keys()].every(key => key.startsWith('u:2026-12-26|'))).toBe(true);
    });
    it('题面改过后不套用旧草稿', async () => {
        await open(); await type('旧题的答案'); questionText = '改过的题干'; await reload();
        expect(mocks.toast).not.toHaveBeenCalled(); expect(active().textContent).not.toContain('旧题的答案');
    });
    it('变式题刷新后沿用原来的题面，不重新生成', async () => {
        queue = [{ ...queue[0], useVariant: true }];
        const variant = { questionText: '变式题干', answerText: '变式答案', analysis: '', difficulty: 'medium', variantToken: 'token', generatedAt: '2026-12-25T00:00:00.000Z' };
        mocks.post.mockResolvedValue(variant);
        await open(); await type('变式作答'); await reload();
        expect(active().textContent).toContain('变式题干'); expect(field().value).toBe('变式作答');
        expect(mocks.post.mock.calls.filter(([url]) => url === '/api/practice/generate')).toHaveLength(1);
    });
});
