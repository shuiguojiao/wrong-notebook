import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import type { Dispatch, ReactNode, SetStateAction } from 'react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OriginalReview } from '@/components/review/original-review';
import { ReviewSession } from '@/components/review/review-session';
import { ReviewSummary } from '@/components/review/review-summary';
import { FocusShellContext } from '@/contexts/FocusShellContext';
import { LanguageProvider, loadEnTranslations } from '@/contexts/LanguageContext';
import type { ReviewOutcome } from '@/lib/review-session';

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn(), push: vi.fn(), replace: vi.fn(), confirm: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiClient: { get: (url: string) => url === '/api/student-progress' ? Promise.reject(new Error('进度取数失败')) : url === '/api/user' ? Promise.resolve({ rewardsEnabled: true }) : url === '/api/rewards/summary' ? Promise.resolve({ enabled: false }) : mocks.get(url), post: mocks.post, delete: mocks.delete }, ApiError: class extends Error {} }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push, replace: mocks.replace }) }));
vi.mock('@/lib/feedback', () => ({ confirmDialog: mocks.confirm }));
vi.mock('@/contexts/TimeZoneContext', () => ({ useTimeZone: () => ({ timeZone: 'Asia/Shanghai' }) }));

let root: Root;
let container: HTMLDivElement;
const item = { id: 'a', questionText: '原题题干', answerText: '标准答案', analysis: '解析正文', wrongAnswerText: '过去的错答', originalImageUrl: '/test.png' };
const variant = { questionText: '变式题干', answerText: '变式答案', analysis: '变式解析', difficulty: 'medium' as const, variantToken: 'signed-variant', generatedAt: '2026-12-04T00:00:00.000Z' };
const snapshot = [{ id: 'a', subjectName: '数学', questionPreview: '原题摘要', nextReviewAt: '2026-11-07T16:00:00Z' }, { id: 'b', subjectName: '英语', nextReviewAt: '2026-11-07T16:00:00Z' }];
const record = { rewards: [{ type: 'review', points: 1, meta: {}, createdAt: '2026-11-11T04:00:00Z' }], id: 'r1', result: 'correct', reviewPlan: { stage: 1, nextReviewAt: '2026-11-09T16:00:00Z' } };
const active = () => container.querySelector<HTMLElement>('[data-review-question]:not([hidden])') ?? container;
async function render(node: ReactNode) { await act(async () => root.render(<LanguageProvider>{node}</LanguageProvider>)); }
function button(text: string) {
    const found = [...container.querySelectorAll('button')].find(element => !element.closest('[hidden], .hidden') && (element.textContent === text || element.getAttribute('aria-label') === text));
    expect(found, text).toBeTruthy(); return found!;
}
async function click(text: string) { await act(async () => button(text).click()); }
async function answer(text: string) {
    const process = active().querySelector<HTMLButtonElement>('.review-process-toggle');
    if (process?.getAttribute('aria-expanded') === 'false') await act(async () => process.click());
    await act(async () => active().querySelector<HTMLButtonElement>('[role="tab"][id$="-typing-tab"]')!.click());
    const field = active().querySelector<HTMLTextAreaElement>('textarea[id^="review-answer-"]')!;
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, text);
        field.dispatchEvent(new Event('input', { bubbles: true }));
    });
}
async function grade() {
    mocks.post.mockResolvedValueOnce({ correct: true, reason: '答案正确' });
    await answer('本次作答'); await click('核对答案');
}
async function save() { mocks.post.mockResolvedValueOnce(record); await click('还不太熟'); }

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    localStorage.setItem('language', 'zh'); sessionStorage.clear();
    localStorage.setItem('app-language', 'zh');
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
    mocks.post.mockReset(); mocks.delete.mockReset().mockResolvedValue({ success: true }); mocks.confirm.mockResolvedValue(true);
    mocks.get.mockReset().mockImplementation(async (url: string) => {
        if (url.startsWith('/api/review/due')) return { items: snapshot };
        if (url === '/api/settings') return {};
        return item;
    });
});
afterEach(async () => {
    await act(async () => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals();
});

describe('专注复习会话', () => {
    it.each(['zh', 'en'])('%s 判错后在标题下、答案对照前显示第一处错误，保存仍只传原判题依据', async language => {
        localStorage.setItem('app-language', language);
        if (language === 'en') await loadEnTranslations();
        const firstMistake = language === 'en' ? 'In step 2, change the sign when moving a term.' : '第 2 步移项时应变号';
        mocks.post.mockResolvedValueOnce({ correct: false, reason: '移项符号有误，导致结果错误', firstMistake });
        await render(<OriginalReview id="a" onSaved={() => {}} />);
        await answer('第 1 步正确\n第 2 步移项不变号');
        await click(language === 'en' ? 'Check answer' : '核对答案');
        const title = container.querySelector('.review-feedback-body h2')!;
        const noteTitle = container.querySelector('.review-feedback-body h3')!;
        expect(noteTitle.textContent).toBe(language === 'en' ? 'Your first mistake is here' : '第一处错在这里');
        const note = noteTitle.closest('[data-paper="note"]')!;
        expect(note.textContent).toContain(firstMistake);
        expect(title.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(note.compareDocumentPosition(container.querySelector('dl')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(noteTitle.querySelector('mark')).toBeTruthy();
        if (language === 'zh') {
            await click('计算粗心');
            mocks.post.mockResolvedValueOnce(record);
            await click('明天再见');
            const payload = mocks.post.mock.calls.find(([url]) => url === '/api/practice/record')?.[1];
            expect(payload).toMatchObject({ gradeReason: '移项符号有误，导致结果错误' });
            expect(payload).not.toHaveProperty('firstMistake');
        }
    });

    it.each([
        { correct: false }, { correct: false, firstMistake: '' }, { correct: false, firstMistake: '   ' },
        { correct: true, firstMistake: '不应展示' }, { correct: null, firstMistake: '不应展示' },
    ])('没有可定位的判错提示时不渲染便签：%j', async result => {
        mocks.post.mockResolvedValueOnce({ ...result, reason: '判题依据' });
        await render(<OriginalReview id="a" onSaved={() => {}} />);
        await answer('本次作答'); await click('核对答案');
        expect(container.textContent).not.toContain('第一处错在这里');
        expect(container.textContent).not.toContain('不应展示');
        expect(container.querySelectorAll('dl [data-kind]')).toHaveLength(3);
    });
    it('选项与补充文字一起核对，撤回后两者都可继续修改', async () => {
        mocks.get.mockImplementation(async (url: string) => url === '/api/settings' ? {} : {
            ...item, questionType: 'single_choice', questionText: '选出质数\nA. 6 B. 7 C. 8',
        });
        await render(<OriginalReview id="a" onSaved={() => {}} />);
        const optionB = () => container.querySelector<HTMLInputElement>('input[type="radio"][value="B"]')!;
        await act(async () => optionB().click());
        await answer('我用了排除法');
        expect(mocks.post).not.toHaveBeenCalled();
        mocks.post.mockResolvedValueOnce({ correct: true, reason: '答案正确' });
        await click('核对答案');
        expect(mocks.post).toHaveBeenCalledWith('/api/practice/grade', expect.objectContaining({ userAnswer: 'B\n我用了排除法' }), expect.anything());
        await click('撤回，继续写');
        expect(optionB().checked).toBe(true);
        expect(container.querySelector<HTMLTextAreaElement>('textarea[id^="review-answer-"]')?.value).toBe('我用了排除法');
    });

    it('原题作答时只预取后面两道变式，前进后扩展预取范围且不重生成已预取题', async () => {
        const later = ['b', 'c', 'd', 'e'].map(id => ({ id, useVariant: true }));
        mocks.get.mockImplementation(async (url: string) => url.includes('/api/review/due') ? { items: [snapshot[0], ...later] }
            : url === '/api/settings' ? {} : { ...item, id: url.split('/').at(-1) });
        mocks.post.mockResolvedValue(variant);
        await render(<ReviewSession initialSubjectId="" />);
        expect(mocks.post.mock.calls.map(call => call[1].errorItemId)).toEqual(['b', 'c']);
        expect(active().textContent).toContain('原题题干');
        await click('跳过');
        expect(mocks.post.mock.calls.map(call => call[1].errorItemId)).toEqual(['b', 'c', 'd']);
        expect(active().querySelector('.review-prompt')?.textContent).toContain('变式题');
    });

    it.each([408, 429, 500])('变式生成返回 %i 时轻提示并继续做原题', async status => {
        mocks.get.mockResolvedValueOnce({ items: [{ ...snapshot[0], useVariant: true }] });
        mocks.post.mockRejectedValueOnce({ status });
        await render(<ReviewSession initialSubjectId="" />);
        expect(mocks.post).toHaveBeenCalledWith('/api/practice/generate', { errorItemId: 'a', language: 'zh', mode: 'variant_review' },
            expect.objectContaining({ timeout: 20_000, quietAiErrors: true }));
        expect(active().textContent).toContain('这次先做原题');
        expect(active().textContent).toContain('原题题干');
        expect(active().querySelector('[role="alert"]')).toBeNull();
    });

    it('可只看原题题干，变式错答使用同一判题与确认流程并保存提醒', async () => {
        mocks.get.mockResolvedValueOnce({ items: [{ ...snapshot[0], useVariant: true }] })
            .mockResolvedValueOnce({ ...item, questionType: 'single_choice' });
        mocks.post.mockResolvedValueOnce(variant);
        await render(<ReviewSession initialSubjectId="" />);
        const peek = [...active().querySelectorAll('summary')].find(summary => summary.textContent === '看原题')!;
        const disclosure = peek.closest('details')!;
        expect(disclosure.open).toBe(false);
        expect(disclosure.textContent).toContain('原题题干');
        expect(disclosure.textContent).not.toContain('标准答案');
        expect(active().textContent).not.toContain('单选题');
        expect(active().querySelector('img')).toBeNull();
        mocks.post.mockResolvedValueOnce({ correct: false, reason: '少写了一步' });
        await answer('本次作答'); await click('核对答案');
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/grade',
            expect.objectContaining({ errorItemId: 'a', mode: 'variant_review', variantToken: variant.variantToken }), expect.anything());
        expect(active().textContent).toContain('变式答案');
        expect(active().textContent).not.toContain('过去的错答');
        const lesson = active().querySelector<HTMLInputElement>('input[maxlength="80"]')!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(lesson, '先检查条件');
            lesson.dispatchEvent(new Event('input', { bubbles: true }));
        });
        mocks.post.mockResolvedValueOnce({ ...record, result: 'wrong' });
        await click('审题出错');
        await click('明天再见');
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({
            errorItemId: 'a', source: 'variant_review', variantToken: variant.variantToken, result: 'wrong',
            userAnswer: '本次作答', gradeReason: '少写了一步', mistakeLesson: '先检查条件', mistakeCause: 'reading',
        }));
    });

    it.each([390, 1180])('%spx 可从更多切回原题，先确认放弃已有答案', async width => {
        vi.stubGlobal('innerWidth', width);
        mocks.get.mockResolvedValueOnce({ items: [{ ...snapshot[0], useVariant: true }] });
        mocks.post.mockResolvedValueOnce(variant);
        await render(<ReviewSession initialSubjectId="" />);
        await answer('还没提交的变式答案');
        async function switchQuestion() {
            await act(async () => button('更多').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
            const menu = document.querySelector<HTMLElement>('[role="menuitem"]')!;
            expect(menu.textContent).toBe('换成原题');
            await act(async () => menu.click());
        }
        mocks.confirm.mockResolvedValueOnce(false);
        await switchQuestion();
        expect(active().querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('还没提交的变式答案');
        await switchQuestion();
        expect(active().querySelector('.review-prompt')?.textContent).not.toContain('变式题');
        expect(active().textContent).toContain('原题题干');
        expect(active().querySelector<HTMLTextAreaElement>('textarea')?.value).toBe('');
        await grade();
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/grade', expect.objectContaining({ mode: 'original' }), expect.anything());
    });

    it.each([390, 834, 1180])('%spx 作答保留题面和浅色答题纸，核对按钮固定在作答区底部', async width => {
        vi.stubGlobal('innerWidth', width);
        await render(<ReviewSession initialSubjectId="" />);
        const question = active();
        expect(question.querySelector('[data-answering="true"]')).toBeTruthy();
        expect(question.querySelector('.review-prompt[data-paper="paper"]')?.textContent).toContain('原题题干');
        expect(question.querySelector('.review-response[data-paper="paper"]')).toBeTruthy();
        expect([...question.querySelectorAll('.review-answer-action button')].map(node => node.textContent)).toEqual(['不会做', '核对答案']);
        expect(question.querySelector('.answer-submit-top')).toBeNull();
        expect(question.querySelector('.review-answer-action button')?.classList.contains('min-h-11')).toBe(true);
        expect(question.querySelector('.review-answer-action')?.previousElementSibling?.classList.contains('review-answer-body')).toBe(true);
        expect(button('核对答案')).toBeTruthy();
        expect(question.querySelector('[role="dialog"], [aria-modal], img, a[href^="/checks"]')).toBeNull();
        const css = readFileSync('src/app/globals.css', 'utf8');
        expect(css).toMatch(/\.review-focus-layout \.review-answer-action \{\s*position: sticky;[\s\S]*?justify-content: flex-end/);
        expect(css).toContain('.review-drawer .review-answer-body { padding-bottom: 3rem; }');
        if (width < 768) {
            expect(css).toMatch(/@media \(max-width: 767px\)[\s\S]*?\.review-drawer\s*\{\s*position: fixed/);
            expect(question.querySelector('[data-drawer-size="normal"]')).toBeTruthy();
        } else if (width < 1024) {
            expect(css).toMatch(/@media \(min-width: 768px\)[\s\S]*?\.review-drawer \.review-response \{ min-height: 26rem/);
            expect(question.querySelector('.review-action-bar')?.classList.contains('fixed')).toBe(true);
        } else {
            expect(css).toMatch(/@media \(min-width: 1024px\) \{[\s\S]*?\.review-answer-layout \{[\s\S]*?grid-template-columns: minmax\(0, 55fr\) minmax\(0, 45fr\)/);
            expect(css).toContain('.review-answer-layout > .review-prompt { min-height: 0; overflow-y: auto; }');
            const submit = question.querySelector('.review-answer-action')!;
            expect(submit.previousElementSibling?.classList.contains('review-answer-body')).toBe(true);
            expect(question.querySelector('.review-answer-body .review-action-bar')).toBeNull();
        }
    });
    it('仅宽屏限制卡片高度，两栏正文独立滚动且操作栏不收缩、不遮住正文', () => {
        const css = readFileSync('src/app/globals.css', 'utf8');
        const wide = css.match(/@media \(min-width: 1024px\) \{([\s\S]*?)\n\}/)![1];
        expect(wide).toMatch(/\.review-focus-layout:has\(\.review-answer-layout\) \{[^}]*height: calc\(100dvh - 2 \* var\(--review-page-inset, 1rem\) - env\(safe-area-inset-bottom, 0px\)\);[^}]*min-height: 0;[^}]*padding-bottom: 0;/);
        expect(wide).toContain('.review-focus-layout:has(.review-answer-layout) > header { flex: none; }');
        expect(wide).toMatch(/\.review-focus-layout:has\(\.review-answer-layout\) > div \{[^}]*flex: 1;[^}]*min-height: 0;/);
        expect(wide).toMatch(/\.review-answer-layout \{[^}]*grid-template-rows: minmax\(0, 1fr\);[^}]*min-height: 0;/);
        expect(wide).toContain('.review-answer-layout > .review-prompt { min-height: 0; overflow-y: auto; }');
        expect(wide).toMatch(/\.review-feedback-body \{[^}]*display: flex;[^}]*flex: 1;[^}]*min-height: 0;[^}]*overflow-y: auto;/);
        expect(wide).toMatch(/\.review-answer-layout > \.review-response > \.review-action-bar \{[^}]*position: static;[^}]*flex: none;/);
        expect(wide).toContain('.review-focus-layout .review-answer-action { position: static; background: transparent; padding: 0; }');
        expect(css).toContain('.review-feedback-body { display: contents; }');
    });
    it.each([
        { correct: true, labels: ['还不太熟', '会了，下一题'] },
        { correct: false, labels: ['概念不清', '方法不会', '审题出错', '计算粗心', '记忆遗漏', '明天再见', '我觉得我是对的'] },
        { correct: null, labels: ['没做对', '还不太熟', '会了'] },
    ])('长材料对照时，自评与可滚动正文分离且顺序保持不变（判题 $correct）', async ({ correct, labels }) => {
        vi.stubGlobal('innerWidth', 1180);
        vi.stubGlobal('innerHeight', 820);
        const longText = '长阅读材料。'.repeat(600);
        mocks.get.mockImplementation(async (url: string) => {
            if (url.startsWith('/api/review/due')) return { items: snapshot };
            if (url === '/api/settings') return {};
            return { ...item, questionText: longText, analysis: '长解析。'.repeat(300) };
        });
        if (correct === null) mocks.post.mockReturnValueOnce(new Promise(() => {}));
        else mocks.post.mockResolvedValueOnce({ correct, reason: '对照提示。'.repeat(100) });
        await render(<ReviewSession initialSubjectId="" />);
        await answer('本次长材料作答');
        await click('核对答案');
        await click('展开全文');
        const layout = active().querySelector('[data-answering="false"]')!;
        const prompt = layout.querySelector('.review-prompt')!;
        expect(prompt.textContent).toContain(longText);
        expect(prompt.querySelector('[data-paper] img')).toBeTruthy();
        const response = layout.querySelector(':scope > .review-response')!;
        const body = response.querySelector('.review-feedback-body')!;
        const actions = response.querySelector(':scope > .review-action-bar')!;
        expect(body.textContent).toContain('本次长材料作答');
        expect(body.textContent).toContain('标准答案');
        expect(body.nextElementSibling).toBe(actions);
        expect(body.querySelector('.review-action-bar')).toBeNull();
        expect([...actions.querySelectorAll('button')].map(node => node.textContent)).toEqual(labels);
        expect(actions.querySelector('[tabindex]')).toBeNull();
    });
    it('手机长题按六行实测折叠，展开与收起保留全文、答案及输入节点', async () => {
        vi.stubGlobal('innerWidth', 390);
        vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
            return this.classList.contains('review-question-text') ? 400 : 0;
        });
        await render(<OriginalReview id="a" onSaved={vi.fn()} />);
        const text = container.querySelector('.review-question-text')!;
        const field = container.querySelector('textarea');
        expect(text.getAttribute('data-collapsed')).toBe('true');
        expect(button('展开全文').getAttribute('aria-expanded')).toBe('false');
        await answer('折叠草稿');
        await click('展开全文');
        expect(text.getAttribute('data-collapsed')).toBe('false');
        expect(text.textContent).toContain('原题题干');
        await click('收起全文');
        expect(text.getAttribute('data-collapsed')).toBe('true');
        expect(container.querySelector('textarea')).toBe(field);
        expect(field?.value).toBe('折叠草稿');
    });
    it('短题没有全文开关，抽屉按钮和方向键均保留草稿且不创建模态层', async () => {
        vi.stubGlobal('innerWidth', 390);
        await render(<OriginalReview id="a" onSaved={vi.fn()} />);
        expect(container.textContent).not.toContain('展开全文');
        await answer('抽屉草稿');
        const drawer = container.querySelector('.review-drawer')!;
        const handle = container.querySelector<HTMLButtonElement>('.review-drawer-handle')!;
        const field = container.querySelector('textarea');
        await act(async () => handle.click());
        expect(drawer.getAttribute('data-drawer-size')).toBe('expanded');
        await act(async () => handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
        expect(drawer.getAttribute('data-drawer-size')).toBe('collapsed');
        expect(handle.getAttribute('aria-expanded')).toBe('false');
        await click('核对答案');
        // 有答案时进入对照，不会因为抽屉收起而丢失已输入的内容。
        expect(container.textContent).toContain('抽屉草稿');
        expect(field?.value).toBe('抽屉草稿');
        expect(container.querySelector('[role="dialog"], [aria-modal]')).toBeNull();
    });
    it('抽屉上拉放大、下拉收起和空提交提示，视觉视口缩小时重新测量安全留位', async () => {
        vi.stubGlobal('innerWidth', 390);
        const viewport = Object.assign(new EventTarget(), { height: 844, offsetTop: 0 });
        vi.stubGlobal('innerHeight', 844);
        vi.stubGlobal('visualViewport', viewport);
        await render(<ReviewSession initialSubjectId="" />);
        const handle = container.querySelector<HTMLButtonElement>('.review-drawer-handle')!;
        const drawer = container.querySelector('.review-drawer')!;
        async function drag(from: number, to: number) {
            await act(async () => {
                for (const [type, y] of [['pointerdown', from], ['pointerup', to]] as const) {
                    const event = new Event(type, { bubbles: true });
                    Object.assign(event, { pointerId: 1, button: 0, clientY: y });
                    handle.dispatchEvent(event);
                }
                handle.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
            });
        }
        await drag(400, 300);
        expect(drawer.getAttribute('data-drawer-size')).toBe('expanded');
        await drag(300, 400);
        expect(drawer.getAttribute('data-drawer-size')).toBe('collapsed');
        await click('核对答案');
        expect([...drawer.querySelectorAll('[role="alert"]')].some(node => !node.closest('.review-answer-body'))).toBe(true);
        viewport.height = 480;
        await act(async () => viewport.dispatchEvent(new Event('resize')));
        const layout = active().querySelector<HTMLElement>('[data-review-layout]')!;
        expect(layout.style.getPropertyValue('--review-keyboard-inset')).toBe('364px');
        expect(layout.style.getPropertyValue('--review-viewport-height')).toBe('480px');
        await act(async () => handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })));
        expect(drawer.getAttribute('data-drawer-size')).toBe('expanded');
    });
    it('进度使用剩余队列估时，跳过后相应减少；旧快照不编造估时', async () => {
        mocks.get.mockResolvedValueOnce({ items: snapshot.map((entry, index) => ({ ...entry, estimatedSec: index ? 120 : 240 })) });
        await render(<ReviewSession initialSubjectId="" />);
        expect(active().querySelector('h2')?.title).toBe('数学 · 第 1 题 / 共 2 题 · 还剩约 6 分钟');
        await click('跳过');
        expect(active().querySelector('h2')?.title).toBe('英语 · 第 2 题 / 共 2 题 · 还剩约 2 分钟');
    });
    it('快照加载默认专注，无内容错误释放，重试加载撤回释放，空队列恢复导航', async () => {
        let releasedPath: string | null = null;
        const setReleasedFocusPath: Dispatch<SetStateAction<string | null>> = value => { releasedPath = typeof value === 'function' ? value(releasedPath) : value; };
        let reject!: (error: Error) => void;
        mocks.get.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
        await render(<FocusShellContext.Provider value={{ pathname: '/review/session', setReleasedFocusPath }}><ReviewSession initialSubjectId="" /></FocusShellContext.Provider>);
        expect(releasedPath).toBeNull();
        expect(container.querySelector('[role="status"]')).not.toBeNull();
        await act(async () => reject(new Error('加载队列失败')));
        expect(releasedPath).toBe('/review/session');
        expect(container.querySelector('[role="alert"]')).not.toBeNull();
        expect(container.querySelector('a')?.getAttribute('href')).toBe('/');
        expect(container.querySelector('a')?.textContent).toBe('回今天');
        let resolve!: (value: { items: typeof snapshot }) => void;
        mocks.get.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
        await click('重试');
        expect(releasedPath).toBeNull();
        await act(async () => resolve({ items: [] }));
        expect(releasedPath).toBe('/review/session');
        expect(container.textContent).toContain('今天没有需要复习的错题');
    });
    it('实际题目加载失败释放专注，重试成功及收工小结保持专注', async () => {
        let releasedPath: string | null = null;
        const setReleasedFocusPath: Dispatch<SetStateAction<string | null>> = value => { releasedPath = typeof value === 'function' ? value(releasedPath) : value; };
        mocks.get.mockImplementation(async (url: string) => {
            if (url.startsWith('/api/review/due')) return { items: snapshot.slice(0, 1) };
            if (url === '/api/settings') return {};
            throw new Error('加载题目失败');
        });
        await render(<FocusShellContext.Provider value={{ pathname: '/review/session', setReleasedFocusPath }}><ReviewSession initialSubjectId="" /></FocusShellContext.Provider>);
        expect(releasedPath).toBe('/review/session'); expect(container.querySelector('[role="alert"]')).not.toBeNull();
        mocks.get.mockResolvedValue(item); await click('重试');
        expect(releasedPath).toBeNull();
        await click('跳过'); expect(releasedPath).toBeNull();
        expect(container.textContent).toContain('这一组做完啦');
    });
    it('跳过加载失败的题后撤回释放，不影响下一张卡或收工小结', async () => {
        let releasedPath: string | null = null;
        const setReleasedFocusPath: Dispatch<SetStateAction<string | null>> = value => { releasedPath = typeof value === 'function' ? value(releasedPath) : value; };
        mocks.get.mockImplementation(async (url: string) => {
            if (url.startsWith('/api/review/due')) return { items: snapshot };
            if (url === '/api/error-items/a') throw new Error('加载题目失败');
            if (url === '/api/settings') return {};
            return item;
        });
        await render(<FocusShellContext.Provider value={{ pathname: '/review/session', setReleasedFocusPath }}><ReviewSession initialSubjectId="" /></FocusShellContext.Provider>);
        expect(releasedPath).toBe('/review/session');
        await click('跳过');
        expect(releasedPath).toBeNull();
        expect(active().querySelector('h2')?.textContent).toBe('第 2 / 2 题');
        await click('跳过');
        expect(releasedPath).toBeNull();
        expect(container.textContent).toContain('这一组做完啦');
    });
    it('直接进入就自动开始分钟队列，无开始前设置；跳过沿用固定队列', async () => {
        await render(<ReviewSession initialSubjectId="math" />);
        expect(mocks.get).toHaveBeenCalledWith('/api/review/due?format=ids&mode=today&subjectId=math');
        expect(container.querySelector('select')).toBeTruthy(); // 手写工具的设置仍存在，但无题量或科目选择。
        expect(container.textContent).not.toContain('本次题量');
        expect(active().querySelector('h2')?.textContent).toBe('第 1 / 2 题');
        await click('跳过');
        expect(active().querySelector('h2')?.textContent).toBe('第 2 / 2 题');
        expect(mocks.get).toHaveBeenCalledWith('/api/error-items/b');
        expect(mocks.get.mock.calls.filter(([url]) => url.startsWith('/api/review/due'))).toHaveLength(2);
        expect(mocks.post).not.toHaveBeenCalled();
        await click('跳过');
        expect(container.textContent).toContain('这一组做完啦');
        expect(container.querySelector('li a')).toBeNull();
        expect(container.textContent).toContain('跳过 2 题，仍需复习');
    });
    it('严格模式只请求一次快照并移除自动开始标记，加载时没有设置卡', async () => {
        window.history.replaceState(null, '', '/review/session?subjectId=math&autostart=1');
        let resolve!: (value: { items: typeof snapshot }) => void;
        mocks.get.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
        await render(<StrictMode><ReviewSession initialSubjectId="math" /></StrictMode>);
        expect(container.querySelector('[role="status"]')).toBeTruthy(); expect(container.querySelector('select')).toBeNull();
        expect(mocks.replace).toHaveBeenCalledWith('/review/session?subjectId=math', { scroll: false });
        expect(mocks.get).toHaveBeenCalledTimes(2);
        await act(async () => resolve({ items: snapshot }));
        expect(active().querySelector('h2')?.textContent).toBe('第 1 / 2 题');
    });
    it('空提交保持可点并提示；思路默认收起且不显示输入方式说明', async () => {
        await render(<ReviewSession initialSubjectId="" />);
        expect(button('核对答案').disabled).toBe(false);
        expect(active().querySelector('details')?.open).toBe(false);
        expect(active().textContent).not.toContain('文字与笔迹');
        await click('核对答案');
        expect(active().querySelector('[role="alert"]')?.textContent).toContain('请先填写答案、手写作答或添加照片');
        expect(mocks.post).not.toHaveBeenCalled();
    });
    it('提交后隐藏跳过，展示竖排对照与折叠解析，确认一次自动继续并小结', async () => {
        await render(<ReviewSession initialSubjectId="math" />); await grade();
        expect(active().textContent).toContain('做对了');
        for (const text of ['你写的', '上次错答', '过去的错答', '本次作答', '标准答案', '参考答案']) expect(active().textContent).toContain(text);
        expect([...active().querySelectorAll('button')].some(node => node.textContent === '跳过')).toBe(false);
        const analysis = [...active().querySelectorAll('details')].find(node => node.textContent?.includes('解析正文'))!;
        expect(analysis.open).toBe(false);
        expect(active().querySelector('a')?.textContent).toBe('再练一道');
        expect(mocks.post).toHaveBeenCalledTimes(1);
        await save();
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({ source: 'review', result: 'correct', includeReviewPlan: true }));
        expect(mocks.post.mock.calls.at(-1)?.[1]).not.toHaveProperty('questionText');
        expect(active().querySelector('h2')?.textContent).toBe('第 2 / 2 题');
        expect(active().textContent).not.toContain('保存结果'); expect(active().textContent).not.toContain('下一题');
        await click('跳过');
        expect([...container.querySelectorAll('section:not([data-review-layout]) > dl dd')].map(element => element.textContent)).toEqual(['1', '0', '–']);
        expect(container.textContent).toContain('跳过 1 题，仍需复习');
        expect(mocks.get.mock.calls.filter(([url]) => url.startsWith('/api/review/due'))).toHaveLength(2);
    });
    it('判对后提供两个把握入口，有把握保存 sure 并立即前进', async () => {
        await render(<ReviewSession initialSubjectId="" />); await grade();
        expect(button('还不太熟')).toBeTruthy(); expect(button('会了，下一题')).toBeTruthy();
        expect([...active().querySelectorAll('button')].some(node => node.textContent === '没做对')).toBe(false);
        expect(button('会了，下一题').className).toContain('bg-primary');
        expect(button('还不太熟').className).not.toContain('bg-primary text-primary-foreground');
        mocks.post.mockResolvedValueOnce(record); await click('会了，下一题');
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({ confidence: 'sure', result: 'correct', source: 'review' }));
        expect(active().querySelector('h2')?.textContent).toBe('第 2 / 2 题');
    });
    it('AI 判错时突出错误确认，人工可改选不太确定', async () => {
        await render(<ReviewSession initialSubjectId="" />);
        mocks.post.mockResolvedValueOnce({ correct: false, reason: '缺少条件' }); await answer('答案'); await click('核对答案');
        expect(button('明天再见').className).toContain('bg-primary');
        await click('我觉得我是对的');
        expect(mocks.post).toHaveBeenCalledTimes(1);
        expect(active().textContent).toContain('标准答案');
        mocks.post.mockResolvedValueOnce(record); await click('还不太熟');
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({ confidence: 'unsure', result: 'correct' }));
    });
    it('保存失败停留本题、保留答案，恢复按钮后可重试，连点不会重复保存', async () => {
        let releasedPath: string | null = null;
        const setReleasedFocusPath: Dispatch<SetStateAction<string | null>> = value => { releasedPath = typeof value === 'function' ? value(releasedPath) : value; };
        await render(<FocusShellContext.Provider value={{ pathname: '/review/session', setReleasedFocusPath }}><ReviewSession initialSubjectId="" /></FocusShellContext.Provider>);
        await grade();
        mocks.post.mockRejectedValueOnce(new Error('网络中断'));
        await click('还不太熟');
        expect(active().querySelector('h2')?.textContent).toBe('第 1 / 2 题'); expect(active().textContent).toContain('本次作答');
        expect(active().querySelector('[role="alert"]')).toBeTruthy(); expect(button('还不太熟').disabled).toBe(false);
        expect(releasedPath).toBeNull();
        mocks.post.mockResolvedValueOnce(record);
        await act(async () => { const control = button('还不太熟'); control.click(); control.click(); });
        expect(mocks.post.mock.calls.filter(([url]) => url === '/api/practice/record')).toHaveLength(2);
        expect(active().querySelector('h2')?.textContent).toBe('第 2 / 2 题');
    });
    it('保存提示在标题栏之后、题干卡之前留位，顶部居中且撤销可触控', async () => {
        await render(<ReviewSession initialSubjectId="" />); await grade(); await save();
        const notice = active().querySelector('.review-undo-notice')!;
        expect(notice.classList.contains('review-undo-notice-top')).toBe(true);
        expect(notice.classList.contains('fixed')).toBe(false);
        expect(notice.previousElementSibling?.tagName).toBe('HEADER');
        expect(notice.nextElementSibling?.textContent).toContain('原题题干');
        expect(button('撤销复习结果').classList.contains('min-h-11')).toBe(true);
        expect(container.querySelectorAll('.review-undo-notice')).toHaveLength(1);
        const css = readFileSync('src/app/globals.css', 'utf8');
        expect(css).toMatch(/\.review-undo-notice-top\s*\{[^}]*max-width: min\(30rem,[^}]*safe-area-inset-left[^}]*margin-inline: auto;[^}]*animation: none;/);
        expect(css).not.toMatch(/\.review-undo-notice[^{}]*\{[^}]*bottom:/);
    });
    it('撤销删除刚写入记录并回到上一题判题界面，重新确认可以再次保存', async () => {
        await render(<ReviewSession initialSubjectId="" />); await grade(); await save();
        expect(container.querySelector('[data-reward-feedback]')?.textContent).toBe('+1 能量豆');
        await click('撤销复习结果');
        expect(container.querySelector('[data-reward-feedback]')).toBeNull();
        expect(mocks.delete).toHaveBeenCalledWith('/api/review/undo?recordId=r1');
        expect(active().querySelector('h2')?.textContent).toBe('第 1 / 2 题'); expect(active().textContent).toContain('本次作答');
        expect(active().textContent).toContain('做对了'); expect(button('还不太熟').disabled).toBe(false);
        expect(mocks.post.mock.calls.filter(([url]) => url === '/api/practice/grade')).toHaveLength(1);
        await save(); expect(active().querySelector('h2')?.textContent).toBe('第 2 / 2 题');
    });
    it('跳过后仍保留五秒撤销入口，撤销回退保存及后续跳过进度', async () => {
        await render(<ReviewSession initialSubjectId="" />); await grade(); await save(); await click('跳过');
        expect(container.textContent).toContain('这一组做完啦'); await click('撤销复习结果');
        expect(active().querySelector('h2')?.textContent).toBe('第 1 / 2 题');
        expect(container.textContent).not.toContain('这一组做完啦');
        expect(mocks.delete).toHaveBeenCalledWith('/api/review/undo?recordId=r1');
    });
    it('下一题有草稿时撤销先确认，取消保留草稿且不调用删除接口', async () => {
        await render(<ReviewSession initialSubjectId="" />); await grade(); await save(); await answer('下一题草稿');
        mocks.confirm.mockResolvedValueOnce(false); await click('撤销复习结果');
        expect(mocks.delete).not.toHaveBeenCalled();
        expect(active().querySelector<HTMLTextAreaElement>('textarea[id^="review-answer-"]')?.value).toBe('下一题草稿');
        await click('撤销复习结果'); expect(active().querySelector('h2')?.textContent).toBe('第 1 / 2 题');
    });
    it('首次只展示题干，未作答前不加载解答或生成任何变式', async () => {
        await render(<OriginalReview id="a" onSaved={vi.fn()} />);
        expect(container.textContent).toContain('原题题干');
        for (const text of ['标准答案', '解析正文', '过去的错答', '再练一道']) expect(container.textContent).not.toContain(text);
        expect(mocks.post).not.toHaveBeenCalled();
        expect(mocks.get.mock.calls.some(([url]) => url.startsWith('/api/practice/generate'))).toBe(false);
    });
    it('最后一题保存后在小结上仍可撤销', async () => {
        mocks.get.mockImplementationOnce(async () => ({ items: snapshot.slice(0, 1) }));
        await render(<ReviewSession initialSubjectId="" />); await grade(); await save();
        expect(container.textContent).toContain('这一组做完啦');
        await click('撤销复习结果'); expect(active().querySelector('h2')?.textContent).toBe('第 1 / 1 题');
        expect(container.textContent).not.toContain('这一组做完啦');
    });
    it('撤销失败不倒退进度，可再次重试', async () => {
        await render(<ReviewSession initialSubjectId="" />); await grade(); await save();
        mocks.delete.mockRejectedValueOnce(new Error('离线'));
        await click('撤销复习结果'); expect(active().querySelector('h2')?.textContent).toBe('第 2 / 2 题');
        expect(container.textContent).toContain('撤销失败'); expect(button('撤销复习结果').disabled).toBe(false);
        await click('撤销复习结果'); expect(active().querySelector('h2')?.textContent).toBe('第 1 / 2 题');
    });
    it('不会做：不要求作答也不调用 AI，直接展开解析，选错因后按做错保存', async () => {
        const onSaved = vi.fn();
        await render(<OriginalReview id="a" onSaved={onSaved} />); await click('不会做');
        expect(mocks.post).not.toHaveBeenCalled();
        expect(container.querySelector('.review-feedback-body h2')?.textContent).toBe('没关系，先看懂它');
        expect(container.querySelector('dl [data-kind="mine"]')?.textContent).toContain('不会做');
        expect(container.querySelector('dl [data-kind="standard"]')?.textContent).toContain('标准答案');
        expect([...container.querySelectorAll('details')].find(node => node.textContent?.includes('解析正文'))?.open).toBe(true);
        expect(container.querySelector('[data-stamp]')).toBeNull();
        expect(container.textContent).not.toContain('我觉得我是对的');
        await click('方法不会');
        mocks.post.mockResolvedValueOnce({ ...record, result: 'wrong' }); await click('明天再见');
        expect(mocks.post).toHaveBeenCalledTimes(1);
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({ result: 'wrong', mistakeCause: 'method', userAnswer: null, gradeReason: '不会做' }));
        expect(onSaved).toHaveBeenCalledTimes(1);
    });
    it('不会做可以撤回，已写的内容还在，之后仍能正常核对', async () => {
        await render(<OriginalReview id="a" onSaved={vi.fn()} />); await answer('写了一半'); await click('不会做');
        expect(container.querySelector('dl [data-kind="mine"]')?.textContent).toContain('写了一半');
        await click('撤回，继续写');
        expect(container.querySelector<HTMLTextAreaElement>('textarea[id^="review-answer-"]')?.value).toBe('写了一半');
        mocks.post.mockResolvedValueOnce({ correct: false, reason: '不对' }); await click('核对答案');
        expect(container.querySelector('.review-feedback-body h2')?.textContent).toBe('差一点');
        expect(button('我觉得我是对的')).toBeTruthy();
    });
    it('没做对时错因面板排在答案和解析之后，不固定在底部；做对的确认栏仍固定', async () => {
        await render(<OriginalReview id="a" onSaved={vi.fn()} />); await grade();
        const bar = () => container.querySelector('.review-action-bar')!;
        expect(bar().hasAttribute('data-inline')).toBe(false);
        await act(async () => root.render(<LanguageProvider><OriginalReview key="next" id="a" onSaved={vi.fn()} /></LanguageProvider>));
        mocks.post.mockResolvedValueOnce({ correct: false, reason: '不对' }); await answer('错'); await click('核对答案');
        expect(bar().hasAttribute('data-inline')).toBe(true);
        expect(container.querySelector('dl')!.compareDocumentPosition(bar()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
    it('撤销提示约 5 秒消失', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        await render(<ReviewSession initialSubjectId="" />); await grade(); await save();
        await act(async () => vi.advanceTimersByTime(4999)); expect(button('撤销复习结果')).toBeTruthy();
        await act(async () => vi.advanceTimersByTime(1)); expect(container.textContent).not.toContain('已记录为');
    });
    it('关闭有草稿时确认放弃，取消仍留在本题；确认后返回并保留进度提示', async () => {
        await render(<ReviewSession initialSubjectId="" />); await answer('草稿');
        mocks.confirm.mockResolvedValueOnce(false);
        await click('返回'); expect(mocks.push).not.toHaveBeenCalled();
        expect(active().querySelector<HTMLTextAreaElement>('textarea[id^="review-answer-"]')?.value).toBe('草稿');
        await click('返回'); expect(mocks.confirm).toHaveBeenCalledWith(expect.stringContaining('放弃本题作答'), { destructive: true });
        expect(mocks.push).toHaveBeenCalledWith('/'); expect(sessionStorage.getItem('review-completed')).toBe('0');
    });
    it('加载失败可以重试，空快照只显示空状态而非小结', async () => {
        mocks.get.mockRejectedValueOnce(new Error('网络中断'));
        await render(<ReviewSession initialSubjectId="" />);
        expect(container.querySelector('[role="alert"]')).toBeTruthy(); expect(container.textContent).not.toContain('这一组做完啦');
        mocks.get.mockResolvedValueOnce({ items: [] }); await click('重试');
        expect(container.textContent).toContain('今天没有需要复习的错题'); expect(container.textContent).not.toContain('这一组做完啦');
        expect(container.querySelector('a')?.getAttribute('href')).toBe('/');
        expect(container.querySelector('a')?.textContent).toBe('回今天');
    });
    it('提交后立即显示对照与确认，AI 在后台判题；返回后再突出建议按钮', async () => {
        let resolveGrade: (value: { correct: boolean; reason: string }) => void = () => {};
        mocks.post.mockReturnValueOnce(new Promise(resolve => { resolveGrade = resolve; }));
        await render(<OriginalReview id="a" onSaved={vi.fn()} />); await answer('不必等待'); await click('核对答案');
        expect(container.textContent).toContain('正在看你的答案…'); expect(container.textContent).toContain('标准答案');
        expect(container.textContent).toContain('不必等待'); expect(button('会了').disabled).toBe(false);
        expect(button('会了').classList.contains('bg-primary')).toBe(false);
        await act(async () => resolveGrade({ correct: true, reason: '答案正确' }));
        expect(container.textContent).toContain('做对了'); expect(container.textContent).not.toContain('正在看你的答案…');
        expect(button('会了，下一题').classList.contains('bg-primary')).toBe(true);
    });
    it('AI 判题未返回时可先弄懂再确认，不带判题依据', async () => {
        const onSaved = vi.fn();
        mocks.post.mockReturnValueOnce(new Promise(() => {}));
        await render(<OriginalReview id="a" onSaved={onSaved} />); await answer('先确认'); await click('核对答案');
        mocks.post.mockResolvedValueOnce(record); await click('没做对');
        expect(mocks.post.mock.calls.filter(([url]) => url === '/api/practice/record')).toHaveLength(0);
        await click('方法不会'); await click('明天再见');
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({ result: 'wrong', userAnswer: '先确认', gradeReason: null }));
        expect(onSaved).toHaveBeenCalledWith(record);
    });
    it('自行保存后晚到的判错不改写记录，保存锁继续阻止二次提交', async () => {
        let resolveGrade: (value: { correct: boolean; reason: string }) => void = () => {};
        mocks.post.mockReturnValueOnce(new Promise(resolve => { resolveGrade = resolve; }));
        const onSaved = vi.fn();
        await render(<OriginalReview id="a" onSaved={onSaved} />);
        await answer('先自行确认'); await click('核对答案');
        mocks.post.mockResolvedValueOnce(record); await click('会了');
        await act(async () => resolveGrade({ correct: false, reason: '晚到的判题' }));
        expect(container.querySelector('h2')?.textContent).toBe('试卷原图');
        expect(container.querySelector('[data-stamp=almost]')).toBeTruthy();
        expect(container.querySelector('.lucide-x')).toBeNull();
        expect(button('明天再见').disabled).toBe(true);
        expect(button('我觉得我是对的').disabled).toBe(true);
        await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: '1' })));
        expect(mocks.post.mock.calls.filter(([url]) => url === '/api/practice/record')).toHaveLength(1);
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({ result: 'correct', confidence: 'sure', gradeReason: null }));
        expect(onSaved).toHaveBeenCalledTimes(1);
    });
    it('纯文字作答与标准答案一致时本地判对，不调用 AI 判题', async () => {
        await render(<OriginalReview id="a" onSaved={vi.fn()} />); await answer(' 标准答案。'); await click('核对答案');
        expect(container.textContent).toContain('做对了'); expect(container.textContent).not.toContain('正在看你的答案…');
        expect(button('会了，下一题').classList.contains('bg-primary')).toBe(true);
        expect(mocks.post).not.toHaveBeenCalled();
        mocks.post.mockResolvedValueOnce(record); await click('会了，下一题');
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({ result: 'correct', confidence: 'sure', gradeReason: null }));
    });
    it('需要论证的题目即使结论一致也交给 AI', async () => {
        mocks.get.mockImplementation(async (url: string) => url === '/api/settings' ? {} : { ...item, questionText: '证明两底角相等' });
        mocks.post.mockResolvedValueOnce({ correct: true, reason: '论证完整' });
        await render(<OriginalReview id="a" onSaved={vi.fn()} />); await answer('标准答案'); await click('核对答案');
        expect(mocks.post).toHaveBeenCalledWith('/api/practice/grade', expect.objectContaining({ mode: 'original', userAnswer: '标准答案' }), expect.any(Object));
        expect(container.textContent).toContain('做对了');
    });
    it('AI 判题失败保留答案并允许手动确认，不自动写记录', async () => {
        mocks.post.mockRejectedValueOnce(new Error('超时'));
        await render(<OriginalReview id="a" onSaved={vi.fn()} />); await answer('保留答案'); await click('核对答案');
        expect(container.textContent).toContain('请自己对一对答案'); expect(container.textContent).toContain('保留答案');
        expect(container.textContent).toContain('标准答案'); expect(button('还不太熟').disabled).toBe(false);
        expect(button('没做对').disabled).toBe(false);
        expect(container.textContent).not.toContain('其实做错了');
        for (const label of ['没做对', '还不太熟', '会了']) {
            expect(button(label).classList.contains('bg-primary')).toBe(false);
            expect(button(label).classList.contains('hover:bg-accent')).toBe(false);
        }
        expect(mocks.post).toHaveBeenCalledTimes(1);
    });
    it.each([
        { mode: 'today' as const, remaining: 18, show: true },
        { mode: 'today' as const, remaining: 0, show: false },
        { mode: 'today' as const, remaining: undefined, show: false },
        { mode: 'extra' as const, remaining: 18, show: false },
        { mode: 'brave' as const, remaining: 18, show: false },
    ])('小结只在今日仍有服务端确认的剩余题时提供下一组：$mode / $remaining', async ({ mode, remaining, show }) => {
        const next = vi.fn();
        await render(<ReviewSummary items={snapshot} outcomes={[]} mode={mode} remainingToday={remaining} onToday={next} onExtra={vi.fn()} />);
        const primary = [...container.querySelectorAll('button')].find(node => node.textContent?.startsWith('再来一组'));
        expect(!!primary).toBe(show);
        expect(container.querySelector('a[href="/"]')?.classList.contains('bg-primary')).toBe(!show);
        expect(container.textContent?.includes('还想做？再来 5 题')).toBe(!show && mode !== 'brave');
        if (primary) {
            expect(primary.textContent).toBe('再来一组 · 还剩 18 题');
            await act(async () => primary.click());
            expect(next).toHaveBeenCalledTimes(1);
        }
    });
    it('小结三格不借用跳过数，做对与判错分组，收工回今天', async () => {
        const outcomes: ReviewOutcome[] = [
            { id: 'a', result: 'correct', nextReviewAt: null, masteryBefore: 'reviewing', masteryAfter: 'mastered' },
            { id: 'b', result: 'wrong', nextReviewAt: null, masteryBefore: 'reviewing', masteryAfter: 'reviewing' },
            { id: 'c', result: 'skipped', nextReviewAt: null },
            { id: 'd', result: 'skipped', nextReviewAt: null },
        ];
        await render(<ReviewSummary items={outcomes} outcomes={outcomes} />);
        expect([...container.querySelectorAll('dl dd')].map(element => element.textContent)).toEqual(['1', '1', '1']);
        expect([...container.querySelectorAll('dl dt')].map(element => element.textContent)).toEqual(['这次做对', '明天再见', '彻底掌握']);
        expect([...container.querySelectorAll('ol a')].map(element => element.getAttribute('href'))).toEqual(['/error-items/a', '/error-items/b']);
        expect(container.textContent).toContain('跳过 2 题，仍需复习');
        expect(container.querySelector('[data-stamp="done"]')).toBeNull();
        const finish = container.querySelector<HTMLAnchorElement>('a[href="/"]')!;
        expect(finish.textContent).toBe('收工');
        await act(async () => finish.dispatchEvent(new MouseEvent('click', { bubbles: true })));
        expect(sessionStorage.getItem('review-completed')).toBe('2');
    });
    it.each([
        { mode: 'today' as const, date: '2026-11-10', result: 'correct' as const, cleared: true },
        { mode: 'today' as const, date: undefined, result: 'correct' as const, cleared: false },
        { mode: 'extra' as const, date: '2026-11-10', result: 'correct' as const, cleared: false },
        { mode: 'brave' as const, date: '2026-11-10', result: 'correct' as const, cleared: false },
        { mode: 'today' as const, date: '2026-11-10', result: 'skipped' as const, cleared: false },
    ])('小结标题与完成章按当天证据分支：$mode / $date / $result', async ({ mode, date, result, cleared }) => {
        const outcomes: ReviewOutcome[] = [{ id: 'a', nextReviewAt: null, result }];
        await render(<ReviewSummary items={outcomes} outcomes={outcomes} mode={mode} completionDate={date} />);
        expect(container.querySelector('h1')?.textContent).toBe(mode === 'brave' ? '勇者！这道难题拿下了' : cleared ? '今天的错题清空啦' : '这一组做完啦');
        expect(!!container.querySelector('[data-stamp="done"]')).toBe(cleared);
        if (cleared) expect(container.querySelector('[data-stamp="done"]')?.getAttribute('aria-label')).toBe('2026-11-10 · 搞定');
        expect(container.textContent).not.toContain('连续');
        expect(container.textContent).not.toContain('新贴纸');
        if (result === 'correct') {
            expect([...container.querySelectorAll('dd')].map(element => element.textContent)).toEqual(['1', '0', '–']);
            expect(container.textContent).toContain('待确认');
        }
    });
    it('提交时冻结前台用时，随确认保存；判题等待和撤销后重存不重复计时', async () => {
        let milliseconds = 0;
        vi.spyOn(performance, 'now').mockImplementation(() => milliseconds);
        await render(<OriginalReview id="a" onSaved={vi.fn()} />);
        milliseconds = 125000;
        await grade();
        milliseconds = 900000;
        await save();
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({ source: 'review', durationSec: 125 }));
        vi.mocked(performance.now).mockRestore();
    });
    it('小结用时求和，额外一组重新获取队列并加载全新的作答页', async () => {
        const next = vi.fn();
        const outcomes: ReviewOutcome[] = [{ id: 'a', result: 'correct', nextReviewAt: null, durationSec: 61 }, { id: 'b', result: 'wrong', nextReviewAt: null, durationSec: 64 }];
        await render(<ReviewSummary items={outcomes} outcomes={outcomes} onExtra={next} />);
        expect(container.textContent).toContain('2 题 · 用了 3 分钟');
        await click('还想做？再来 5 题'); expect(next).toHaveBeenCalledTimes(1);
        await render(<ReviewSession initialSubjectId="math" />);
        await click('跳过'); await click('跳过');
        mocks.get.mockResolvedValueOnce({ items: [snapshot[0]] });
        await click('还想做？再来 5 题');
        expect(mocks.get).toHaveBeenCalledWith('/api/review/due?format=ids&mode=extra&subjectId=math');
        expect(active().querySelector('h2')?.textContent).toBe('第 1 / 1 题');
        expect(button('核对答案').disabled).toBe(false);
    });

    it('勇者会话透传模式并加载单题快照，不按今日任务盖完成章', async () => {
        mocks.get.mockResolvedValueOnce({ items: [snapshot[0]], dayKey: 'user:2026-11-10' });
        await render(<ReviewSession initialSubjectId="" initialMode="brave" />);
        expect(mocks.get).toHaveBeenCalledWith('/api/review/due?format=ids&mode=brave');
        expect(active().querySelector('h2')?.title).toContain('勇者题 · 第 1 题 / 共 1 题');
        await click('跳过');
        expect(container.querySelector('h1')?.textContent).toBe('这一组做完啦');
        expect(container.querySelector('[data-stamp="done"]')).toBeNull();
        expect(container.textContent).not.toContain('还想做？再来 5 题');
    });

    it.each(['correct', 'wrong'] as const)('勇者收工 %s 显示专用文案，不提供再来五题', async result => {
        const outcomes: ReviewOutcome[] = [{ id: 'a', result, nextReviewAt: null }];
        await render(<ReviewSummary items={snapshot.slice(0, 1)} outcomes={outcomes} mode="brave" rewardsEnabled onExtra={vi.fn()} />);
        expect(container.querySelector('h1')?.textContent).toBe(result === 'correct' ? '勇者！这道难题拿下了' : '勇者也会摔跤，明天再见');
        expect(container.textContent).not.toContain('还想做？再来 5 题');
        expect(container.querySelector('a[href="/"]')).toBeTruthy();
    });

    it('勇者题已删除或跨日无题时保留空态并回到今天', async () => {
        mocks.get.mockResolvedValueOnce({ items: [] });
        await render(<ReviewSession initialSubjectId="" initialMode="brave" />);
        expect(container.textContent).toContain('回到今天');
        expect(container.querySelector('a')?.getAttribute('href')).toBe('/');
    });

    it('同一张专注卡片切换作答与对照，题目三行摘要可展开，AI 摘要可见且详情折叠', async () => {
        await render(<ReviewSession initialSubjectId="" />);
        const card = active().querySelector('section > div')!;
        expect(card.querySelector('.review-prompt')).toBeTruthy();
        expect(card.querySelector('.review-response')).toBeTruthy();
        expect(card.querySelector('img[src="/test.png"]')).toBeNull();
        expect(mocks.get.mock.calls.some(([url]) => url.endsWith('/source'))).toBe(false);
        await grade();
        expect(mocks.get.mock.calls.filter(([url]) => url.endsWith('/source'))).toHaveLength(1);
        expect(active().querySelector('section > div')).toBe(card);
        expect(card.querySelector('dl')?.classList.contains('border')).toBe(false);
        expect([...card.querySelectorAll('dt')].map(node => node.textContent)).toEqual(['你写的', '上次错答', '参考答案']);
        const summary = card.querySelector<HTMLButtonElement>('.review-prompt button[aria-expanded]')!;
        expect(summary.getAttribute('aria-expanded')).toBe('false');
        expect(card.querySelector('.review-prompt .line-clamp-3')).toBeTruthy();
        await act(async () => summary.click());
        expect(summary.getAttribute('aria-expanded')).toBe('true');
        expect(card.querySelectorAll('.review-prompt p').length).toBeGreaterThan(0);
        const reason = [...card.querySelectorAll('details')].find(node => node.querySelector('summary')?.textContent === '判题依据')!;
        expect(reason.open).toBe(false); expect(reason.querySelector('summary')?.textContent).not.toContain('答案正确');
        expect(card.querySelector('[data-paper=note]')?.textContent).toContain('答案正确');
        expect(card.querySelector('[data-stamp=correct]')).toBeTruthy();
        for (const title of ['详细解析', '再练一道']) {
            const detail = [...card.querySelectorAll('details')].find(node => node.querySelector('summary')?.textContent === title)!;
            expect(detail).toBeTruthy(); expect(detail.open).toBe(false);
        }
    });
    it.each([
        { questionText: '如图，求面积', visible: true, auto: true },
        { questionText: '请结合表中数据作答', visible: true, auto: true },
        { questionText: 'Use the TABLE below', visible: true, auto: true },
        { questionText: 'As shown in the figure', visible: true, auto: true },
        { questionText: '请结合表中数据\n\n| A | B |\n|---|---|\n| 1 | 2 |', visible: true },
        { questionText: '求面积', requiresImage: true, visible: true },
        { questionText: '如图', hasFigure: true, visible: true, auto: true },
        { questionText: '观察下图', figureSvg: '<svg />', visible: false },
        { questionText: '观察下图', requiresImage: true, figureSvg: '<svg />', visible: false },
        { questionText: '观察下图', requiresImage: true, figurePreviewUrl: '/figure.png', visible: false },
        { questionText: '如图', originalImageUrl: '', visible: false },
        { questionText: '求面积', requiresImage: true, originalImageUrl: '', visible: false },
        { questionText: '不依赖图形的题', visible: false },
        { questionText: '', ocrText: '见图', visible: true, auto: true },
    ])('作答前缺图表自动展开原图，其他题保留入口行为：%j', async ({ visible, auto = false, ...question }) => {
        mocks.get.mockImplementation(async (url: string) => url === '/api/settings' ? {} : { ...item, ...question });
        await render(<OriginalReview id="a" onSaved={vi.fn()} />);
        expect(!!container.querySelector('img[src="/test.png"]')).toBe(auto);
        expect(container.textContent?.includes('题目里的表格/图在原图上')).toBe(auto);
        const peek = [...container.querySelectorAll('button')].find(node => node.textContent === '看原图');
        expect(!!peek).toBe(visible && !auto);
        expect(container.textContent?.includes('原图上可能有答案')).toBe(visible && !auto);
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(mocks.get.mock.calls.some(([url]) => url.endsWith('/source'))).toBe(visible);
        if (peek) {
            expect(peek.getAttribute('aria-expanded')).toBe('false');
            expect(peek.classList.contains('min-h-11')).toBe(true);
            expect(document.getElementById(peek.getAttribute('aria-describedby')!)?.textContent).toBe('原图上可能有答案');
        }
        if ('figurePreviewUrl' in question) expect(container.querySelector('img[src="/figure.png"]')).toBeTruthy();
    });
    it.each(['zh', 'en'])('%s 自动展开提示使用对应语言，再挑战也可阅读图表', async language => {
        localStorage.setItem('app-language', language);
        if (language === 'en') await loadEnTranslations();
        mocks.get.mockImplementation(async (url: string) => url === '/api/settings' ? {} : { ...item, questionText: 'See the chart' });
        await render(<OriginalReview id="a" retry onSaved={vi.fn()} />);
        expect(container.textContent).toContain(language === 'en' ? 'The question’s table or figure is in the original image' : '题目里的表格/图在原图上');
        expect(container.querySelector('img[src="/test.png"]')).toBeTruthy();
        expect(container.textContent).not.toContain('原图上可能有答案');
    });
    it('变式题不自动借用原题的图表', async () => {
        mocks.get.mockImplementation(async (url: string) => url === '/api/settings' ? {} : { ...item, questionText: '请结合表中数据' });
        await render(<OriginalReview id="a" variant={{ ...variant, questionText: 'See the chart' }} onSaved={vi.fn()} />);
        expect(container.querySelector('img[src="/test.png"]')).toBeNull();
        expect(container.textContent).not.toContain('题目里的表格/图在原图上');
        expect(mocks.get.mock.calls.some(([url]) => url.endsWith('/source'))).toBe(false);
    });
    it('作答时点击即可打开同一出处查看器，关闭保留答案，提交后仍显示原图卡', async () => {
        const source = { page: { id: 'page', imageUrl: '/paper.png', width: 1000, height: 1400,
            fileName: '数学试卷', pageNumber: 2, origin: 'image', createdAt: '2026-11-10T00:00:00Z' },
            regions: [{ x: 0.1, y: 0.2, width: 0.5, height: 0.3, order: 0 }] };
        mocks.get.mockImplementation(async (url: string) => url === '/api/settings' ? {} : url.endsWith('/source') ? source : { ...item, questionText: '如图，求面积' });
        await render(<OriginalReview id="a" onSaved={vi.fn()} />);
        await answer('先写的答案');
        await click('查看图片 · 原始问题');
        const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
        expect(dialog).toBeTruthy();
        expect(dialog.querySelector('img')?.getAttribute('src')).toBe('/paper.png');
        expect(dialog.textContent).toContain('数学试卷');
        expect(dialog.querySelector('rect.stroke-blue-600')?.getAttribute('x')).toBe('0.1');
        expect(mocks.post).not.toHaveBeenCalled();
        await act(async () => dialog.querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!.click());
        expect(document.querySelector('[role="dialog"]')).toBeNull();
        expect(active().querySelector<HTMLTextAreaElement>('textarea[id^="review-answer-"]')?.value).toBe('先写的答案');
        expect(button('查看图片 · 原始问题').getAttribute('aria-expanded')).toBe('false');
        await grade();
        expect(container.textContent).toContain('试卷原图');
        expect(container.textContent).not.toContain('原图上可能有答案');
        expect(container.querySelector('img[src="/paper.png"]')).toBeTruthy();
    });
    it.each(['/test.png', ''])('待核对题仅在提交后显示提示和定位链接，仍可正常确认：%s', async originalImageUrl => {
        mocks.get.mockImplementation(async (url: string) => url === '/api/settings' ? {} : { ...item, originalImageUrl, needsCheck: true });
        await render(<OriginalReview id="a" onSaved={vi.fn()} />);
        expect(container.textContent).not.toContain('需要看一眼');
        expect(container.textContent).not.toContain('去看看');
        expect(container.querySelector('a[href^="/checks"]')).toBeNull();
        expect(container.querySelector('img')).toBeNull();
        expect(mocks.get.mock.calls.some(([url]) => url.endsWith('/source'))).toBe(false);
        await grade();
        // 各视口共用同一张原图卡与核对入口。
        const sources = [...container.querySelectorAll<HTMLDetailsElement>('details')].filter(detail =>
            detail.querySelector('summary')?.textContent === '需要看一眼 · 看原图');
        expect(sources).toHaveLength(1);
        for (const detail of sources) {
            expect(detail.open).toBe(false);
            expect(detail.querySelector('summary [aria-hidden="true"]')?.className).toContain('bg-yellow-500');
            await act(async () => detail.querySelector('summary')!.click());
            expect(detail.open).toBe(true);
            expect(detail.querySelector('a')?.textContent).toBe('去看看');
            expect(detail.querySelector('a')?.getAttribute('href')).toBe('/checks?id=a');
            expect(container.querySelector('.review-prompt img[src="/test.png"]') !== null).toBe(!!originalImageUrl);
        }
        await save();
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({ source: 'review', result: 'correct' }));
    });
    it.each([false, undefined])('无待核对问题时原图行保持原样：%s', async needsCheck => {
        mocks.get.mockImplementation(async (url: string) => url === '/api/settings' ? {} : { ...item, needsCheck });
        await render(<OriginalReview id="a" onSaved={vi.fn()} />); await grade();
        const sources = [...container.querySelectorAll('.review-prompt [data-paper="paper"]')].filter(card => card.querySelector('h2')?.textContent === '试卷原图');
        expect(sources).toHaveLength(1);
        expect(sources[0].querySelector('.student-paper-tape')).toBeTruthy();
        expect(sources[0].textContent).toContain('试卷原图');
        expect(sources[0].querySelector('img[src="/test.png"]')).toBeTruthy();
        expect(container.textContent).not.toContain('需要看一眼');
        expect(container.querySelector('a[href^="/checks"]')).toBeNull();
    });
    it('提交快捷键遵守空答案校验；按 1/2/3 只保存当前可见题，输入框聚焦时不触发', async () => {
        await render(<ReviewSession initialSubjectId="" />);
        await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true })));
        expect(active().querySelector('[role="alert"]')?.textContent).toContain('请先填写答案');
        await answer('快捷作答'); mocks.post.mockResolvedValueOnce({ correct: true, reason: '完整' });
        await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true })));
        expect(active().textContent).toContain('做对了');
        const notes = document.createElement('textarea'); container.appendChild(notes); notes.focus();
        await act(async () => notes.dispatchEvent(new KeyboardEvent('keydown', { key: '1', bubbles: true })));
        expect(mocks.post.mock.calls.filter(([url]) => url === '/api/practice/record')).toHaveLength(0);
        notes.remove();
        mocks.post.mockResolvedValueOnce(record);
        await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: '1' })));
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({ result: 'correct', confidence: 'unsure' }));
        expect(active().querySelector('h2')?.textContent).toBe('第 2 / 2 题');
        const saved = mocks.post.mock.calls.length;
        await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key: '3' })));
        expect(mocks.post).toHaveBeenCalledTimes(saved);
    });
    it.each([['1', 'correct', 'unsure'], ['2', 'correct', 'sure']] as const)('快捷键 %s 保存对应结果且忽略组合键与重复按键', async (key, result, confidence) => {
        await render(<OriginalReview id="a" onSaved={vi.fn()} />); await grade();
        for (const extra of [{ ctrlKey: true }, { repeat: true }, { isComposing: true }]) {
            await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key, ...extra })));
        }
        expect(mocks.post).toHaveBeenCalledTimes(1);
        mocks.post.mockResolvedValueOnce({ ...record, result });
        await act(async () => window.dispatchEvent(new KeyboardEvent('keydown', { key })));
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({ result }));
        expect(mocks.post.mock.calls.at(-1)?.[1].confidence).toBe(confidence);
    });

});

