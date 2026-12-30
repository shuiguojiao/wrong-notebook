"use client";

import { useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { ChevronLeft, ChevronRight, Mail, MailOpen } from 'lucide-react';
import { Keepsake, Orange } from '@/components/companion/orange';
import { NetworkNotice } from '@/components/student/network-notice';
import { StudentSkeleton } from '@/components/student/student-skeleton';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { useStatsData } from '@/lib/hooks/use-stats-data';
import type { CompanionEntry, CompanionSnapshot } from '@/lib/companion/types';
import { companionDate } from './date';
import styles from './journal.module.css';

function Note({ entry, today }: { entry: CompanionEntry; today: string }) {
    const { t, language } = useLanguage();
    const c = t.companion;
    const body = <>
        <Keepsake kind={entry.souvenir} className={styles.icon} />
        <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <h3 className="font-title text-xl">{entry.title}</h3>
                <time className="text-sm text-muted-foreground" dateTime={entry.dayKey}>{companionDate(entry.dayKey, language)}</time>
            </div>
            <p className="my-1">{entry.tip}</p>
            {entry.letter ? <span className="inline-flex items-center gap-2 text-sm font-semibold text-primary">
                {entry.read ? <MailOpen size={17} /> : <Mail size={17} />}{entry.read ? c.open : c.unread}<ChevronRight size={16} />
            </span> : <span className="text-sm text-muted-foreground">{c.ready.replace('{date}', companionDate(entry.opensOn, language))}</span>}
        </div>
    </>;
    return <li id={'note-' + entry.dayKey} data-today={entry.dayKey === today}>
        {entry.letter ? <Link className={styles.note} href={'/companion?letter=' + entry.dayKey}>{body}</Link>
            : <div className={styles.note}>{body}</div>}
    </li>;
}

const pageSize = 3;

export function CompanionJournal() {
    const { t, language } = useLanguage();
    const { data: session } = useSession();
    const { data, error, loading, reload } = useStatsData<CompanionSnapshot>('/api/companion?lang=' + language);
    const [page, setPage] = useState(0);
    const c = t.companion;
    if (loading) return <StudentSkeleton variant="block" className="h-80" />;
    if (error || !data) return <NetworkNotice onRetry={reload} />;
    const count = data.entries.length;
    const pages = Math.ceil(count / pageSize);
    const current = Math.min(page, Math.max(0, pages - 1));
    const visible = data.entries.slice(current * pageSize, (current + 1) * pageSize);
    return <div className={styles.diary}>
        <section className={styles.left}>
            <Orange pose="journal" className={styles.cat} />
            <h2 className="font-title text-2xl sm:text-3xl">{c.together.replace('{name}', session?.user?.name || c.teacher)}</h2>
            <p className="mt-2 text-muted-foreground">{c.count.replaceAll('{count}', String(count))}</p>
            {!!count && <div className={styles.shelf}>
                {visible.map(entry => <a key={entry.dayKey} href={'#note-' + entry.dayKey} aria-label={entry.title}>
                    <Keepsake kind={entry.souvenir} />
                </a>)}
            </div>}
        </section>
        <section className={styles.right}>
            <h2 className="mb-4 font-title text-2xl">{c.tricks}</h2>
            {count ? <ol aria-live="polite">{visible.map(entry => <Note entry={entry} key={entry.dayKey} today={data.today} />)}</ol>
                : <p className="py-5 text-muted-foreground">{c.empty}</p>}
            <div className="mt-auto flex flex-wrap items-center justify-end gap-2 pt-4">
                {pages > 1 && <>
                    <Button className="size-11" variant="outline" aria-label={c.prev} disabled={!current} onClick={() => setPage(current - 1)}><ChevronLeft /></Button>
                    <span>{current + 1} / {pages}</span>
                    <Button className="mr-auto size-11" variant="outline" aria-label={c.next} disabled={current === pages - 1} onClick={() => setPage(current + 1)}><ChevronRight /></Button>
                </>}
                <Button className="min-h-11" asChild variant="link"><Link href="/">{c.home}<ChevronRight /></Link></Button>
            </div>
        </section>
    </div>;
}
