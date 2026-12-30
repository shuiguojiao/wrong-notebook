"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { CalendarCheck, Camera } from "lucide-react";
import { CompanionHome, CompanionInvite } from "@/components/companion/home";
import { HomeHero } from "@/components/home-hero";
import { ReviewCompletedCard } from "@/components/review/review-completed-card";
import { ReviewHomeCard } from "@/components/review/review-home-card";
import { ReviewLessonCard } from "@/components/review/review-lesson-card";
import { ReviewQuestionList } from "@/components/review/review-question-list";
import { StudyRetestCard } from "@/components/review/study-retest-card";
import { NetworkNotice } from "@/components/student/network-notice";
import { StreakReward } from "@/components/student/progress-rewards";
import { StudentSkeleton } from "@/components/student/student-skeleton";
import { WeekHarvest } from "@/components/student/week-harvest";
import { TodayEntry } from "@/components/student/today-entry";
import { TodayTaskStatus } from "@/components/student/today-task-status";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useLanguage } from "@/contexts/LanguageContext";
import { useRewards } from "@/lib/hooks/use-rewards";
import { useTodayReview } from "@/lib/hooks/use-today-review";
import { useStatsData } from "@/lib/hooks/use-stats-data";
import type { StudentProgress } from "@/lib/student-progress";

interface TodayDashboardProps {
    notebookId?: string;
    photoEntry?: boolean;
}

const mediaQuery = "(min-width: 768px)";
const subscribeWidth = (callback: () => void) => {
    const media = window.matchMedia(mediaQuery);
    media.addEventListener("change", callback);
    return () => media.removeEventListener("change", callback);
};
const wideSnapshot = () => window.matchMedia(mediaQuery).matches;
const serverSnapshot = () => false;
const layoutQuery = "(min-width: 1024px)";
const subscribeLayout = (callback: () => void) => {
    const media = window.matchMedia(layoutQuery);
    media.addEventListener("change", callback);
    return () => media.removeEventListener("change", callback);
};
const layoutSnapshot = () => window.matchMedia(layoutQuery).matches;

