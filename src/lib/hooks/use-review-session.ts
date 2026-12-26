"use client";

import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSessionProgress } from '@/lib/hooks/use-session-progress';
import { apiClient } from '@/lib/api-client';
import { getApiErrorMessage } from '@/lib/error-message';
import { deleteReviewDraft, purgeReviewDrafts, readReviewDraft, reviewSessionKey, reviewVariantsKey, writeReviewDraft } from '@/lib/review-draft-store';
import type { StoredReviewSession, StoredReviewVariants } from '@/lib/review-draft-store';
import { completeReview, createReviewRetryQueue, createReviewSnapshot, getReviewProgress } from '@/lib/review-session';
import type { ReviewMode, ReviewOutcome } from '@/lib/review-session';
import type { ReviewQueueResponse, ReviewSessionItem } from '@/types/api';

/** 开始时只请求一次快照，保存及跳过都仅推进这份固定队列。 */
export function useReviewSession() {
    const { t } = useLanguage();
    const [items, setItems] = useState<ReviewSessionItem[] | null>(null);
    const [startedAt, setStartedAt] = useState<string>();
    const startLock = useRef(false);
    const [mode, setMode] = useState<ReviewMode>('today');
    const [subject, setSubject] = useState('');
    const [savedVariants, setSavedVariants] = useState<StoredReviewVariants>();
    const [coversToday, setCoversToday] = useState(false);
    const [dayKey, setDayKey] = useState<string>();
    const [verified, setVerified] = useState<{ outcomes: ReviewOutcome[]; date: string } | null>(null);
    const [remaining, setRemaining] = useState<{ outcomes: ReviewOutcome[]; count: number } | null>(null);
    const [generation, setGeneration] = useState(0);
    const [retryPhase, setRetryPhase] = useState<'pending' | 'active' | 'done'>('pending');
    const [retryItems, setRetryItems] = useState<ReviewSessionItem[]>([]);
    const [retryOutcomes, setRetryOutcomes] = useState<ReviewOutcome[]>([]);
    const [outcomes, setOutcomes] = useState<ReviewOutcome[]>([]);
    const progressData = useSessionProgress(outcomes, !!items?.length && outcomes.length === items.length);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    async function start(subjectId: string, mode: ReviewMode = 'today', itemId?: string) {
        if (startLock.current) return;
        startLock.current = true;
        const started = new Date().toISOString();
        setLoading(true);
        setError(null);
        try {
            const query = new URLSearchParams({ format: 'ids', mode });
            if (subjectId) query.set('subjectId', subjectId);
            if (itemId) query.set('itemId', itemId);
            const [data, allToday] = await Promise.all([
                apiClient.get<Pick<ReviewQueueResponse, 'items'> & Partial<ReviewQueueResponse>>(`/api/review/due?${query}`),
                subjectId && mode === 'today'
                    ? apiClient.get<ReviewQueueResponse>('/api/review/due?format=overview').catch(() => null)
                    : Promise.resolve(null),
                progressData.capture(),
            ]);
            // 刷新、误关或系统回收页面后，接着做同一天同一入口没做完的那一组。
            const dayKey = data.dayKey;
            if (dayKey) void purgeReviewDrafts(dayKey);
            const stored = dayKey && mode !== 'single' ? await readReviewDraft<StoredReviewSession>(reviewSessionKey(dayKey)) : undefined;
            const resumed = stored && stored.mode === mode && stored.subjectId === subjectId && stored.outcomes.length < stored.items.length ? stored : undefined;
            setSavedVariants(resumed && dayKey ? await readReviewDraft<StoredReviewVariants>(reviewVariantsKey(dayKey)) : undefined);
            setSubject(subjectId);
            setStartedAt(resumed?.startedAt ?? started);
            setGeneration(value => value + 1);
            const snapshot = resumed?.items ?? createReviewSnapshot(data.items, mode);
            setItems(snapshot);
            // 单科可能扣光全局额度，不能只看结束后的空队列就宣称其他科也已完成。
            const todayQueue = subjectId ? allToday : data;
            setCoversToday(!!todayQueue && todayQueue.dayKey === data.dayKey
                && todayQueue.items.every(item => snapshot.some(entry => entry.id === item.id)));
            setMode(mode);
            setDayKey(data.dayKey);
            setVerified(null);
            setRemaining(null);
            setOutcomes(resumed?.outcomes ?? []);
            setRetryPhase('pending');
            setRetryItems([]);
            setRetryOutcomes([]);
        } catch (err) {
            setError(getApiErrorMessage(err) || t.review.loadFailed);
        } finally {
            startLock.current = false;
            setLoading(false);
        }
    }
    useEffect(() => {
        // 单题复习不占用这份存档，今天没做完的那一组仍可接着做。
        if (mode === 'single' || !dayKey || !items?.length) return;
        const key = reviewSessionKey(dayKey);
        if (outcomes.length < items.length) void writeReviewDraft(key, { mode, subjectId: subject, items, outcomes, startedAt });
        else void deleteReviewDraft(key);
    }, [dayKey, items, mode, outcomes, startedAt, subject]);
    /** 主动返回时结束本组，下次按最新队列开始；意外离开则保留。 */
    function forget() {
        if (dayKey && mode !== 'single') void deleteReviewDraft(reviewSessionKey(dayKey));
    }
    // 整组结束后只核对一次全科剩余量；有跳过仍取数，但不能盖完成章。
    // 撤销、换组或跨日使旧核对结果失效。
    useEffect(() => {
        if (loading || mode !== 'today' || !dayKey || !items?.length || outcomes.length !== items.length) return;
        let cancelled = false;
        apiClient.get<ReviewQueueResponse>('/api/review/due?format=overview').then(data => {
            if (cancelled || data.dayKey !== dayKey) return;
            setRemaining({ outcomes, count: data.items.length });
            if (coversToday && !outcomes.some(outcome => outcome.result === 'skipped') && data.items.length === 0 && data.todayReviewed > 0)
                setVerified({ outcomes, date: dayKey.slice(dayKey.lastIndexOf(':') + 1) });
        }).catch(() => {
            // 核对失败时保留本次已保存的小结，不宣称当天任务已清空。
        });
        return () => { cancelled = true; };
    }, [coversToday, dayKey, items, loading, mode, outcomes]);
    function complete(outcome: ReviewOutcome) {
        setOutcomes(previous => completeReview(items ?? [], previous, outcome));
    }
    function undo(id: string, retry = false) {
        if (retry) {
            setRetryOutcomes(previous => previous.at(-1)?.id === id ? previous.slice(0, -1) : previous);
            setRetryPhase('active');
            return;
        }
        setRetryPhase('pending');
        setOutcomes(previous => {
            const index = previous.findIndex(outcome => outcome.id === id);
            // 跳过没有落库；撤销最近一次保存时，同时回退之后的跳过进度。
            return index >= 0 && previous.slice(index + 1).every(outcome => outcome.result === 'skipped')
                ? previous.slice(0, index) : previous;
        });
    }
    const retryQueue = createReviewRetryQueue(items ?? [], outcomes, mode);
    const retryProgress = getReviewProgress(retryItems, retryOutcomes);
    function startRetry() {
        setRetryItems(retryQueue);
        setRetryOutcomes([]);
        setRetryPhase('active');
    }
    function completeRetry(outcome: ReviewOutcome) {
        setRetryOutcomes(previous => completeReview(retryItems, previous, outcome));
    }
    return { retryOffer: retryPhase === 'pending' && retryQueue.length > 0, retryQueue, retryItems, retryOutcomes,
        retryStarted: retryPhase !== 'pending' && retryItems.length > 0,
        retryActive: retryPhase === 'active' && !!retryProgress.current, retryCurrent: retryProgress.current,
        retryCompleted: retryProgress.completed, startRetry, completeRetry, finishRetry: () => setRetryPhase('done'),
        remainingToday: !loading && remaining?.outcomes === outcomes ? remaining.count : undefined,
        dayKey, savedVariants, forget, startedAt, progress: progressData.progress, mode, completionDate: !loading && verified?.outcomes === outcomes ? verified.date : undefined, generation, undo, items, outcomes, loading, error, start, complete, ...getReviewProgress(items ?? [], outcomes) };
}
