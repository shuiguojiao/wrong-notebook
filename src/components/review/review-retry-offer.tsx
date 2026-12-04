"use client";

import { ReviewQuestionPreview } from '@/components/review/review-question-preview';
import { PaperCard } from '@/components/student/paper-card';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import type { ReviewSessionItem } from '@/types/api';

interface ReviewRetryOfferProps {
    items: ReviewSessionItem[];
    disabled?: boolean;
    onStart: () => void;
    onFinish: () => void;
}

export function ReviewRetryOffer({ items, disabled, onStart, onFinish }: ReviewRetryOfferProps) {
    const { t } = useLanguage();
    return <section className="mx-auto max-w-2xl space-y-6 pb-20" aria-labelledby="review-retry-title">
        <h1 id="review-retry-title" className="font-title text-2xl font-bold">{t.review.retryOffer.replace('{count}', String(items.length))}</h1>
        <PaperCard><ol className="divide-y">
            {items.map((item, index) => <li key={item.id} className="space-y-2 py-3">
                <ReviewQuestionPreview item={item} fallback={t.review.questionNumber.replace('{number}', String(index + 1))} />
                {item.mistakeLesson?.trim() && <p className="break-words text-sm text-muted-foreground">{t.review.retryReminder.replace('{lesson}', () => item.mistakeLesson!.trim())}</p>}
            </li>)}
        </ol></PaperCard>
        <div className="flex flex-col gap-3 sm:flex-row">
            <Button className="min-h-12 whitespace-normal sm:flex-1" disabled={disabled} onClick={onStart}>{t.review.retryStart.replace('{count}', String(items.length))}</Button>
            <Button variant="ghost" className="min-h-12" disabled={disabled} onClick={onFinish}>{t.review.retrySkip}</Button>
        </div>
    </section>;
}
