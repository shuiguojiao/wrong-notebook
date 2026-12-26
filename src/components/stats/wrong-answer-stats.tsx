"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Loader2, CheckCircle, BookOpen, Clock, Inbox } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import type { AnalyticsData } from "@/types/api";
import { useStatsData } from "@/lib/hooks/use-stats-data";
import { StatCard } from "./stat-card";
import { StatsEmpty, StatsError } from "./stats-state";
import { CollectionSummary } from "./collection-summary";
import { MasteryProgressBar } from "./mastery-progress-bar";
import { WrongAnswerCharts } from "./wrong-answer-charts";

interface WrongAnswerStatsProps {
    url: string;
    /** 薄弱知识点排行接口地址 */
    weakTagsUrl: string;
    /** 当前选中的错题本 id；选中时还没掌握 / 已掌握卡片链接到对应筛选的错题列表 */
    subjectId?: string;
}

export function WrongAnswerStats({ url, subjectId }: WrongAnswerStatsProps) {
    const { t } = useLanguage();
    const { data, loading, error, reload } = useStatsData<AnalyticsData>(url);

    if (loading && !data) {
        return (
            <div className="flex justify-center p-8">
                <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
        );
    }

    if (error) {
        return <StatsError onRetry={reload} />;
    }

    if (!data || data.totalErrors === 0) {
        return (
            <StatsEmpty
                icon={Inbox}
                title={t.statsState?.wrongEmptyTitle || "No wrong answers yet"}
                description={t.statsState?.wrongEmptyDesc || "Wrong answers you record will appear here."}
                action={
                    <Button asChild variant="outline" size="sm">
                        <Link href="/">{t.statsState?.goToHome || "Go to Home"}</Link>
                    </Button>
                }
            />
        );
    }

    const masteryHref = (status: 'unmastered' | 'mastered') =>
        subjectId ? `/notebooks/${subjectId}?mastery=${status}` : undefined;

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-700">
            <h2 className="text-2xl font-bold tracking-tight">
                {t.wrongAnswerStats.title}
            </h2>

            <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
                <StatCard
                    title={data.range === 'all' ? t.wrongAnswerStats.totalErrors : t.wrongAnswerStats.rangeErrors}
                    value={data.totalErrors}
                    description={data.range === 'all' || data.allErrors === undefined ? t.wrongAnswerStats.totalErrorsDesc
                        : t.wrongAnswerStats.allErrorsDesc.replace('{count}', String(data.allErrors))}
                    icon={BookOpen}
                />
                <StatCard
                    title={t.student.unmastered}
                    value={data.newCount + data.reviewingCount}
                    description={t.student.unmasteredDesc}
                    icon={Clock}
                    href={masteryHref('unmastered')}
                    aria-label={t.student.viewUnmastered}
                />
                <StatCard
                    title={t.student.mastered}
                    value={data.masteredCount}
                    description={`${t.wrongAnswerStats.masteryRate}: ${data.masteryRate}%`}
                    icon={CheckCircle}
                    href={masteryHref('mastered')}
                    aria-label={t.wrongAnswerStats.viewMastered}
                />
            </div>

            {/* 两段式进度条：还没掌握 / 已掌握 */}
            <MasteryProgressBar
                total={data.totalErrors}
                newCount={data.newCount}
                reviewingCount={data.reviewingCount}
                masteredCount={data.masteredCount}
            />

            {/* 收集册摘要与完整页面共用派生状态，不受统计时间范围裁剪。 */}
            <CollectionSummary subjectId={subjectId} />

            {/* 图表区：科目分布 / 趋势 / 错因分布 */}
            <WrongAnswerCharts data={data} onCausesUpdated={reload} />
        </div>
    );
}
