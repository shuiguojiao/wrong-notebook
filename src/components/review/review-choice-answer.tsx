"use client";

import { Check } from 'lucide-react';
import { MarkdownRenderer } from '@/components/markdown-renderer';
import { useLanguage } from '@/contexts/LanguageContext';
import type { getReviewChoice } from '@/lib/review-choice';

interface ReviewChoiceAnswerProps {
    id: string;
    choice: NonNullable<ReturnType<typeof getReviewChoice>>;
    value: string;
    disabled: boolean;
    onChange: (value: string) => void;
}

export function ReviewChoiceAnswer({ id, choice, value, disabled, onChange }: ReviewChoiceAnswerProps) {
    const { t } = useLanguage();
    const multiple = choice.kind !== 'single_choice';
    return <fieldset className="grid min-w-0 gap-2" disabled={disabled}>
        <legend className="sr-only">{choice.kind ? t.questionType.names[choice.kind] : t.review.chooseOptions}</legend>
        {choice.options.map(({ content }, index) => {
            const letter = String.fromCharCode(65 + index);
            const selected = value.includes(letter);
            return <label key={letter} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border bg-card px-3 py-2 has-checked:border-primary has-checked:bg-primary/5 has-focus-visible:ring-2 has-focus-visible:ring-ring">
                <input className="sr-only" type={multiple ? 'checkbox' : 'radio'} name={id} value={letter} checked={selected}
                    onChange={() => onChange(!multiple ? letter : selected ? value.replace(letter, '') : [...value, letter].sort().join(''))} />
                <span className={`grid size-8 shrink-0 place-items-center border font-semibold ${multiple ? 'rounded-md' : 'rounded-full'} ${selected ? 'border-primary bg-primary text-primary-foreground' : ''}`}>{letter}</span>
                <MarkdownRenderer content={content} className="min-w-0 [&_p]:mb-0" />
                {selected && <Check className="ml-auto size-4 shrink-0 text-primary" aria-hidden="true" />}
            </label>;
        })}
    </fieldset>;
}
