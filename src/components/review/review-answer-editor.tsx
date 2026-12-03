"use client";

import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { AnswerInput } from '@/components/handwriting/answer-input';
import type { AnswerInputMode } from '@/components/handwriting/answer-input';
import { ReviewChoiceAnswer } from '@/components/review/review-choice-answer';
import { useLanguage } from '@/contexts/LanguageContext';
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

export function ReviewAnswerEditor({ item, session, choice, supplement, onSupplement, disabled, error, clearError, onPenActivity, expandedSubmit }: ReviewAnswerEditorProps) {
    const { t } = useLanguage();
    const mode = choice && !supplement && session.answerMode === 'handwriting' ? 'choice' : session.answerMode;
    const choiceLabel = choice?.kind === 'single_choice' ? t.review.chooseOne : t.review.chooseOptions;
    const modeLabels = { choice: choiceLabel, handwriting: t.review.writeAnswer, keyboard: t.review.typing, photo: t.handwriting.photo };
    const id = `review-answer-${item.id}`;
    function changeMode(value: string) {
        if (value === 'choice') {
            onSupplement(false);
            session.setAnswerMode('handwriting');
        } else if (value === 'keyboard' || value === 'photo' || value === 'handwriting') {
            onSupplement(true);
            session.setAnswerMode(value);
        }
    }
    const drafts: Record<AnswerInputMode, boolean> = {
        keyboard: !!session.typedAnswer.trim(), handwriting: !!session.ink.strokes.length, photo: !!session.photos.length,
    };
    // 把选项字母和换行也计入判题与记录接口的 5000 字符限制。
    const maxLength = choice ? 4999 - (choice.kind === 'single_choice' ? 1 : choice.options.length) : 5000;
    const message = error || session.exportError;
    const writing = mode === 'handwriting';
    const modePicker = <select aria-label={t.review.moreAnswerModes} disabled={disabled} value="" onChange={event => changeMode(event.target.value)}
        className={writing ? 'absolute inset-0 h-full w-full cursor-pointer opacity-0' : 'min-h-11 rounded-md border border-border bg-card px-2 text-sm text-card-foreground focus-visible:outline-ring'}>
        <option value="" disabled>{t.common.more}</option>
        {choice && <option value="choice">{choiceLabel}</option>}
        {(['handwriting', 'keyboard', 'photo'] as const).map(key =>
            <option key={key} value={key}>{modeLabels[key]}{drafts[key] ? ' •' : ''}</option>)}
    </select>;
    const heading = <h3 className="font-title text-base font-semibold">{modeLabels[mode]}</h3>;
    const inkHeading = writing && <div className="relative flex min-h-11 items-center gap-1 rounded-md px-1 has-focus-visible:ring-2 has-focus-visible:ring-ring">
        {heading}<ChevronDown className="size-3.5 text-muted-foreground" aria-hidden="true" />{modePicker}
    </div>;
    return <>
        {!writing && <div className="flex shrink-0 items-center justify-between gap-2">{heading}{modePicker}</div>}
        {choice && <ReviewChoiceAnswer id={id} choice={choice} value={session.choiceAnswer} disabled={disabled}
            onChange={value => { session.setChoiceAnswer(value); clearError(); }} />}
        {mode === 'choice' ? message && <p role="alert" className="text-sm text-destructive">{message}</p> :
            <AnswerInput externalModePicker defaultPaper="blank" inkHeading={inkHeading} variant="review" topAction={expandedSubmit} id={id}
                question={{ text: item.questionText || item.ocrText || '', figureSvg: item.figureSvg, figureScale: item.figureScale, figureAlign: item.figureAlign }}
                mode={session.answerMode} onModeChange={session.setAnswerMode} onPenActivity={onPenActivity}
                photos={session.photos} onPhotosChange={value => { session.setPhotos(value); clearError(); }} onPhotoBusyChange={session.setPhotoBusy}
                value={session.typedAnswer} maxLength={maxLength} onChange={value => { session.setUserAnswer(value); clearError(); }}
                history={session.ink} onInkChange={value => { session.setInk(value); clearError(); }}
                readOnly={disabled} error={session.exportError} validationError={error} />}
    </>;
}
