import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TodayEntry } from '@/components/student/today-entry';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { hasTodayEntryDraft } from '@/lib/hooks/use-today-entry';
import { EMPTY_DIRECT_ENTRY } from '@/lib/import/direct-entry-draft';
import { clearEntryDrafts, entryDraftKey, writeEntryDraft } from '@/lib/import/entry-draft-store';

const mocks = vi.hoisted(() => ({ userId: 'u1', items: [] as { id: string }[], mounts: 0 }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { id: mocks.userId } } }) }));
vi.mock('@/lib/hooks/use-upload-queue', () => ({ useUploadQueue: () => ({ items: mocks.items }) }));
vi.mock('@/components/question-entry/import-workspace', () => ({
    ImportWorkspace: ({ active, photoEntry, onActivityChange }: { active: boolean; photoEntry: boolean; onActivityChange: (active: boolean) => void }) => {
        const [value, setValue] = useState(() => { mocks.mounts++; return ''; });
        return <div data-testid="workspace" data-active={String(active)} data-photo={String(photoEntry)}>
            <input aria-label="草稿" value={value} onChange={event => setValue(event.target.value)} />
            <button onClick={() => onActivityChange(true)}>开始录入</button>
            <button onClick={() => onActivityChange(false)}>完成录入</button>
        </div>;
    },
}));
let root: Root;
let container: HTMLDivElement;
const toggle = () => container.querySelector<HTMLButtonElement>('[data-testid="today-entry-toggle"]')!;
async function render(props: Parameters<typeof TodayEntry>[0] = {}) { await act(async () => root.render(<LanguageProvider><TodayEntry {...props} /></LanguageProvider>)); }
const click = async () => { await act(async () => toggle().click()); };
const key = entryDraftKey('u1', 'home');
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    window.history.replaceState(null, '', '/'); clearEntryDrafts(); mocks.userId = 'u1'; mocks.items = []; mocks.mounts = 0;
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe('今天页按需录入', () => {
    it('默认只有相机按钮行，展开收起不卸载原面板', async () => {
        await render(); expect(toggle().textContent).toBe('录一道错题'); expect(toggle().className).toContain('min-h-11');
        expect(toggle().getAttribute('aria-expanded')).toBe('false');
        const panel = document.getElementById(toggle().getAttribute('aria-controls')!)!;
        expect(panel.hidden).toBe(true); expect(container.querySelector('[data-active="false"]')).toBeTruthy();
        await click(); expect(panel.hidden).toBe(false); expect(toggle().getAttribute('aria-expanded')).toBe('true');
        await click(); expect(panel.hidden).toBe(true); expect(mocks.mounts).toBe(1);
    });
    it.each(['/?entry=photo', '/#question-entry', '/?entry=photo#question-entry'])('路由 %s 自动展开', async url => {
        window.history.replaceState(null, '', url); await render(); expect(toggle().getAttribute('aria-expanded')).toBe('true');
        if (url.includes('entry=photo')) expect(container.querySelector('[data-photo="true"]')).toBeTruthy();
    });
    it('photoEntry 属性与后续路由属性变更都会展开', async () => {
        await render(); await render({ photoEntry: true });
        expect(toggle().getAttribute('aria-expanded')).toBe('true'); expect(container.querySelector('[data-photo="true"]')).toBeTruthy();
    });
    it('侧栏事件和 hash 变更自动展开并激活图片入口', async () => {
        await render(); await act(async () => window.dispatchEvent(new Event('focus-photo-entry')));
        expect(toggle().getAttribute('aria-expanded')).toBe('true'); expect(container.querySelector('[data-photo="true"]')).toBeTruthy();
        await click(); window.history.replaceState(null, '', '/#question-entry');
        await act(async () => window.dispatchEvent(new Event('hashchange'))); expect(toggle().getAttribute('aria-expanded')).toBe('true');
    });
    it('恢复文字草稿并保持展开，清空后仍展开但允许收起', async () => {
        writeEntryDraft(`${key}:text`, JSON.stringify('尚未录入的题目')); await render();
        expect(toggle().getAttribute('aria-expanded')).toBe('true'); expect(toggle().disabled).toBe(true);
        await act(async () => writeEntryDraft(`${key}:text`, null)); expect(toggle().getAttribute('aria-expanded')).toBe('true');
        expect(toggle().disabled).toBe(false); await click(); expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });
    it('直接录入草稿也展开；空草稿、其他账号和其他错题本不会触发', async () => {
        writeEntryDraft(`${key}:direct`, JSON.stringify({ ...EMPTY_DIRECT_ENTRY, subjectId: 'book' }));
        expect(hasTodayEntryDraft('u1')).toBe(false);
        writeEntryDraft(`${key}:direct`, JSON.stringify({ ...EMPTY_DIRECT_ENTRY, answerText: '答案' }));
        expect(hasTodayEntryDraft('u2')).toBe(false); expect(hasTodayEntryDraft('u1', 'book')).toBe(false); expect(hasTodayEntryDraft(undefined)).toBe(false);
        await render(); expect(toggle().getAttribute('aria-expanded')).toBe('true');
    });
    it('挂载后新增草稿同样展开；无效 JSON 和空白文字保持折叠', async () => {
        writeEntryDraft(`${key}:text`, JSON.stringify('  ')); writeEntryDraft(`${key}:direct`, '{');
        await render(); expect(toggle().getAttribute('aria-expanded')).toBe('false');
        await act(async () => writeEntryDraft(`${key}:text`, JSON.stringify('新题'))); expect(toggle().getAttribute('aria-expanded')).toBe('true');
    });
    it('队列异步恢复后自动展开，队列清空后继续保留面板', async () => {
        await render(); mocks.items = [{ id: 'upload1' }]; await render();
        expect(toggle().getAttribute('aria-expanded')).toBe('true'); expect(toggle().disabled).toBe(true);
        mocks.items = []; await render(); expect(toggle().getAttribute('aria-expanded')).toBe('true'); expect(toggle().disabled).toBe(false);
    });
    it('进行中的裁剪、分段或识别保持展开，完成后不自动收起', async () => {
        await render();
        await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === '开始录入')!.click());
        expect(toggle().getAttribute('aria-expanded')).toBe('true'); expect(toggle().disabled).toBe(true);
        await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === '完成录入')!.click());
        expect(toggle().getAttribute('aria-expanded')).toBe('true'); expect(toggle().disabled).toBe(false);
    });
});
