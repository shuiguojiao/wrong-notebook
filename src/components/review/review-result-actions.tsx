"use client";

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ReviewAssessmentButton } from '@/components/review/review-assessment-button';
import { ReviewActionBar } from '@/components/review/review-action-bar';
import { ReviewJumpButton } from '@/components/review/review-jump-button';
import { ReviewUnderstand } from '@/components/review/review-understand';
import { useLanguage } from '@/contexts/LanguageContext';
import { MISTAKE_CAUSES, normalizeMistakeCause } from '@/lib/question/mistake-cause';
import { cn } from '@/lib/utils';
import type { MistakeCause } from '@/lib/question/mistake-cause';
import type { ReviewConfidence } from '@/lib/review-schedule';
import type { PracticeResult } from '@/types/api';

interface ReviewResultActionsProps {
    suggested: PracticeResult | null;
    mistakeCause?: string | null;
    mistakeLesson?: string | null;
    disabled: boolean;
    busy: boolean;
    error: string | null;
    canDispute?: boolean;
    onWrongChange?: (wrong: boolean) => void;
    onSave: (result: PracticeResult, confidence?: ReviewConfidence, cause?: MistakeCause | null, lesson?: string) => Promise<void>;
}

export function ReviewResultActions({ suggested, mistakeCause, mistakeLesson, disabled, busy, error, canDispute = true, onWrongChange, onSave }: ReviewResultActionsProps) {
    const { t } = useLanguage();
    const [disputed, setDisputed] = useState(false);
    const [manualWrong, setManualWrong] = useState(false);
    const [cause, setCause] = useState(() => normalizeMistakeCause(mistakeCause));
    const [lesson, setLesson] = useState('');
    const confirmedCorrect = suggested === 'correct' || disputed;
    const understanding = manualWrong || (suggested === 'wrong' && !disputed);
    const options: { label: string; result: 'correct' | 'wrong'; confidence?: ReviewConfidence; primary?: boolean }[] = confirmedCorrect
        ? [
            { label: t.student.notSureYet, result: 'correct', confidence: 'unsure' },
            { label: t.student.gotItNext, result: 'correct', confidence: 'sure', primary: true },
        ] : [
            { label: t.student.notCorrect, result: 'wrong' },
            { label: t.student.notSureYet, result: 'correct', confidence: 'unsure' },
            { label: t.student.gotIt, result: 'correct', confidence: 'sure' },
        ];
    const choose = (option: typeof options[number]) => {
        if (option.result === 'wrong') {
            setManualWrong(true);
            onWrongChange?.(true);
        } else void onSave(option.result, option.confidence);
    };
    const saveWrong = () => {
        if (cause && !disabled) void onSave('wrong', undefined, cause, lesson);
    };

    useEffect(() => {
        if (disabled) return;
        const onKeyDown = (event: KeyboardEvent) => {
            const target = event.target instanceof HTMLElement ? event.target : document.activeElement;
            if (event.defaultPrevented || event.repeat || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
            if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]')) return;
            if (document.querySelector('[role="dialog"]')) return;
            if (understanding) {
                if (event.key === 'Enter') { event.preventDefault(); saveWrong(); }
                else if (/^[1-5]$/.test(event.key)) {
                    event.preventDefault();
                    setCause(MISTAKE_CAUSES[Number(event.key) - 1]);
                }
            } else if (/^[1-3]$/.test(event.key)) {
                const option = options[Number(event.key) - 1];
                if (option) { event.preventDefault(); choose(option); }
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    });

    return <ReviewActionBar label={t.student.selfAssessment} busy={busy} inline={understanding}
        className="space-y-3 lg:landscape:border-0 lg:landscape:pb-0">
        {understanding && <ReviewJumpButton />}
        {understanding ? <ReviewUnderstand cause={cause} lesson={lesson} previousLesson={mistakeLesson}
            disabled={disabled} onCauseChange={setCause} onLessonChange={setLesson} onSave={saveWrong}
            onBack={manualWrong ? () => { setManualWrong(false); onWrongChange?.(false); } : undefined} /> : <>
            <p className="text-center text-sm text-muted-foreground">{t.student.selfAssessment}</p>
            <div className={cn('grid gap-2', options.length === 2 ? 'grid-cols-2' : 'grid-cols-3')}>
                {options.map(option => <ReviewAssessmentButton key={option.label}
                    tone={option.result === 'wrong' ? 'wrong' : option.confidence === 'unsure' ? 'unsure' : 'sure'}
                    className={cn('min-h-12 whitespace-normal px-2 text-xs sm:text-sm', suggested === null && 'hover:bg-background hover:text-foreground hover:border-foreground/30 dark:bg-background dark:hover:bg-background')}
                    variant={option.primary ? 'default' : 'outline'} disabled={disabled}
                    onClick={() => choose(option)}>{option.label}</ReviewAssessmentButton>)}
            </div>
        </>}
        {canDispute && suggested === 'wrong' && !disputed && <Button variant="link" className="min-h-11" disabled={disabled}
            onClick={() => { setDisputed(true); setManualWrong(false); onWrongChange?.(false); }}>{t.student.disputeGrade}</Button>}
        {error && <p role="alert" className="text-center text-sm text-destructive">{error}</p>}
    </ReviewActionBar>;
}
