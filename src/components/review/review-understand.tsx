"use client";

import { useId } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLanguage } from '@/contexts/LanguageContext';
import { MISTAKE_CAUSES, MISTAKE_LESSON_MAX_LENGTH } from '@/lib/question/mistake-cause';
import { cn } from '@/lib/utils';
import type { MistakeCause } from '@/lib/question/mistake-cause';

interface ReviewUnderstandProps {
    cause: MistakeCause | null;
    lesson: string;
    previousLesson?: string | null;
    disabled: boolean;
    onCauseChange: (cause: MistakeCause) => void;
    onLessonChange: (lesson: string) => void;
    onSave: () => void;
    onBack?: () => void;
}

const stickerColors = {
    concept: 'border-violet-300 bg-violet-100 text-violet-950 dark:border-violet-700 dark:bg-violet-950 dark:text-violet-100',
    method: 'border-sky-300 bg-sky-100 text-sky-950 dark:border-sky-700 dark:bg-sky-950 dark:text-sky-100',
    reading: 'border-amber-300 bg-amber-100 text-amber-950 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100',
    calculation: 'border-orange-300 bg-orange-100 text-orange-950 dark:border-orange-700 dark:bg-orange-950 dark:text-orange-100',
    memory: 'border-emerald-300 bg-emerald-100 text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100',
};

/** 错答确认只需选一个错因，提醒可留空。 */
export function ReviewUnderstand({ cause, lesson, previousLesson, disabled, onCauseChange, onLessonChange, onSave, onBack }: ReviewUnderstandProps) {
    const { t } = useLanguage();
    const lessonId = useId();
    const hintId = useId();
    return <section aria-label={t.mistakeCause.understand} className="space-y-3">
        <fieldset disabled={disabled} className="min-w-0 space-y-2">
            <legend className="text-sm font-medium">{t.mistakeCause.whereWrong}</legend>
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                {MISTAKE_CAUSES.map(value => <Button key={value} type="button" variant="outline"
                    aria-pressed={cause === value} onClick={() => onCauseChange(value)}
                    className={cn('student-sticker min-h-11 min-w-0 whitespace-normal rounded-full px-2 text-xs sm:flex-1', stickerColors[value],
                        cause === value && 'ring-2 ring-primary ring-offset-2')}>
                    {t.mistakeCause.names[value]}
                </Button>)}
            </div>
        </fieldset>
        <div className="space-y-2">
            <label htmlFor={lessonId} className="block text-sm font-medium">{t.mistakeCause.lessonInput}</label>
            <Input id={lessonId} className="h-11" maxLength={MISTAKE_LESSON_MAX_LENGTH} value={lesson}
                disabled={disabled} onChange={event => onLessonChange(event.target.value)}
                placeholder={previousLesson ? t.mistakeCause.previousLesson.replace('{lesson}', previousLesson) : t.mistakeCause.lessonPlaceholder} />
        </div>
        {!cause && <p id={hintId} className="text-center text-sm text-muted-foreground">{t.mistakeCause.chooseFirst}</p>}
        <Button className="min-h-12 w-full" disabled={disabled || !cause} aria-describedby={!cause ? hintId : undefined}
            onClick={onSave}>{t.student.seeTomorrow}</Button>
        {onBack && <Button variant="link" className="min-h-11" disabled={disabled} onClick={onBack}>{t.common.back}</Button>}
    </section>;
}
