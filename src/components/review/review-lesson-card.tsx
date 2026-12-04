"use client";

import { PaperCard } from '@/components/student/paper-card';
import { useLanguage } from '@/contexts/LanguageContext';
import type { ReviewSessionItem } from '@/types/api';

interface ReviewLessonCardProps {
    items: ReviewSessionItem[];
    limit: 2 | 3;
}

/** 只读提醒保留队列顺序和学生原文，不提供题目跳转。 */
export function ReviewLessonCard({ items, limit }: ReviewLessonCardProps) {
    const { t } = useLanguage();
    const lessons = items.filter(item => item.mistakeLesson?.trim()).slice(0, limit);
    if (!lessons.length) return null;
    return <PaperCard>
        <section className="space-y-3" aria-label={t.student.beforeReview}>
            <h2 className="font-title text-xl">{t.student.beforeReview}</h2>
            <ul className="space-y-3">
                {lessons.map(item => <li key={item.id} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate" title={item.mistakeLesson ?? undefined}>{item.mistakeLesson}</span>
                    <span className="shrink-0 text-sm text-muted-foreground">{item.subjectName || t.review.subjectUnknown}</span>
                </li>)}
            </ul>
        </section>
    </PaperCard>;
}
