"use client";

import { useCallback, useEffect, useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { BraveCard } from '@/components/student/brave-card';
import { ProgressRewards } from '@/components/student/progress-rewards';
import { TodayJournal } from '@/components/student/today-journal';
import { TodayRewards } from '@/components/student/today-rewards';
import { useLanguage } from '@/contexts/LanguageContext';
import type { useRewards } from '@/lib/hooks/use-rewards';
import type { StudentProgress } from '@/lib/student-progress';
import type { Translations } from '@/lib/translations';
import type { RewardSummaryResponse } from '@/types/api';

const OPEN_KEY = 'today-week-harvest-open';

/** 只拼接已取得的数据，勇者题不存在时省略该项。 */
export function weekHarvestSummary(data: RewardSummaryResponse | null, t: Translations): string {
    if (!data) return '';
    return [
        t.rewards.harvestBalance.replace('{count}', String(data.balance)),
        t.rewards.harvestWeek.replace('{done}', String(data.week.completedDays.length)).replace('{goal}', String(data.week.goalDays)),
        data.brave ? (data.brave.done ? t.rewards.harvestBraveDone : t.rewards.harvestBravePending) : null,
    ].filter(Boolean).join(' · ');
}

interface WeekHarvestProps {
    rewards: ReturnType<typeof useRewards>;
    progress?: StudentProgress | null;
}

export function WeekHarvest({ rewards, progress }: WeekHarvestProps) {
    const { t } = useLanguage();
    const [open, setOpen] = useState(false);
    const contentId = useId();
    useEffect(() => {
        try {
            // eslint-disable-next-line react-hooks/set-state-in-effect -- 水合后恢复本设备的展开偏好。
            setOpen(localStorage.getItem(OPEN_KEY) === 'true');
        } catch { /* 存储受限时默认折叠。 */ }
    }, []);
    // 手账成功取得且本周未看过时临时展开，不改写用户的折叠偏好。
    const showJournal = useCallback(() => setOpen(true), []);
    const { data, loading, error } = rewards;
    // 沿用今天页原行为：关闭奖励时，知识点贴纸等 ProgressRewards 内容也隐藏。
    if (data?.enabled === false) return null;
    const available = !loading && !error ? data : null;
    if (!available && !progress) return null;
    return <section data-testid="week-harvest" aria-label={t.rewards.harvestTitle} className="min-w-0 space-y-3">
        <button type="button" aria-expanded={open} aria-controls={contentId} onClick={() => {
            setOpen(!open);
            try { localStorage.setItem(OPEN_KEY, String(!open)); } catch { /* 存储受限不影响展开。 */ }
        }} className="flex min-h-11 w-full items-center gap-2 rounded-md text-left text-sm focus-visible:outline-2 focus-visible:outline-ring">
            <span className="shrink-0 font-medium">{t.rewards.harvestTitle}</span>
            <span title={weekHarvestSummary(available, t)} className="min-w-0 flex-1 truncate text-muted-foreground">{weekHarvestSummary(available, t)}</span>
            <ChevronDown aria-hidden="true" className={`size-4 shrink-0 ${open ? 'rotate-180' : ''}`} />
        </button>
        <div id={contentId} hidden={!open} className="space-y-4">
            {open && available && <>
                <TodayRewards rewards={rewards} variant="balance" />
                <TodayRewards rewards={rewards} variant="week" />
                <BraveCard rewards={rewards} />
            </>}
            {open && <ProgressRewards data={progress} summary={available} recentBadges={available?.recentBadges} />}
            {available && <TodayJournal weekStart={available.week.start} active={open} onAvailable={showJournal} />}
        </div>
    </section>;
}
