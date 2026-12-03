"use client";

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Camera, ChevronDown, History, Keyboard, PencilLine } from 'lucide-react';
import { AnswerInput } from '@/components/handwriting/answer-input';
import type { AnswerInputMode } from '@/components/handwriting/answer-input';
import { ReviewChoiceAnswer } from '@/components/review/review-choice-answer';
import { Button } from '@/components/ui/button';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { useLanguage } from '@/contexts/LanguageContext';
import { rememberAnswerMode } from '@/lib/review-answer-mode';
import type { useOriginalReview } from '@/lib/hooks/use-original-review';
import type { getReviewChoice } from '@/lib/review-choice';
import type { ErrorItem } from '@/types/api';

interface ReviewAnswerEditorProps {
    item: ErrorItem;
    session: ReturnType<typeof useOriginalReview>;
    choice: ReturnType<typeof getReviewChoice>;
    supplement: boolean;
    onSupplement: (value: boolean) => void;
    disabled: boolean;
    error: string | null;
    clearError: () => void;
    onPenActivity: (down: boolean) => void;
    expandedSubmit: ReactNode;
}

const MODES = ['handwriting', 'keyboard', 'photo'] as const;
const TAB_IDS: Record<AnswerInputMode, string> = { handwriting: 'ink', keyboard: 'typing', photo: 'photo' };

/**
 * 今日复习作答区：非选择题默认手写，手写 / 打字 / 拍照常驻在答题卡左上，一次点按切换且各自保留内容。
 * 选择题直接点选，过程默认收起。
 */
export function ReviewAnswerEditor({ item, session, choice, supplement, onSupplement, disabled, error, clearError, onPenActivity, expandedSubmit }: ReviewAnswerEditorProps) {
    const { t } = useLanguage();
    const [hintClosed, setHintClosed] = useState(false);
    const refocus = useRef(false);
    const id = `review-answer-${item.id}`;
    const mode = session.answerMode;
    const writing = mode === 'handwriting';
    const labels: Record<AnswerInputMode, string> = { handwriting: t.handwriting.handwriting, keyboard: t.review.typing, photo: t.handwriting.photo };
    const drafts: Record<AnswerInputMode, boolean> = {
        keyboard: !!session.typedAnswer.trim(), handwriting: !!session.ink.strokes.length, photo: !!session.photos.length,
    };
    const others = MODES.filter(key => key !== mode && drafts[key]).map(key => labels[key]);
    // 换方式时标签条会在手写工具栏和独立一行之间移动，用键盘切换时把焦点还给当前标签。
    useEffect(() => {
        if (!refocus.current) return;
        refocus.current = false;
        document.getElementById(`${id}-${TAB_IDS[mode]}-tab`)?.focus();
    }, [id, mode]);
    function changeMode(value: AnswerInputMode) {
        refocus.current = !!document.activeElement?.closest('[role="tablist"]');
        setHintClosed(true);
        rememberAnswerMode(item.subjectId, value);
        session.setAnswerMode(value);
    }
    // 把选项字母和换行也计入判题与记录接口的 5000 字符限制。
    const maxLength = choice ? 4999 - (choice.kind === 'single_choice' ? 1 : choice.options.length) : 5000;
    const message = error || session.exportError;
    const tabs = <SegmentedControl size="compact" className="review-mode-tabs" aria-label={t.handwriting.inputMode} value={mode} onChange={changeMode}
        options={MODES.map(key => ({
            value: key, id: `${id}-${TAB_IDS[key]}-tab`, panelId: `${id}-${TAB_IDS[key]}-panel`,
            icon: key === 'handwriting' ? PencilLine : key === 'keyboard' ? Keyboard : Camera,
            label: <>{labels[key]}{drafts[key] && key !== mode && <span aria-hidden="true" className="review-draft-dot" />}</>,
        }))} />;
    const remembered = !choice && session.modeRemembered && mode === 'keyboard' && !hintClosed && <div className="review-mode-hint" role="status">
        <History className="size-4 shrink-0" aria-hidden="true" />
        <span className="flex-1">{t.review.rememberedTyping}</span>
        <Button type="button" variant="outline" size="sm" className="min-h-9" disabled={disabled} onClick={() => changeMode('handwriting')}>{t.review.backToHandwriting}</Button>
    </div>;
    const input = <AnswerInput externalModePicker defaultPaper="blank" inkHeading={writing ? tabs : <></>} variant="review" topAction={expandedSubmit} id={id}
        question={{ text: item.questionText || item.ocrText || '', figureSvg: item.figureSvg, figureScale: item.figureScale, figureAlign: item.figureAlign }}
        mode={mode} onModeChange={changeMode} onPenActivity={onPenActivity}
        photos={session.photos} onPhotosChange={value => { session.setPhotos(value); clearError(); }} onPhotoBusyChange={session.setPhotoBusy}
        value={session.typedAnswer} maxLength={maxLength} onChange={value => { session.setUserAnswer(value); clearError(); }}
        history={session.ink} onInkChange={value => { session.setInk(value); clearError(); }}
        readOnly={disabled} error={session.exportError} validationError={error} />;
    const answerArea = <>
        {!writing && <div className="flex shrink-0 flex-wrap items-center gap-2">{tabs}</div>}
        {remembered}
        {input}
        {others.length > 0 && <p className="review-other-drafts">{t.review.otherDrafts.replace('{modes}', others.join(' / '))}</p>}
    </>;
    if (!choice) return answerArea;
    const hasDrafts = MODES.some(key => drafts[key]);
    return <>
        <h3 className="font-title text-base font-semibold">{choice.kind === 'single_choice' ? t.review.chooseOne : t.review.chooseOptions}</h3>
        <ReviewChoiceAnswer id={id} choice={choice} value={session.choiceAnswer} disabled={disabled}
            onChange={value => { session.setChoiceAnswer(value); clearError(); }} />
        <button type="button" className="review-process-toggle" aria-expanded={supplement} aria-controls={`${id}-process`} disabled={disabled}
            onClick={() => onSupplement(!supplement)}>
            <PencilLine className="size-4" aria-hidden="true" />{t.review.writeProcess}
            {hasDrafts && !supplement && <span aria-hidden="true" className="review-draft-dot" />}
            <ChevronDown className="size-4 transition-transform data-[open=true]:rotate-180 motion-reduce:transition-none" data-open={supplement} aria-hidden="true" />
        </button>
        {supplement ? <div id={`${id}-process`} className="flex min-h-0 flex-1 flex-col gap-3">{answerArea}</div>
            : message && <p role="alert" className="text-sm text-destructive">{message}</p>}
    </>;
}
