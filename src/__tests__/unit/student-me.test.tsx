import { act } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MePage from '@/app/me/page';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { LanguageProvider, loadEnTranslations } from '@/contexts/LanguageContext';
import { THEME_STORAGE_KEY } from '@/lib/theme';

const mocks = vi.hoisted(() => ({ role: 'user', style: 'notebook', order: [] as string[], setUser: vi.fn(), signOut: vi.fn(), clear: vi.fn(), get: vi.fn() }));
vi.mock('@/contexts/UiStyleContext', () => ({ useUiStyle: () => ({ preference: mocks.style }) }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { name: '同学', role: mocks.role } } }), signOut: mocks.signOut }));
vi.mock('@/lib/hooks/use-upload-queue', () => ({ useUploadQueue: () => ({ queue: { setUser: mocks.setUser } }) }));
vi.mock('@/lib/import/entry-draft-store', () => ({ clearEntryDrafts: mocks.clear }));
vi.mock('@/lib/api-client', () => ({ apiClient: { get: mocks.get, patch: vi.fn().mockResolvedValue({}) } }));
vi.mock('@/lib/page-title', () => ({ usePageTitle: vi.fn() }));
vi.mock('@/components/settings-dialog', () => ({ SettingsDialog: ({ trigger }: { trigger: ReactNode }) => <div data-testid="settings-entry">{trigger}</div> }));
vi.mock('@/components/settings/ui-style-setting', () => ({ UiStyleSetting: () => <div>界面风格</div> }));
vi.mock('@/components/tasks/task-panel', () => ({ TaskPanel: ({ open }: { open: boolean }) => open ? <div role="dialog">任务结果</div> : null }));
let root: Root;
let container: HTMLDivElement;
async function render() { await act(async () => root.render(<LanguageProvider><ThemeProvider><MePage /></ThemeProvider></LanguageProvider>)); }
beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); localStorage.setItem('app-language', 'zh');
    localStorage.removeItem(THEME_STORAGE_KEY);
    mocks.role = 'user'; mocks.style = 'notebook'; mocks.order = []; vi.clearAllMocks(); mocks.get.mockResolvedValue({});
    mocks.setUser.mockImplementation(async () => { mocks.order.push('queue'); });
    mocks.clear.mockImplementation(() => { mocks.order.push('draft'); });
    mocks.signOut.mockImplementation(async () => { mocks.order.push('logout'); });
    container = document.createElement('div'); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); localStorage.clear(); vi.unstubAllGlobals(); });
describe('我的', () => {
    it('学习记录按顺序展示，设置卡片只保留一个入口，管理员入口按角色显示', async () => {
        await render();
        expect([...container.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(['/history', '/stats', '/questions', '/exams', '/import-tasks']);
        expect(container.querySelector('a[href="/questions"]')?.textContent).toBe('全部题目');
        expect(container.querySelector('a[href="/import-tasks"]')?.textContent).toBe('导入记录');
        const learning = container.querySelector('[aria-labelledby="me-learning"]')!;
        const settings = container.querySelector('section[aria-label="设置"]')!;
        expect(learning.querySelector('h2')?.textContent).toBe('学习记录');
        expect(learning.querySelector('.divide-y')?.lastElementChild?.textContent).toBe('后台任务');
        expect(settings.querySelectorAll('button')).toHaveLength(1);
        expect(settings.querySelector('h2')).toBeNull();
        expect(settings.querySelector('button')?.getAttribute('aria-label')).toBe('设置');
        expect(settings.querySelector('button')?.textContent).toBe('设置手账 · 自动（跟随系统）');
        expect(container.querySelectorAll('[data-testid="settings-entry"]')).toHaveLength(1);
        expect(container.querySelector('#rewards')).toBeNull();
        expect(container.textContent).not.toContain('界面风格');
        expect(container.textContent).not.toContain('主题');
        expect(container.textContent).not.toContain('复习提醒');
        expect(container.textContent).not.toContain('AI 助手接入');
        const rows = [settings.querySelector('button')!, learning.querySelector('button')!];
        for (const row of rows) {
            expect(row.className).toContain('min-h-12');
            expect(row.className).toContain('gap-3');
            expect(row.className).toContain('rounded-none');
            expect(row.querySelector('svg')?.classList.contains('size-5')).toBe(true);
        }
        mocks.role = 'admin'; await render();
        expect(container.querySelector('a[href="/admin"]')?.textContent).toBe('管理');
    });
    it.each(['zh', 'en'])('%s 设置摘要跟随现有风格和主题偏好', async language => {
        localStorage.setItem('app-language', language);
        await loadEnTranslations();
        await render();
        expect(container.querySelector('[data-testid="settings-summary"]')?.textContent).toBe(language === 'zh' ? '手账 · 自动（跟随系统）' : 'Notebook · Auto (follow system)');
        mocks.style = 'simple';
        localStorage.setItem(THEME_STORAGE_KEY, 'dark');
        await act(async () => { window.dispatchEvent(new Event('storage')); });
        await render();
        expect(container.querySelector('[data-testid="settings-summary"]')?.textContent).toBe(language === 'zh' ? '简洁 · 深色' : 'Simple · Dark');
        localStorage.setItem(THEME_STORAGE_KEY, 'light');
        await act(async () => { window.dispatchEvent(new Event('storage')); });
        expect(container.querySelector('[data-testid="settings-summary"]')?.textContent).toBe(language === 'zh' ? '简洁 · 浅色' : 'Simple · Light');
    });
    it('能量豆和周手账保持在学习记录最上方', async () => {
        mocks.get.mockResolvedValue({ enabled: true, balance: 12, week: { start: '2026-11-30', points: 5 } });
        await render();
        const links = [...container.querySelectorAll('[aria-labelledby="me-learning"] a')];
        expect(links[0].textContent).toContain('能量豆');
        expect(links[1].textContent).toBe('周手账');
        expect(links.slice(2).map(link => link.getAttribute('href'))).toEqual(['/history', '/stats', '/questions', '/exams', '/import-tasks']);
    });
    it('打开任务面板，并在退出前依次清空上传队列与录入草稿', async () => {
        await render();
        const button = (text: string) => [...container.querySelectorAll('button')].find(node => node.textContent === text)!;
        await act(async () => button('后台任务').click());
        expect(container.querySelector('[role="dialog"]')?.textContent).toBe('任务结果');
        await act(async () => button('退出登录').click());
        expect(mocks.setUser).toHaveBeenCalledWith(null);
        expect(mocks.signOut).toHaveBeenCalledWith({ callbackUrl: '/login' });
        expect(mocks.order).toEqual(['queue', 'draft', 'logout']);
    });
});
