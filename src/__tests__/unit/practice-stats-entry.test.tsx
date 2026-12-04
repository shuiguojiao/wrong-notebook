import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { PracticeStats } from '@/components/stats/practice-stats';
import { LanguageProvider } from '@/contexts/LanguageContext';

vi.mock('@/lib/hooks/use-stats-data', () => ({ useStatsData: () => ({ data: null, loading: false, error: false }) }));

it('统计空态的去复习直接开始今日会话', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.setItem('app-language', 'zh');
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
        await act(async () => root.render(<LanguageProvider><PracticeStats url="/api/stats/practice" /></LanguageProvider>));
        const link = container.querySelector('a');
        expect(link?.textContent).toBe('去复习');
        expect(link?.getAttribute('href')).toBe('/review/session?autostart=1');
    } finally {
        await act(async () => root.unmount());
        container.remove();
        vi.unstubAllGlobals();
    }
});
