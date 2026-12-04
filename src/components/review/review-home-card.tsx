"use client";

import Link from "next/link";
import { Check, ChevronRight } from "lucide-react";
import { NoteCard } from "@/components/student/note-card";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/contexts/LanguageContext";
import { REVIEW_CHUNK_SIZE } from "@/lib/review-session";
import type { ReviewQueueResponse, ReviewSessionItem } from "@/types/api";

interface ReviewHomeCardProps {
    items: ReviewSessionItem[];
    reviewedSubjects?: ReviewQueueResponse["reviewedSubjects"];
}

export function ReviewHomeCard({ items, reviewedSubjects = [] }: ReviewHomeCardProps) {
    const { t } = useLanguage();
    const startLabel = items.length > REVIEW_CHUNK_SIZE
        ? t.review.startChunk.replace("{count}", String(REVIEW_CHUNK_SIZE)).replace("{minutes}", String(Math.ceil(items.slice(0, REVIEW_CHUNK_SIZE).reduce((sum, item) => sum + (item.estimatedSec ?? 0), 0) / 60)))
        : t.student.startReview;
    const subjects = new Map<string, { name: string; count: number; seconds: number; reviewed: number }>();
    for (const item of items) {
        const key = item.subjectId ?? "";
        const existing = subjects.get(key);
        subjects.set(key, { name: item.subjectName || t.review.subjectUnknown, count: (existing?.count ?? 0) + 1, seconds: (existing?.seconds ?? 0) + (item.estimatedSec ?? 0), reviewed: 0 });
    }
    for (const subject of reviewedSubjects) {
        const key = subject.subjectId ?? "";
        const existing = subjects.get(key);
        subjects.set(key, existing ? { ...existing, reviewed: subject.count } : { name: subject.subjectName || t.review.subjectUnknown, count: 0, seconds: 0, reviewed: subject.count });
    }
    return <NoteCard tape rotation={-0.5}>
        <section className="space-y-4" aria-label={t.student.dueToday}>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-title text-2xl">{t.student.dueToday}</h2>
                {items.length > 0 && <span>{t.review.limitCount.replace("{count}", String(items.length))}</span>}
            </div>
            <ul className="space-y-2">
                {[...subjects].map(([id, subject]) => {
                    const completed = subject.count === 0;
                    const total = subject.reviewed + subject.count;
                    const progressLabel = t.student.subjectProgress.replace("{reviewed}", String(subject.reviewed)).replace("{total}", String(total));
                    const content = <>
                        <span className="min-w-0 flex-1 break-words font-medium">{subject.name} · {t.review.limitCount.replace("{count}", String(completed ? total : subject.count))}</span>
                        <span role="img" aria-label={completed ? t.student.subjectDone : progressLabel} className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-sm font-medium tabular-nums">
                            {completed ? <><Check aria-hidden="true" className="size-4" />{t.student.subjectDone}</> : <span aria-hidden="true">{subject.reviewed}/{total}</span>}
                        </span>
                        {!completed && <span className="shrink-0 whitespace-nowrap text-sm">{t.review.approxMinutes.replace("{minutes}", String(Math.ceil(subject.seconds / 60)))}</span>}
                        {id && !completed && <ChevronRight aria-hidden="true" className="size-4 shrink-0" />}
                    </>;
                    return <li key={id}>
                        {id && !completed ? <Link href={`/review/session?${new URLSearchParams({ subjectId: id, autostart: "1" })}`} className="-mx-2 flex min-h-14 items-center gap-3 rounded-md px-2 py-2 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">{content}</Link> : <div className="flex min-h-14 items-center gap-3 py-2">{content}</div>}
                    </li>;
                })}
            </ul>
            {items.length > 0 && <>
                <Button asChild className="min-h-14 w-full bg-primary text-primary-foreground shadow-nb-primary hover:bg-primary/90"><Link href="/review/session?autostart=1">{startLabel}</Link></Button>
            </>}
        </section>
    </NoteCard>;
}