describe('今日复习作答方式', () => {
    const selectedTab = () => active().querySelector('[role="tab"][aria-selected="true"]')?.textContent;
    const tab = (name: 'ink' | 'typing' | 'photo') => active().querySelector<HTMLButtonElement>(`[role="tab"][id$="-${name}-tab"]`)!;
    function withSubject(extra: Record<string, unknown> = {}) {
        mocks.get.mockImplementation(async (url: string) => url === '/api/settings' ? {} : { ...item, subjectId: 'english', ...extra });
    }
    beforeEach(() => localStorage.removeItem('review-answer-mode:english'));

    it('非选择题默认手写，切换方式常驻且保留另一方式的内容', async () => {
        withSubject();
        await render(<OriginalReview id="a" onSaved={() => {}} />);
        expect(selectedTab()).toBe('手写');
        expect(container.querySelector('[aria-label="更多作答方式"]')).toBeNull();
        await answer('was watching');
        expect(selectedTab()).toBe('打字');
        await act(async () => tab('ink').click());
        expect(tab('typing').querySelector('.review-draft-dot')).toBeTruthy();
        expect(active().querySelector('.review-other-drafts')?.textContent).toBe('打字里也有内容，核对时会一起交');
        expect(localStorage.getItem('review-answer-mode:english')).toBe('handwriting');
    });

    it('同一学科记住打字，提示里可一键改回手写', async () => {
        localStorage.setItem('review-answer-mode:english', 'keyboard');
        withSubject();
        await render(<OriginalReview id="a" onSaved={() => {}} />);
        expect(selectedTab()).toBe('打字');
        expect(active().querySelector('.review-mode-hint')?.textContent).toContain('这门课上次用的打字');
        await click('改回手写');
        expect(selectedTab()).toBe('手写');
        expect(active().querySelector('.review-mode-hint')).toBeNull();
        expect(localStorage.getItem('review-answer-mode:english')).toBe('handwriting');
    });

    it('拍照不作为学科默认方式', async () => {
        withSubject();
        await render(<OriginalReview id="a" onSaved={() => {}} />);
        await act(async () => tab('photo').click());
        expect(selectedTab()).toBe('拍照');
        expect(localStorage.getItem('review-answer-mode:english')).toBeNull();
    });

    it('符号键插入到光标处', async () => {
        withSubject();
        await render(<OriginalReview id="a" onSaved={() => {}} />);
        await answer('S=4cm');
        const field = active().querySelector<HTMLTextAreaElement>('textarea[id^="review-answer-"]')!;
        field.setSelectionRange(5, 5);
        await act(async () => button('插入平方').click());
        expect(field.value).toBe('S=4cm²');
        field.setSelectionRange(2, 2);
        await act(async () => button('插入根号').click());
        expect(field.value).toBe('S=√4cm²');
    });

    it('选择题过程默认收起，不再单独显示思路框', async () => {
        withSubject({ questionType: 'single_choice', questionText: '选出质数\nA. 6 B. 7 C. 8' });
        await render(<OriginalReview id="a" onSaved={() => {}} />);
        const toggle = active().querySelector<HTMLButtonElement>('.review-process-toggle')!;
        expect(toggle.textContent).toContain('写过程（可以不写）');
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(active().querySelector('[role="tab"]')).toBeNull();
        expect(active().querySelector('details')).toBeNull();
        await act(async () => toggle.click());
        expect(selectedTab()).toBe('手写');
        expect(active().querySelector('canvas')).toBeTruthy();
    });
});


