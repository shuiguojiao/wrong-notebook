"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { ReviewQuestionState } from '@/components/review/original-review';
import { ReviewQuestion } from '@/components/review/review-question';
import { RewardFeedback } from '@/components/review/reward-feedback';
import { ReviewRetryOffer } from '@/components/review/review-retry-offer';
import { ReviewSummary } from '@/components/review/review-summary';
import { Button } from '@/components/ui/button';
import { useReleaseFocusShell } from '@/contexts/FocusShellContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiClient } from '@/lib/api-client';
import { confirmDialog } from '@/lib/feedback';
import { useStatsData } from '@/lib/hooks/use-stats-data';
import { useNextReviewLabel } from '@/lib/hooks/use-next-review-label';
import { useReviewSession } from '@/lib/hooks/use-review-session';
import { useReviewVariants } from '@/lib/hooks/use-review-variants';
import { usePageTitle } from '@/lib/page-title';
import { reviewVariantsKey, writeReviewDraft } from '@/lib/review-draft-store';
import type { ReviewMode, ReviewOutcome } from '@/lib/review-session';
import type { UserProfile } from '@/types/api';

interface ReviewSessionProps { initialSubjectId: string; initialMode?: ReviewMode; itemId?: string }

export function ReviewSession({ initialSubjectId, initialMode = 'today', itemId }: ReviewSessionProps) {
    const { t } = useLanguage();
    const nextReviewLabel = useNextReviewLabel();
    const preferences = useStatsData<UserProfile>('/api/user');
    const rewardsEnabled = !!preferences.data && preferences.data.rewardsEnabled !== false;
    usePageTitle(initialMode === 'brave' && rewardsEnabled ? t.rewards.braveSessionTitle : t.review.sessionTitle);
    const session = useReviewSession();
    const questionHref = initialMode === 'single' && itemId ? `/error-items/${encodeURIComponent(itemId)}` : undefined;
    const variants = useReviewVariants(session.items, session.completed, session.savedVariants);
    const { dayKey } = session;
    useEffect(() => {
        const ready = [...variants ?? []].flatMap(([id, variant]) => variant ? [[id, variant] as const] : []);
        if (dayKey && ready.length) void writeReviewDraft(reviewVariantsKey(dayKey), Object.fromEntries(ready));
    }, [dayKey, variants]);
    useReleaseFocusShell(session.items?.length === 0 || (!session.items && !!session.error));
    const router = useRouter();
    const started = useRef(false);
    const undoLock = useRef(false);
    const [state, setState] = useState<ReviewQuestionState>({ busy: false, submitted: false, dirty: false });
    const [notice, setNotice] = useState<ReviewOutcome | null>(null);
    const [undoing, setUndoing] = useState(false);
    const [undoError, setUndoError] = useState(false);
    const [revisions, setRevisions] = useState<Record<string, number>>({});
    useEffect(() => {
        if (started.current) return;
        started.current = true;
        const query = new URLSearchParams(window.location.search);
        query.delete('autostart');
        router.replace(`/review/session${query.size ? `?${query}` : ''}`, { scroll: false });
        void session.start(initialSubjectId, initialMode, itemId);
    }, [router, session, initialSubjectId, initialMode, itemId]);
    useEffect(() => {
        if (!notice || undoing) return;
        const timer = window.setTimeout(() => setNotice(null), 5000);
        return () => window.clearTimeout(timer);
    }, [notice, undoing]);
    function complete(outcome: ReviewOutcome) {
        if (undoLock.current) return;
        if (outcome.source === 'review_retry') session.completeRetry(outcome);
        else session.complete(outcome);
        if (outcome.recordId) setNotice(outcome);
        setUndoError(false);
        window.scrollTo({ top: 0, behavior: 'instant' });
    }
    const close = useCallback(() => {
        if (session.retryActive) { session.finishRetry(); return; }
        session.forget();
        if (questionHref) { router.push(questionHref); return; }
        sessionStorage.setItem('review-completed', String(session.correct + session.wrong));
        router.push('/');
    }, [router, session, questionHref]);
    const current = session.retryActive ? session.retryCurrent : session.current;
    async function undo() {
        if (!notice?.recordId || undoLock.current || (current && state.busy)) return;
        undoLock.current = true;
        setUndoing(true);
        try {
            if (current && state.dirty && !await confirmDialog(t.review.discardAnswer, { destructive: true })) return;
            await apiClient.delete(`/api/review/undo?${new URLSearchParams({ recordId: notice.recordId })}`);
            session.undo(notice.id, notice.source === 'review_retry');
            setRevisions(previous => ({ ...previous, [`${notice.source === 'review_retry' ? 'retry:' : ''}${notice.id}`]: (previous[`${notice.source === 'review_retry' ? 'retry:' : ''}${notice.id}`] ?? 0) + 1 }));
            setNotice(null);
            setUndoError(false);
            window.scrollTo({ top: 0, behavior: 'instant' });
        } catch { setUndoError(true); }
        finally { undoLock.current = false; setUndoing(false); }
    }
    const nextOn = (value: string | null) => value ? ` · ${nextReviewLabel(value)}` : '';
    const undoNotice = notice ? <aside role="status" className="review-undo-notice review-undo-notice-top flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3 shadow-lg">
            <div><span>{notice.result === 'correct' ? t.review.recordedCorrect : t.review.recordedWrong}{notice.source !== 'review_retry' && nextOn(notice.nextReviewAt)}</span>
                <RewardFeedback entries={notice.rewards} result={notice.result} enabled={rewardsEnabled} /></div>
            <Button variant="link" aria-label={t.review.undoResult} className="min-h-11" disabled={undoing || (!!current && state.busy)} onClick={() => void undo()}>{t.review.undo}</Button>
            {undoError && <p role="alert" className="w-full text-sm text-destructive">{t.review.undoFailed}</p>}
        </aside> : null;
    const remainingItems = session.items?.slice(session.completed) ?? [];
    const hasEstimates = remainingItems.every(entry => typeof entry.estimatedSec === 'number' && Number.isFinite(entry.estimatedSec) && entry.estimatedSec > 0);
    const remainingMinutes = hasEstimates && remainingItems.length
        ? Math.ceil(remainingItems.reduce((sum, entry) => sum + (entry.estimatedSec ?? 0), 0) / 60) : undefined;
    return <div className="review-session-layout space-y-4">
        {!session.items && <div className="space-y-4 py-6">
            {session.error ? <><p role="alert">{session.error}</p><Button onClick={() => session.start(initialSubjectId, initialMode, itemId)}>{t.review.retry}</Button></>
                : <p role="status">{t.common.loading}</p>}
            <Button asChild variant="ghost"><Link href={questionHref ?? '/'}>{questionHref ? t.review.backToQuestion : t.review.backHome}</Link></Button>
        </div>}
        {session.items?.length === 0 && <div className="space-y-4 py-6"><p>{questionHref ? t.review.itemReviewedToday : t.review.empty}</p><Button asChild><Link href={questionHref ?? '/'}>{questionHref ? t.review.backToQuestion : initialMode === 'brave' ? t.history.backToToday : t.review.backHome}</Link></Button></div>}
        {/* 已访问的题保持挂载，使撤销可恢复原判题界面；不加载尚未访问的题。 */}
        {!session.retryStarted && session.items?.slice(0, session.completed + 1).map((item, index) => <div key={`${session.generation}:${item.id}`} data-review-question={item.id} hidden={session.current?.id !== item.id}>
            <ReviewQuestion item={item} index={index} total={session.total}
                headerNotice={session.current?.id === item.id ? undoNotice : null}
                variant={variants?.get(item.id)} dayKey={dayKey}
                brave={session.mode === 'brave' && rewardsEnabled}
                remainingMinutes={remainingMinutes}
                active={session.current?.id === item.id}
                revision={revisions[item.id] ?? 0} disabled={undoing} onComplete={complete} onClose={close} onStateChange={setState} />
        </div>)}
        {session.retryItems.slice(0, session.retryCompleted + 1).map((item, index) => <div key={`${session.generation}:retry:${item.id}`} data-review-question={item.id} hidden={!session.retryActive || session.retryCurrent?.id !== item.id}>
            <ReviewQuestion item={item} index={index} total={session.retryItems.length} retry
                headerNotice={session.retryActive && session.retryCurrent?.id === item.id ? undoNotice : null}
                active={session.retryActive && session.retryCurrent?.id === item.id}
                revision={revisions[`retry:${item.id}`] ?? 0} disabled={undoing} onComplete={complete} onClose={close} onStateChange={setState} />
        </div>)}
        {!current && undoNotice}
        {session.retryOffer && <ReviewRetryOffer items={session.retryQueue} disabled={undoing}
            onStart={() => { setNotice(null); session.startRetry(); }} onFinish={session.finishRetry} />}
        {session.error && !!session.items && <p role="alert">{session.error}</p>}
        {!!session.items?.length && !session.current && !session.retryOffer && !session.retryActive && <ReviewSummary questionHref={questionHref} retryOutcomes={session.retryStarted ? session.retryOutcomes : undefined} startedAt={session.startedAt} rewardsEnabled={rewardsEnabled} progress={session.progress} mode={session.mode} completionDate={session.completionDate} remainingToday={session.remainingToday} onToday={() => { setNotice(null); setState({ busy: false, submitted: false, dirty: false }); void session.start('', 'today'); }} items={session.items} outcomes={session.outcomes} onExtra={() => { setNotice(null); setState({ busy: false, submitted: false, dirty: false }); void session.start(initialSubjectId, 'extra'); }} loading={session.loading} />}

    </div>;
}
