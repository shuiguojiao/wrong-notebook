import { act, cloneElement } from 'react';
import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WrongAnswerCharts } from '@/components/stats/wrong-answer-charts';
import { LanguageProvider, loadEnTranslations } from '@/contexts/LanguageContext';
import { findBucketIndex, resolveStatsRange } from '@/lib/stats/stats-range';
import type { AnalyticsData } from '@/types/api';

// 只替换 jsdom 无法测量的容器，真实渲染 Recharts 柱形以检查首帧。
vi.mock('recharts', async () => ({
    ...await vi.importActual<typeof import('recharts')>('recharts'),
    ResponsiveContainer: ({ children }: { children: ReactElement<{ width: number; height: number }> }) =>
        cloneElement(children, { width: 480, height: 260 }),
}));

let root: Root;
let container: HTMLDivElement;
const data: AnalyticsData = {
    totalErrors: 140, newCount: 100, reviewingCount: 20, masteredCount: 20, masteryRate: 14,
    subjectStats: [], mistakeStatusStats: [], errorTypeStats: [], difficultyStarsStats: [],
    range: '7d', granularity: 'day', activityData: [],
};
beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.setItem('app-language', 'zh');
    container = document.createElement('div'); document.body.appendChild(container); root = createRoot(container);
});
afterEach(async () => {
    await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); vi.useRealTimers();
});
const render = async (activityData: AnalyticsData['activityData']) => {
    await act(async () => root.render(<LanguageProvider><WrongAnswerCharts data={{ ...data, activityData }} /></LanguageProvider>));
};
const bars = () => [...container.querySelectorAll<SVGPathElement>('.recharts-bar-rectangle path')];

describe('错题趋势', () => {
    it('140 条新增的柱形在动画时钟未前进时已有可见高度', async () => {
        vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
        await render([{ date: '12-04', count: 140, added: 140, mastered: 20 }]);
        expect(bars()).toHaveLength(2);
        expect(bars().every(bar => Number(bar.getAttribute('height')) > 0)).toBe(true);
        expect(container.textContent).not.toContain('这段时间没有新增错题');
    });
    it.each([{ points: [] }, { points: [{ date: '12-04', count: 0, added: 0, mastered: 0 }] }])('空范围只显示说明，不画空坐标轴：%j', async ({ points }) => {
        await render(points);
        expect(container.textContent).toContain('这段时间没有新增错题');
        expect(container.querySelector('.recharts-cartesian-axis')).toBeNull();
    });
    it('没有新增但有新掌握时保留掌握趋势并说明没有新增', async () => {
        await render([{ date: '12-04', count: 0, added: 0, mastered: 20 }]);
        expect(container.textContent).toContain('这段时间没有新增错题');
        expect(bars().some(bar => Number(bar.getAttribute('height')) > 0)).toBe(true);
    });
    it('切换范围可从有数据切到全零，再恢复非零柱形', async () => {
        await render([{ date: '12-03', count: 140, added: 140, mastered: 0 }]);
        expect(bars().length).toBeGreaterThan(0);
        await render([{ date: '12-04', count: 0, added: 0, mastered: 0 }]);
        expect(bars()).toHaveLength(0);
        await render([{ date: '12-04', count: 5, added: 5, mastered: 2 }]);
        expect(bars().every(bar => Number(bar.getAttribute('height')) > 0)).toBe(true);
    });
    it('英文空态文案来自同名翻译 key', async () => {
        localStorage.setItem('app-language', 'en'); await loadEnTranslations();
        await render([]);
        expect(container.textContent).toContain('No new mistakes in this period');
    });
    it('北京时间跨日的 140 条数据仍落入应用当天的桶', async () => {
        const now = new Date('2026-12-03T16:30:00Z');
        const { buckets } = resolveStatsRange('7d', null, now, 'Asia/Shanghai');
        const index = findBucketIndex(buckets, now);
        expect(buckets[index].label).toBe('12-04');
        await render(buckets.map((bucket, i) => ({ date: bucket.label, count: i === index ? 140 : 0, added: i === index ? 140 : 0, mastered: 0 })));
        expect(bars().some(bar => Number(bar.getAttribute('height')) > 0)).toBe(true);
    });
});
