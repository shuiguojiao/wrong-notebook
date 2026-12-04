import { act, StrictMode } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WeekHarvest, weekHarvestSummary } from '@/components/student/week-harvest';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { computeStudentProgress } from '@/lib/student-progress';
import { translations } from '@/lib/translations';
import type { RewardSummaryResponse } from '@/types/api';

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/api-client', () => ({ apiClient: { get: mocks.get } }));
const summary: RewardSummaryResponse = {
    enabled: true, balance: 120, week: { start: '2026-11-09', goalDays: 4, points: 0, completedDays: ['2026-11-09', '2026-11-10', '2026-11-11'] },
    brave: { errorItemId: 'q1', difficultyStars: 3, subjectKey: 'math', subjectName: '数学', tags: [], preview: '求值', done: false, result: null },
    leave: { held: 0, max: 2, usedDay: null, earnedDay: null }, lastStreak: null, weekly: { reached: false, box: null },
    recentBadges: [], badgeCount: 0, today: { day: '2026-11-11', points: 0, entries: [] }, streak: 0, reviewedToday: false, rulesVersion: 1,
};
const rewards = (data = summary) => ({ data, loading: false, error: false, reload: vi.fn() });
let root: Root;
let container: HTMLDivElement;
const toggle = () => container.querySelector<HTMLButtonElement>('[data-testid="week-harvest"] > button')!;
const render = async (node: ReactNode = <WeekHarvest rewards={rewards()} />) => { await act(async () => root.render(<LanguageProvider>{node}</LanguageProvider>)); };
const remount = async () => { await act(async () => root.unmount()); root = createRoot(container); await render(); };
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.clear();
    mocks.get.mockReset().mockResolvedValue({ empty: true });
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

describe('本周收获', () => {
    it('按实际余额、周完成天数和勇者题状态拼接摘要', () => {
        expect(weekHarvestSummary(null, translations.zh)).toBe('');
        expect(weekHarvestSummary(summary, translations.zh)).toBe('能量豆 120 · 本周 3/4 天 · 勇者题待挑战');
        expect(weekHarvestSummary({ ...summary, brave: null, balance: 0 }, translations.zh)).toBe('能量豆 0 · 本周 3/4 天');
        expect(weekHarvestSummary({ ...summary, brave: { ...summary.brave!, done: true } }, translations.zh)).toBe('能量豆 120 · 本周 3/4 天 · 勇者题已挑战');
        expect(weekHarvestSummary(summary, translations.en)).toBe('Energy beans 120 · This week 3/4 days · Brave challenge waiting');
    });
    it('默认只显示摘要，点击展开原组件并持久化，再进入仍展开；收起也持久化', async () => {
        await render(); expect(toggle().getAttribute('aria-expanded')).toBe('false');
        expect(container.querySelector('a[href="/review/session?mode=brave&autostart=1"]')).toBeNull();
        await act(async () => toggle().click());
        expect(toggle().getAttribute('aria-expanded')).toBe('true');
        expect(container.querySelector('a[aria-label="能量豆 120 颗"]')).toBeTruthy();
        expect(container.querySelector('[role="list"]')?.children).toHaveLength(7);
        expect(container.querySelector('a[href="/review/session?mode=brave&autostart=1"]')).toBeTruthy();
        expect(localStorage.getItem('today-week-harvest-open')).toBe('true');
        await remount(); expect(toggle().getAttribute('aria-expanded')).toBe('true');
        await act(async () => toggle().click()); await remount(); expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });
    it('已有折叠偏好时，未看过的非空上周手账仍自动展开一次，翻过去后不再出现', async () => {
        localStorage.setItem('today-week-harvest-open', 'false');
        mocks.get.mockResolvedValue({ empty: false, start: '2026-11-02', end: '2026-11-08', goalDays: 4, reviewDays: 3, answered: 8, corrections: 2, braveAnswers: 1, funStickers: [], beans: 0, badges: [], stickers: [] });
        await render(<StrictMode><WeekHarvest rewards={rewards()} /></StrictMode>);
        expect(toggle().getAttribute('aria-expanded')).toBe('true');
        expect(container.textContent).toContain('做了 8 题');
        expect(localStorage.getItem('rewards:journal:2026-11-02')).toBe('1');
        await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === '翻过去')!.click());
        expect(container.textContent).not.toContain('做了 8 题');
        await remount(); expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });
    it('新一周使用独立手账记录，已看过和空周不强制展开', async () => {
        localStorage.setItem('rewards:journal:2026-11-02', '1');
        await render(); expect(toggle().getAttribute('aria-expanded')).toBe('false'); expect(mocks.get).not.toHaveBeenCalled();
        await render(<WeekHarvest rewards={rewards({ ...summary, week: { ...summary.week, start: '2026-11-16' } })} />);
        expect(mocks.get).toHaveBeenCalledWith('/api/rewards/week?start=2026-11-09');
        expect(toggle().getAttribute('aria-expanded')).toBe('false');
    });
    it('手账加载失败不标记已读，展开后可重试', async () => {
        mocks.get.mockRejectedValueOnce(new Error('离线'));
        await render(); expect(toggle().getAttribute('aria-expanded')).toBe('false');
        expect(localStorage.getItem('rewards:journal:2026-11-02')).toBeNull();
        await act(async () => toggle().click());
        expect(container.querySelector('[role="alert"]')).toBeTruthy();
        await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === '重新加载')!.click());
        expect(container.querySelector('[role="alert"]')).toBeNull();
    });
    it('奖励关闭时整体隐藏，维持知识点贴纸也隐藏的原行为', async () => {
        const progress = computeStudentProgress([], .5, new Date(), 'UTC');
        await render(<WeekHarvest rewards={rewards({ ...summary, enabled: false })} progress={progress} />);
        expect(container.innerHTML).toBe(''); expect(mocks.get).not.toHaveBeenCalled();
    });
    it('加载和错误时不显示旧摘要或假零', async () => {
        await render(<WeekHarvest rewards={{ ...rewards(), loading: true }} />); expect(container.innerHTML).toBe('');
        await render(<WeekHarvest rewards={{ ...rewards(), error: true }} />); expect(container.innerHTML).toBe('');
    });
    it('存储不可用时仍可展开收起', async () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('存储禁用'); });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('存储禁用'); });
        await render(); await act(async () => toggle().click()); expect(toggle().getAttribute('aria-expanded')).toBe('true');
        await act(async () => toggle().click()); expect(toggle().getAttribute('aria-expanded')).toBe('false');
        vi.restoreAllMocks();
    });
});