describe('趁热再挑战', () => {
    async function saveWrong(id: string, lesson = '移项要变号') {
        mocks.post.mockResolvedValueOnce({ correct: false, reason: '答案不符' });
        await answer('第一次错答'); await click('核对答案');
        await click('审题出错');
        mocks.post.mockResolvedValueOnce({ ...record, id: `first-${id}`, source: 'review', result: 'wrong', mistakeLesson: lesson });
        await click('明天再见');
    }
    it.each(['today', 'extra', 'brave'] as const)('%s 错题组完成后按模式出现过渡卡，先收工进入原小结', async mode => {
        mocks.get.mockResolvedValueOnce({ items: [snapshot[0]] });
        await render(<ReviewSession initialSubjectId="" initialMode={mode} />);
        await saveWrong('a');
        expect(container.querySelector('#review-retry-title') !== null).toBe(mode !== 'brave');
        if (mode !== 'brave') {
            expect(container.querySelector('h1')?.textContent).toBe('刚才有 1 题没做对，趁热再试一次？');
            expect(container.textContent).toContain('原题摘要');
            expect(container.textContent).toContain('你提醒自己：移项要变号');
            await click('先收工');
            expect(container.querySelector('h1')?.textContent).toBe('这一组做完啦');
        }
        expect(container.textContent).not.toContain('趁热改正');
    });
    it('全对组直接进入小结', async () => {
        mocks.get.mockResolvedValueOnce({ items: [snapshot[0]] });
        await render(<ReviewSession initialSubjectId="" />); await grade(); await save();
        expect(container.querySelector('#review-retry-title')).toBeNull();
        expect(container.querySelector('h1')?.textContent).toBe('这一组做完啦');
    });
    it('再挑战原题不看原图，解析折叠，两个确认按钮按 AI 预选；撤销与小结统计独立', async () => {
        await render(<ReviewSession initialSubjectId="" />);
        await saveWrong('a'); await saveWrong('b', '圈出条件');
        await click('再挑战 2 题');
        expect(active().textContent).toContain('再挑战');
        expect(active().textContent).toContain('你提醒自己：移项要变号');
        expect(active().textContent).not.toContain('跳过');
        await grade();
        expect(button('这次做对了').getAttribute('aria-pressed')).toBe('true');
        expect(button('还是不会').getAttribute('aria-pressed')).toBe('false');
        expect(active().querySelector('.review-prompt img')).toBeNull();
        expect(active().textContent).not.toContain('试卷原图');
        expect(active().textContent).not.toContain('弄懂一下');
        expect(active().textContent).not.toContain('还不太熟');
        expect([...active().querySelectorAll('details')].find(element => element.querySelector('summary')?.textContent === '详细解析')?.open).toBe(false);
        const retryRecord = { ...record, id: 'retry-a', source: 'review_retry', durationSec: 300 };
        mocks.post.mockResolvedValueOnce(retryRecord); await click('这次做对了');
        expect(mocks.post).toHaveBeenLastCalledWith('/api/practice/record', expect.objectContaining({ source: 'review_retry', errorItemId: 'a', result: 'correct', userAnswer: '本次作答' }));
        expect(mocks.post.mock.calls.at(-1)?.[1]).not.toHaveProperty('confidence');
        expect(active().textContent).toContain('第 2 / 2 题');
        await click('撤销复习结果');
        expect(mocks.delete).toHaveBeenCalledWith('/api/review/undo?recordId=retry-a');
        expect(active().textContent).toContain('第 1 / 2 题');
        mocks.post.mockResolvedValueOnce(retryRecord); await click('这次做对了');
        mocks.post.mockResolvedValueOnce({ correct: false, reason: '仍不对' });
        await answer('仍然错了'); await click('核对答案');
        expect(button('还是不会').getAttribute('aria-pressed')).toBe('true');
        expect([...active().querySelectorAll('details')].find(element => element.querySelector('summary')?.textContent === '详细解析')?.open).toBe(false);
        mocks.post.mockResolvedValueOnce({ ...record, id: 'retry-b', source: 'review_retry', result: 'wrong', durationSec: 400 });
        await click('还是不会');
        expect([...container.querySelectorAll('section > dl dd')].map(element => element.textContent)).toEqual(['0', '2', '–', '1']);
        expect(container.textContent).toContain('2 题 · 用了 0 分钟');
        expect(container.textContent).toContain('趁热改正');
        await click('撤销复习结果');
        expect(active().textContent).toContain('第 2 / 2 题');
        expect(container.querySelector('#review-retry-title')).toBeNull();
    });
    it('再挑战中途返回结束环节，保留已保存的改正数，额外组重新开始', async () => {
        await render(<ReviewSession initialSubjectId="" />);
        await saveWrong('a'); await saveWrong('b'); await click('再挑战 2 题');
        await grade(); mocks.post.mockResolvedValueOnce({ ...record, source: 'review_retry' }); await click('这次做对了');
        await click('返回');
        expect(mocks.push).not.toHaveBeenCalled();
        expect(container.querySelector('h1')?.textContent).toBe('这一组做完啦');
        expect([...container.querySelectorAll('section > dl dd')].map(element => element.textContent)).toEqual(['0', '2', '–', '1']);
        expect(mocks.delete).not.toHaveBeenCalled();
        await click('还想做？再来 5 题'); await click('跳过'); await click('跳过');
        expect(container.textContent).not.toContain('趁热改正');
    });
});
