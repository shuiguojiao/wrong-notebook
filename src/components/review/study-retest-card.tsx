"use client";

import Link from 'next/link';
import { BookOpenCheck, ChevronRight } from 'lucide-react';
import { NoteCard } from '@/components/student/note-card';
import { useLanguage } from '@/contexts/LanguageContext';
import { studyLink } from '@/lib/coach-study-link';
import type { ReviewQueueResponse } from '@/types/api';

interface StudyRetestCardProps {
    items: NonNullable<ReviewQueueResponse['studyRetests']>;
}

/** 隔两天到期的语文陌生题复测，不计入原题复习额度。 */
export function StudyRetestCard({ items }: StudyRetestCardProps) {
    const { t } = useLanguage();
    if (!items.length) return null;
    return <NoteCard>
        <section className="space-y-2" aria-label={t.study.dueTitle}>
            <h2 className="flex items-center gap-2 font-title text-xl"><BookOpenCheck aria-hidden="true" className="size-5 text-primary" />{t.study.dueTitle}</h2>
            <p className="text-sm text-muted-foreground">{t.study.dueHint}</p>
            <ul>{items.map(item => <li key={item.id}>
                <Link href={studyLink(item.id)} className="-mx-2 flex min-h-14 items-center gap-3 rounded-md px-2 py-2 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    <span className="line-clamp-2 min-w-0 flex-1 break-words">{item.questionPreview || t.study.test}</span>
                    {item.ungraded && <span className="shrink-0 text-sm text-muted-foreground">{t.study.ungraded}</span>}
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                </Link>
            </li>)}</ul>
        </section>
    </NoteCard>;
}
