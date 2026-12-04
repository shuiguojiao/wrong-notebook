import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useRewards } from '@/lib/hooks/use-rewards';
import { REWARDS_SETTINGS_CHANGED } from '@/lib/rewards/events';

const reload = vi.hoisted(() => vi.fn());
vi.mock('@/lib/hooks/use-stats-data', () => ({ useStatsData: () => ({ reload }) }));

it('奖励设置事件触发重载，重渲染不重复订阅，卸载移除监听', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const root = createRoot(document.createElement('div'));
    function Subscriber() { useRewards(); return null; }
    try {
        await act(async () => root.render(<Subscriber />));
        await act(async () => root.render(<Subscriber />));
        window.dispatchEvent(new Event(REWARDS_SETTINGS_CHANGED));
        expect(reload).toHaveBeenCalledOnce();
        await act(async () => root.render(null));
        window.dispatchEvent(new Event(REWARDS_SETTINGS_CHANGED));
        expect(reload).toHaveBeenCalledOnce();
    } finally {
        await act(async () => root.unmount());
        vi.unstubAllGlobals();
    }
});
