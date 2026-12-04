"use client";

import { useEffect } from 'react';
import { ReviewAssessmentButton } from '@/components/review/review-assessment-button';
import { ReviewActionBar } from '@/components/review/review-action-bar';
import { useLanguage } from '@/contexts/LanguageContext';
import type { PracticeResult } from '@/types/api';

interface ReviewRetryActionsProps {
    suggested: PracticeResult | null;
    disabled: boolean;
    busy: boolean;
    error: string | null;
    onSave: (result: PracticeResult) => Promise<void>;
}

/** 预选 AI 建议，确认即保存；再挑战不收集把握程度和错因。 */
export function ReviewRetryActions({ suggested, disabled, busy, error, onSave }: ReviewRetryActionsProps) {
    const { t } = useLanguage();
    const options = [{ result: 'correct' as const, label: t.review.retryCorrect }, { result: 'wrong' as const, label: t.review.retryWrong }];
    useEffect(() => {
        if (disabled) return;
        const onKeyDown = (event: KeyboardEvent) => {
            const target = event.target instanceof HTMLElement ? event.target : document.activeElement;
            if (event.defaultPrevented || event.repeat || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return;
            if (document.querySelector('[role="dialog"]')) return;
            const option = options[Number(event.key) - 1];
            if (/^[12]$/.test(event.key) && option) { event.preventDefault(); void onSave(option.result); }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    });
    return <ReviewActionBar label={t.student.selfAssessment} busy={busy} className="space-y-3 lg:landscape:border-0 lg:landscape:pb-0">
        <div className="grid grid-cols-2 gap-2">
            {options.map(option => <ReviewAssessmentButton tone={option.result === 'correct' ? 'sure' : 'wrong'} key={option.result} className="min-h-12 whitespace-normal px-2" disabled={disabled}
                aria-pressed={suggested === option.result} variant={suggested === option.result ? 'default' : 'outline'}
                onClick={() => void onSave(option.result)}>{option.label}</ReviewAssessmentButton>)}
        </div>
        {error && <p role="alert" className="text-center text-sm text-destructive">{error}</p>}
    </ReviewActionBar>;
}