/** 今天页展示今日任务与轻量复习队列。 */
export function TodayDashboard({ notebookId, photoEntry = false }: TodayDashboardProps) {
    const { t } = useLanguage();
    const { status, data, notebooks, backlogHint, completed, retry } = useTodayReview();
    const beans = useRewards();
    const progress = useStatsData<StudentProgress>('/api/student-progress');
    const reloadProgress = progress.reload;
    const refreshedLeave = useRef<string | null>(null);
    useEffect(() => {
        const usedDay = beans.data?.enabled ? beans.data.leave.usedDay : null;
        if (!usedDay || beans.loading || beans.error || progress.loading || !progress.data || progress.error
            || progress.data.leaveDays.includes(usedDay) || refreshedLeave.current === usedDay) return;
        // 两个请求并行：结算刚补卡时，重新读取同源印章数据，避免首屏还显示补卡前的连续数。
        refreshedLeave.current = usedDay;
        reloadProgress();
    }, [beans.data, beans.loading, beans.error, progress.data, progress.loading, progress.error, reloadProgress]);
    const rewards = !progress.error ? progress.data : null;
    const [openOverride, setQuestionsOpen] = useState<boolean>();
    const wide = useSyncExternalStore(subscribeWidth, wideSnapshot, serverSnapshot);
    const wideLayout = useSyncExternalStore(subscribeLayout, layoutSnapshot, serverSnapshot);
    const questionsOpen = openOverride ?? (wide && !wideLayout);
    const target = notebooks.find(notebook => notebook.id === notebookId);
    // 还没录过题时，连续天数和明日用时都没有意义，只引导录第一道。
    const newcomer = data?.hasQuestions === false;
    const [showPlan, setShowPlan] = useState(false);
    const companion = data?.companionEnabled && !photoEntry && !notebookId && !showPlan;
    function switchPlan(plan: boolean) {
        setShowPlan(plan);
        window.scrollTo(0, 0);
    }
    return <div className={companion ? "space-y-6" : "grid items-start gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] lg:gap-8"}>
        {companion ? <>
            <CompanionHome balance={beans.data?.enabled ? beans.data.balance : undefined} onReview={() => switchPlan(true)} />
            <StudyRetestCard items={data.studyRetests ?? []} />
            <TodayTaskStatus />
        </> :
        <div className="space-y-6 lg:col-start-1 lg:row-span-2 lg:row-start-1">
            {data?.companionEnabled && showPlan && <Button variant="outline" className="min-h-11" onClick={() => switchPlan(false)}>{t.companion.back}</Button>}
            <HomeHero data={data} loading={status === "loading"} streak={rewards && !newcomer && <StreakReward data={rewards} summary={!beans.loading && !beans.error ? beans.data : null} />} />
            {status === "loading" && <StudentSkeleton variant="block" className="h-60" />}
            {status === "error" && <NetworkNotice onRetry={retry} />}
            {completed > 0 && <p role="status" className="text-sm text-muted-foreground">{t.review.progressKept.replace("{count}", String(completed))}</p>}
            {backlogHint && <p role="status" className="text-sm text-muted-foreground">{t.review.backlogHint}</p>}
            <div className="space-y-3">
                {data && <>
                    {data.items.length > 0 && <ReviewHomeCard items={data.items} reviewedSubjects={data.reviewedSubjects} />}
                    {!data.items.length && (data.todayReviewed > 0 ? <ReviewCompletedCard answeredCount={data.todayReviewed} dayKey={data.dayKey} durationSec={data.todayDurationSec} /> : newcomer ? <EmptyState variant="student" icon={Camera} title={t.student.firstQuestionTitle} description={t.student.firstQuestionHint}
                        action={<Button asChild className="min-h-12"><Link href="/?entry=photo#question-entry" onClick={() => window.dispatchEvent(new Event("focus-photo-entry"))}>{t.student.firstQuestionAction}</Link></Button>} />
                        : <EmptyState variant="student" icon={CalendarCheck} title={t.review.empty} description={t.review.emptyHint} />)}
                    {data.companionEnabled === false && !newcomer && <CompanionInvite onEnabled={retry} />}
                    <StudyRetestCard items={data.studyRetests ?? []} />
                    {!wideLayout && <ReviewLessonCard items={data.items} limit={2} />}
                    {data.tomorrowMinutes > 0 && <p className="text-sm text-muted-foreground">{t.review.tomorrowMinutes.replace("{minutes}", String(Math.ceil(data.tomorrowMinutes)))}</p>}
                    {!!data.backlog?.count && <p className="text-sm text-muted-foreground">{(data.backlog.retests ? t.review.backlogRetests : t.review.backlogCount)
                        .replace("{count}", String(data.backlog.count)).replace("{retests}", String(data.backlog.retests))}</p>}
                </>}
                <TodayTaskStatus />
            </div>
        </div>}
        <div id="week-harvest" className="empty:hidden lg:col-start-2 lg:row-start-2">
            {progress.error && <NetworkNotice onRetry={progress.reload} />}
            <WeekHarvest rewards={beans} progress={rewards} />
        </div>
        {!companion && <div className="space-y-6 empty:hidden lg:col-start-2 lg:row-start-1">
            {wideLayout && data && <ReviewLessonCard items={data.items} limit={3} />}
            {data && data.items.length > 0 && <ReviewQuestionList items={data.items} wide={wide} open={questionsOpen} onOpenChange={setQuestionsOpen} previewLimit={6} />}
        </div>}
        <div className="empty:hidden lg:col-span-2 lg:row-start-3"><TodayEntry key={notebookId || "home"} notebookId={notebookId} notebookName={target?.name} photoEntry={photoEntry} /></div>
    </div>;
}
