"use client";

import { useEffect } from 'react';
import { REWARDS_SETTINGS_CHANGED } from '@/lib/rewards/events';
import { useStatsData } from '@/lib/hooks/use-stats-data';
import type { RewardSummaryResponse } from '@/types/api';

export function useRewards() {
    const rewards = useStatsData<RewardSummaryResponse>('/api/rewards/summary');
    const { reload } = rewards;
    useEffect(() => {
        window.addEventListener(REWARDS_SETTINGS_CHANGED, reload);
        return () => window.removeEventListener(REWARDS_SETTINGS_CHANGED, reload);
    }, [reload]);
    return rewards;
}
