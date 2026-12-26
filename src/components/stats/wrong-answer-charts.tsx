"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Bar, BarChart, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from "recharts";
import { TrendingUp } from "lucide-react";
import { useLanguage } from "@/contexts/LanguageContext";
import type { AnalyticsData } from "@/types/api";
import { SubjectPieChart } from "./subject-pie-chart";
import { MistakeCauseDistribution } from "./mistake-cause-distribution";
import { MistakeCauseCard } from "./mistake-cause-card";
import { DifficultyStarsCard } from "./difficulty-stars-card";
import { ChartTooltip } from "./chart-tooltip";
import { CHART_GRID_COLOR, CHART_AXIS_COLOR, CHART_ADDED_COLOR, CHART_MASTERED_COLOR } from "./chart-colors";

interface WrongAnswerChartsProps {
    data: AnalyticsData;
    onCausesUpdated?: () => void;
}

/** 错题统计图表区：科目分布、趋势与错因分布 */
export function WrongAnswerCharts({ data, onCausesUpdated }: WrongAnswerChartsProps) {
    const { t } = useLanguage();
    const trendTitle = data.granularity === 'day'
        ? t.wrongAnswerStats.dailyTrend
        : t.wrongAnswerStats.monthlyTrend;

    const hasAdditions = data.activityData.some(point => point.added > 0);
    const hasActivity = hasAdditions || data.activityData.some(point => point.mastered > 0);

    return (
        <div className="grid gap-4 md:grid-cols-2">
            <SubjectPieChart
                title={t.wrongAnswerStats.SubjectDistribution}
                data={data.subjectStats}
            />

            {/* 趋势图：新增 vs 新掌握双系列，按粒度显示每日或月度 */}
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <TrendingUp className="h-4 w-4" />
                        {trendTitle}
                    </CardTitle>
                    <p className="text-sm text-muted-foreground">
                        {t.wrongAnswerStats.trendSubtitle}
                    </p>
                </CardHeader>
                <CardContent className={hasActivity ? "h-[300px]" : undefined}>
                    {!hasAdditions && <p className="text-center text-sm text-muted-foreground">{t.wrongAnswerStats.noNewErrors}</p>}
                    {hasActivity && <ResponsiveContainer width="100%" height={hasAdditions ? "100%" : "90%"}>
                        <BarChart data={data.activityData} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={CHART_GRID_COLOR} />
                            <XAxis
                                dataKey="date"
                                stroke={CHART_AXIS_COLOR}
                                fontSize={12}
                                tickLine={false}
                                axisLine={false}
                                dy={10}
                            />
                            <YAxis
                                allowDecimals={false}
                                stroke={CHART_AXIS_COLOR}
                                fontSize={12}
                                tickLine={false}
                                axisLine={false}
                                tickFormatter={(value) => `${value}`}
                            />
                            <Tooltip
                                content={
                                    <ChartTooltip />
                                }
                                cursor={{ fill: 'transparent' }}
                            />
                            <Legend
                                iconType="circle"
                                iconSize={8}
                                wrapperStyle={{ paddingTop: '20px' }}
                            />
                            <Bar
                                isAnimationActive={false}
                                dataKey="added"
                                name={t.wrongAnswerStats.added}
                                fill={CHART_ADDED_COLOR}
                                radius={[4, 4, 0, 0]}
                                barSize={20}
                            />
                            <Bar
                                isAnimationActive={false}
                                dataKey="mastered"
                                name={t.wrongAnswerStats.newlyMastered}
                                fill={CHART_MASTERED_COLOR}
                                radius={[4, 4, 0, 0]}
                                barSize={20}
                            />
                        </BarChart>
                    </ResponsiveContainer>}
                </CardContent>
            </Card>

            {data.mistakeCauseStats && <MistakeCauseDistribution stats={data.mistakeCauseStats} subjectId={data.subjectId} range={data.range} onFinished={onCausesUpdated} />}

            {/* 作答状态环形图与旧版错误类型条形列表 */}
            <MistakeCauseCard
                title={t.mistakeCause.attemptBreakdown}
                subtitle={t.wrongAnswerStats.mistakeCauseSubtitle}
                mistakeStatusStats={data.mistakeStatusStats}
                errorTypeStats={data.errorTypeStats}
                errorTypeOtherLabel={t.wrongAnswerStats.errorTypeOther}
                errorTypeEmptyText={t.wrongAnswerStats.errorTypeEmpty}
            />

            {/* 难度分布：仅在有已评星错题或未评定错题时显示 */}
            {data.difficultyStarsStats.some(s => s.total > 0) && (
                <DifficultyStarsCard
                    title={t.wrongAnswerStats.difficultyDistribution}
                    subtitle={t.wrongAnswerStats.difficultyDistributionSubtitle}
                    stats={data.difficultyStarsStats}
                    unratedLabel={t.difficulty.unrated}
                />
            )}
        </div>
    );
}
