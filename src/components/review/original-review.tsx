"use client";

import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { PencilLine } from 'lucide-react';
import { AnswerSubmitButton } from '@/components/handwriting/answer-submit-button';
import { SubmitUndoNotice } from '@/components/handwriting/submit-undo-notice';
import { ReviewAnswerEditor } from '@/components/review/review-answer-editor';
import { MobileAnswerDrawer } from '@/components/review/mobile-answer-drawer';
import { ReviewActionBar } from '@/components/review/review-action-bar';
import { ReviewGraded } from '@/components/review/review-graded';
import { ReviewPrompt } from '@/components/review/review-prompt';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useReleaseFocusShell } from '@/contexts/FocusShellContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { getReviewChoice } from '@/lib/review-choice';
import { useInkGuard } from '@/lib/hooks/use-ink-guard';
import { useOriginalReview } from '@/lib/hooks/use-original-review';
import type { GeneratedReviewVariant } from '@/lib/hooks/use-review-variants';
import type { PracticeRecordResponse } from '@/types/api';

export interface ReviewQuestionState { busy: boolean; submitted: boolean; dirty: boolean }
interface OriginalReviewProps {
    questionTools?: ReactNode;
    /** 本题草稿的存储键；不传时不保存。 */
    draftKey?: string;
    retry?: boolean;
    mistakeLesson?: string | null;
    id: string;
    variant?: GeneratedReviewVariant;
    onSaved: (record: PracticeRecordResponse) => void;
    onStateChange?: (state: ReviewQuestionState) => void;
    revision?: number;
    disabled?: boolean;
    active?: boolean;
}

/** 卡片内原地切换作答与对照；提交撤回保留草稿，自评确认后才保存记录。 */
export function OriginalReview({ id, questionTools, variant, draftKey, retry = false, mistakeLesson, onSaved, onStateChange, revision = 0, disabled = false, active = true }: OriginalReviewProps) {
    const { t } = useLanguage();
    const session = useOriginalReview(id, active, variant, retry, draftKey);
    const guard = useInkGuard();
    useReleaseFocusShell(active && !session.item && !!session.error);
    const [saving, setSaving] = useState(false);
    const [emptyAnswer, setEmptyAnswer] = useState(false);
    const [supplement, setSupplement] = useState(false);
    const text = session.item?.questionText || session.item?.ocrText || '';
    const questionType = session.item?.questionType;
    const choice = useMemo(() => getReviewChoice(text, questionType), [text, questionType]);
    const answerError = emptyAnswer ? (choice ? t.review.chooseFirst : t.review.answerFirst) : null;
    // 后台判题不阻塞关闭和确认，只有处理作答图片和保存记录时算忙碌。
    const busy = session.exporting || session.photoBusy || saving;
    const dirty = !!(session.userAnswer.trim() || session.notes.trim() || session.ink.strokes.length || session.photos.length || session.gaveUp);
    useEffect(() => { onStateChange?.({ busy, submitted: session.submitted, dirty }); }, [busy, session.submitted, dirty, onStateChange]);
    function submit() {
        if (!active || disabled || busy || session.submitted) return;
        if (!session.userAnswer.trim() && !session.ink.strokes.length && !session.photos.length) { setEmptyAnswer(true); return; }
        setEmptyAnswer(false);
        void session.submit();
    }
    useEffect(() => {
        if (!active || disabled || busy || session.submitted) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.isComposing || event.repeat || event.defaultPrevented) return;
            if (document.querySelector('[role="dialog"]')) return;
            event.preventDefault();
            submit();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    });
    const submitButton = () => <AnswerSubmitButton guard={guard} onSubmit={submit}
        disabled={disabled || busy} label={session.exporting ? t.common.loading : t.review.checkResponse} />;
    const { item } = session;
    if (!item) return <div role={session.error ? 'alert' : 'status'} className="space-y-3 py-8 text-center">
        <p>{session.error || t.common.loading}</p>
        {session.error && <Button variant="outline" onClick={session.retry}>{t.review.retry}</Button>}
    </div>;
    return <div className="review-answer-layout" data-answering={!session.submitted}>
        <ReviewPrompt retry={retry} mistakeLesson={mistakeLesson} questionTools={questionTools} stem={choice && !session.submitted ? [choice.stem, choice.after].filter(Boolean).join('\n\n') : undefined} item={item} submitted={session.submitted} original={variant ? session.originalItem : null} />
        {session.submitted ? <ReviewGraded retry={retry} id={id} session={session} revision={revision} active={active}
            disabled={disabled || saving} onSaved={onSaved} onBusyChange={value => { if (value) session.dismissSubmitUndo(); setSaving(value); }} /> : <MobileAnswerDrawer id={`review-answer-${id}`} error={answerError || session.exportError} footer={
            <ReviewActionBar className="review-answer-action">
                <Button type="button" variant="outline" className="min-h-11 shrink-0" disabled={disabled || busy}
                    onPointerDown={guard.onPointerDown} onClick={event => {
                        guard.onClick(event);
                        if (event.defaultPrevented || !active) return;
                        setEmptyAnswer(false);
                        void session.giveUp();
                    }}>{t.review.dontKnow}</Button>
                {submitButton()}
            </ReviewActionBar>}>
            <div className="flex min-h-0 flex-1 flex-col gap-3">
                <ReviewAnswerEditor item={item} session={session} choice={choice} supplement={supplement} onSupplement={setSupplement}
                    disabled={disabled || busy} error={answerError} clearError={() => setEmptyAnswer(false)}
                    onPenActivity={guard.onPenActivity} expandedSubmit={submitButton()} />
                {/* 选择题的过程写在“写过程”里，不再另给思路框。 */}
                {!choice && <details>
                    <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 text-sm text-muted-foreground [&::-webkit-details-marker]:hidden">
                        <PencilLine className="size-4" aria-hidden="true" />{t.review.writeNotes}
                    </summary>
                    <label className="sr-only" htmlFor={`review-notes-${id}`}>{t.review.notes}</label>
                    <Textarea id={`review-notes-${id}`} value={session.notes} onChange={event => session.setNotes(event.target.value)}
                        maxLength={20000} disabled={disabled || session.exporting} rows={3} />
                </details>}
            </div>
        </MobileAnswerDrawer>}
        {active && session.canUndoSubmit && !saving && <SubmitUndoNotice onUndo={session.undoSubmit} />}
    </div>;
}
