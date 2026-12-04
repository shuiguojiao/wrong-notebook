import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mock } from 'vitest';
import { SettingsDialog } from '@/components/settings-dialog';
import { LanguageProvider } from '@/contexts/LanguageContext';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { id: 'student', role: 'user' } } }) }));
vi.mock('@/lib/api-client', () => ({ apiClient: { get: vi.fn(async () => ({ aiProvider: 'minimax' })) } }));
vi.mock('@/contexts/TimeZoneContext', () => ({ useTimeZone: () => ({ setTimeZone: vi.fn() }) }));
vi.mock('@/components/settings/general-settings', () => ({ GeneralSettings: () => <h3 id="reminder-heading">复习提醒</h3> }));
vi.mock('@/components/settings/paper-group-settings', () => ({ PaperGroupSettings: () => null }));
vi.mock('@/components/settings/account-settings', () => ({ AccountSettings: () => <p>账户设置</p> }));
vi.mock('@/components/settings/agent-integration-settings', () => ({ AgentIntegrationSettings: () => <h3 id="agent-title">AI 助手接入</h3> }));
vi.mock('@/components/settings/ai-consent-setting', () => ({ AiConsentSetting: () => null }));
vi.mock('@/components/settings/my-ai-usage', () => ({ MyAiUsage: () => null }));
let root: Root;
let container: HTMLDivElement;
let scroll: Mock<(arg?: boolean | ScrollIntoViewOptions) => void>;
async function render() {
    await act(async () => root.render(<LanguageProvider><SettingsDialog trigger={<button>设置</button>} /></LanguageProvider>));
}
async function settle() {
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
}
async function closeAndReopen() {
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find(button => button.textContent === 'Close')!.click());
    await act(async () => container.querySelector('button')!.click());
    await settle();
}
function activeTab() { return document.querySelector('[role="tab"][data-state="active"]')?.getAttribute('aria-label'); }
beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.setItem('app-language', 'zh');
    window.history.replaceState(null, '', '/me');
    scroll = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
    vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(scroll);
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => {
    await act(async () => root.unmount()); container.remove();
    window.history.replaceState(null, '', '/me'); vi.restoreAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals();
});
describe('我的设置入口', () => {
    it('唯一文字入口打开通用，最上方只显示一份外观与奖励，提醒仍在通用内', async () => {
        await render();
        await act(async () => container.querySelector('button')!.click()); await settle();
        expect(activeTab()).toBe('通用');
        const dialog = document.querySelector('[role="dialog"]')!;
        // 手机隐藏文字后仍有可访问名称，不能用 textContent 代替名称断言。
        expect([...dialog.querySelector('[role="tablist"]')!.querySelectorAll(':scope > [role="tab"]')].map(tab => tab.getAttribute('aria-label'))).toEqual(['通用', '账户', '危险', '关于']);
        const panel = dialog.querySelector('[role="tabpanel"][data-state="active"]')!;
        expect(panel.firstElementChild?.getAttribute('aria-labelledby')).toBe('appearance-rewards-heading');
        expect(panel.querySelectorAll('#appearance-rewards-heading')).toHaveLength(1);
        expect(panel.querySelector('#appearance-rewards-heading')?.textContent).toBe('外观与奖励');
        expect(panel.textContent).toContain('界面风格');
        expect(panel.querySelectorAll('button[aria-label="主题: 自动（跟随系统）"]')).toHaveLength(1);
        expect(panel.querySelector('#rewards')).toBeTruthy();
        expect(panel.querySelector('#show-rewards')).toBeTruthy();
        expect(panel.querySelector('#reminder-heading')).toBeTruthy();
        expect(scroll).not.toHaveBeenCalled();
    });
    it.each([
        ['#agent-settings', '账户', 'agent-title'],
        ['#reminders', '通用', 'reminder-heading'],
        ['#rewards', '通用', 'rewards'],
    ])('深链 %s 打开对应页签并定位，关闭后普通入口回到通用', async (hash, tab, target) => {
        window.history.replaceState(null, '', `/me${hash}`);
        await render(); await settle();
        expect(activeTab()).toBe(tab);
        expect(scroll).toHaveBeenCalled();
        expect(scroll.mock.instances.at(-1)).toBe(document.getElementById(target));
        await closeAndReopen();
        expect(activeTab()).toBe('通用');
    });
    it('open-agent-settings 事件在首次打开与关闭后均能打开并定位 AI 助手', async () => {
        await render(); await settle();
        for (let attempt = 0; attempt < 2; attempt++) {
            await act(async () => window.dispatchEvent(new Event('open-agent-settings'))); await settle();
            expect(activeTab()).toBe('账户');
            expect(scroll.mock.instances.at(-1)).toBe(document.getElementById('agent-title'));
            await closeAndReopen();
            expect(activeTab()).toBe('通用');
        }
    });
    it('同页锚点改变也打开设置并定位提醒', async () => {
        await render(); await settle();
        await act(async () => {
            window.history.replaceState(null, '', '/me#reminders');
            window.dispatchEvent(new HashChangeEvent('hashchange'));
        });
        await settle();
        expect(activeTab()).toBe('通用');
        expect(scroll.mock.instances.at(-1)).toBe(document.getElementById('reminder-heading'));
    });
});
