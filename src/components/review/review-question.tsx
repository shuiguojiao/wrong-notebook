"use client";

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Ellipsis } from 'lucide-react';
import { OriginalReview } from '@/components/review/original-review';
import type { ReviewQuestionState } from '@/components/review/original-review';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { FocusCard } from '@/components/ui/focus-card';
import { useLanguage } from '@/contexts/LanguageContext';
import { confirmDialog } from '@/lib/feedback';
import { deleteReviewDraft, reviewAnswerKey } from '@/lib/review-draft-store';
import { savedReviewOutcome } from '@/lib/review-session';
import type { ReviewOutcome } from '@/lib/review-session';
import type { GeneratedReviewVariant } from '@/lib/hooks/use-review-variants';
import type { PracticeRecordResponse, ReviewSessionItem } from '@/types/api';

interface ReviewQuestionProps {
    item: ReviewSessionItem;
    headerNotice?: ReactNode;
    variant?: GeneratedReviewVariant | null;
    /** 当天草稿的分区；再挑战不保存草稿。 */
    dayKey?: string;
    index: number;
    total: number;
    remainingMinutes?: number;
    brave?: boolean;
    retry?: boolean;
    active: boolean;
    disabled: boolean;
    revision: number;
    onComplete: (outcome: ReviewOutcome) => void;
    onClose: () => void;
    onStateChange: (state: ReviewQuestionState) => void;
}

export function ReviewQuestion({ headerNotice, item, variant, dayKey, index, total, remainingMinutes, brave = false, retry = false, active, disabled, revision, onComplete, onClose, onStateChange }: ReviewQuestionProps) {
    const { t } = useLanguage();
    const [state, setState] = useState<ReviewQuestionState>({ busy: false, submitted: false, dirty: false });
    const [error, setError] = useState(false);
    const [switchedToOriginal, setSwitchedToOriginal] = useState(false);
    const wantsVariant = item.useVariant && !switchedToOriginal && !brave && !retry;
    const shownVariant = wantsVariant ? variant : undefined;
    const generating = wantsVariant && variant === undefined;
    const draftKey = dayKey && !retry ? reviewAnswerKey(dayKey, item.id, !!shownVariant) : undefined;
    // 清除后立即停止保存，避免还没触发的定时保存在离开页面前又写回；撤销结果后恢复保存。
    const draftVersion = `${draftKey}:${revision}`;
    const [discarded, setDiscarded] = useState<string>();
    const discardDraft = () => {
        if (!draftKey) return;
        setDiscarded(draftVersion);
        void deleteReviewDraft(draftKey);
    };
    useEffect(() => { if (active) onStateChange(state); }, [active, state, onStateChange]);
    useEffect(() => {
        if (!active || !state.dirty) return;
        const preventLeave = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
        window.addEventListener('beforeunload', preventLeave);
        return () => window.removeEventListener('beforeunload', preventLeave);
    }, [active, state.dirty]);
    function onSaved(record: PracticeRecordResponse) {
        const outcome = savedReviewOutcome(item.id, record);
        if (outcome) {
            discardDraft();
            onComplete({ ...outcome, ...(retry ? { source: 'review_retry' } : {}) });
        }
        else setError(true);
    }
    async function leave(skip: boolean) {
        if (state.dirty && !await confirmDialog(t.review.discardAnswer, { destructive: true })) return;
        discardDraft();
        if (skip) onComplete({ ...item, result: 'skipped' });
        else onClose();
    }
    async function switchToOriginal() {
        if (state.dirty && !await confirmDialog(t.review.discardAnswer, { destructive: true })) return;
        discardDraft();
        setState({ busy: false, submitted: false, dirty: false });
        setSwitchedToOriginal(true);
    }
    const progress = t.student.reviewProgress.replace('{subject}', brave ? t.rewards.braveSessionTitle : item.subjectName || t.review.subjectUnknown)
        .replace('{current}', String(index + 1)).replace('{total}', String(total));
    const title = remainingMinutes == null ? progress : `${progress} · ${t.student.reviewRemaining.replace('{minutes}', String(remainingMinutes))}`;
    const variantTools = wantsVariant && variant !== null && <div className="flex items-center gap-2">
        <span className="rounded-full bg-secondary px-2 py-1 text-xs text-secondary-foreground">{item.coachRetest ? t.coach.retest : t.review.variantBadge}</span>
        {!state.submitted && <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="size-11" aria-label={t.review.variantMore} disabled={disabled || state.busy}>
                <Ellipsis aria-hidden="true" />
            </Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end"><DropdownMenuItem className="min-h-11" onSelect={() => void switchToOriginal()}>
                {t.review.switchToOriginal}
            </DropdownMenuItem></DropdownMenuContent>
        </DropdownMenu>}
    </div>;
    const counter = t.review.questionCounter.replace('{current}', String(index + 1)).replace('{total}', String(total));
    return <FocusCard headerNotice={headerNotice} className="review-focus-layout" title={counter} titleHint={title} backLabel={t.common.back}
        progress={index / total * 100} closeDisabled={disabled || state.busy}
        onClose={() => { if (!disabled && !state.busy) void leave(false); }}
        headerActions={!retry && !state.submitted && <Button variant="ghost" className="min-h-11" disabled={disabled || state.busy || error}
            onClick={() => void leave(true)}>{t.review.skip}</Button>}>
        {generating ? <>{variantTools}<p role="status" className="py-8 text-center">{t.common.loading}</p></> : <>
            {shownVariant === null && <p role="status" className="mb-3 text-sm text-muted-foreground">{t.review.variantFallback}</p>}
            <OriginalReview draftKey={discarded === draftVersion ? undefined : draftKey} retry={retry} mistakeLesson={item.mistakeLesson} key={shownVariant ? 'variant' : 'original'} active={active} id={item.id} questionTools={variantTools} variant={shownVariant ?? undefined}
                onSaved={onSaved} onStateChange={setState} revision={revision} disabled={disabled} />
        </>}
        {error && <p role="alert" className="text-destructive">{t.review.planMissing}</p>}
    </FocusCard>;
}
