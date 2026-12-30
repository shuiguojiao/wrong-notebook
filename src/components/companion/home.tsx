"use client";

import { useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { ArrowRight, ChevronRight, Clock3, Mail, PawPrint, Repeat2 } from 'lucide-react';
import { Keepsake, Orange } from '@/components/companion/orange';
import { EnergyBean } from '@/components/student/energy-bean';
import { NetworkNotice } from '@/components/student/network-notice';
import { StudentSkeleton } from '@/components/student/student-skeleton';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiClient } from '@/lib/api-client';
import { useStatsData } from '@/lib/hooks/use-stats-data';
import type { CompanionSnapshot } from '@/lib/companion/types';
import { companionDate } from './date';
import styles from './home.module.css';

export function CompanionInvite({ onEnabled }: { onEnabled: () => void }) {
    const { t } = useLanguage();
    const [state, setState] = useState<'ready' | 'saving' | 'failed'>('ready');
    async function enable() {
        setState('saving');
        try {
            await apiClient.patch('/api/user', { companionEnabled: true });
            onEnabled();
            window.scrollTo(0, 0);
        } catch { setState('failed'); }
    }
    return <aside className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-card px-4 py-2">
        <Orange pose="hello" className="w-16" />
        <p className="min-w-36 flex-1 text-sm">{t.companion.invite}</p>
        <Button variant="outline" className="min-h-11" disabled={state === 'saving'} onClick={enable}>{t.companion.enable}</Button>
        {state === 'failed' && <p role="alert" className="w-full text-sm">{t.importFlow.preferenceSaveFailed}</p>}
    </aside>;
}

interface HomeProps { onReview: () => void; balance?: number }

export function CompanionHome({ onReview, balance }: HomeProps) {
    const { t, language } = useLanguage();
    const c = t.companion;
    const { data: session } = useSession();
    const { data, error, loading, reload } = useStatsData<CompanionSnapshot>('/api/companion?lang=' + language);
    const [index, setIndex] = useState(0);
    if (loading) return <StudentSkeleton variant="block" className="h-96" />;
    if (error || !data) return <><NetworkNotice onRetry={reload} /><Button onClick={onReview}>{c.review}</Button></>;
    const lesson = data.offers[index] ?? data.offers[0];
    const next = data.offers.length > 1 ? (data.offers[index + 1] ?? data.offers[0]) : undefined;
    const done = data.entries.find(entry => entry.dayKey === data.today);
    const unread = data.entries.find(entry => entry.letter && !entry.read);
    const journal = '/collection?tab=companion';
    const name = session?.user?.name || c.teacher;
    return <div className={styles.desk}>
        <header className="flex items-center justify-between gap-3 pb-9 pt-2">
            <div className="min-w-0">
                <time dateTime={data.today} className="text-sm text-muted-foreground">{companionDate(data.today, language, true)}</time>
                <h1 className="mt-2 font-title text-2xl break-words sm:text-4xl">{c.greeting.replace('{name}', name)}</h1>
            </div>
            {balance !== undefined && <a href="#week-harvest" className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl border bg-card px-3 text-sm">
                <EnergyBean /><b>{balance}</b><span className="hidden sm:inline">{c.week}</span><ChevronRight size={18} />
            </a>}
        </header>
        {unread && <Link className={styles.mail} href={'/companion?letter=' + unread.dayKey}>
            <Mail size={22} />{c.mail}<ChevronRight size={20} />
        </Link>}
        <section className={styles.note}>
            <Orange pose={done ? 'yay' : lesson ? 'hello' : 'journal'} className={styles.cat} />
            <div className={styles.text}>
                <p className={styles.label}><PawPrint size={23} />{done ? c.done : lesson ? c.request : c.rest}</p>
                <h2 className="font-title">{done ? c.thanks : lesson ? c.help : c.restTitle}</h2>
                <div className={styles.topic} aria-live="polite">
                    {lesson ? <><b>{t.companionLesson.subjects[lesson.subject]}</b>{lesson.topic}
                        <span><Clock3 size={18} />{c.time}</span></> : done ? c.remember.replace('{tip}', done.tip) : c.restTip}
                </div>
                <div className={styles.actions}>
                    <Link className={styles.start} href={lesson ? '/companion?lesson=' + encodeURIComponent(lesson.key) : journal}>
                        {lesson ? c.start : c.view}<ArrowRight />
                    </Link>
                    {next && <button type="button" onClick={() => setIndex(data.offers.indexOf(next))}>
                        <Repeat2 size={19} />{c.swap.replace('{subject}', t.companionLesson.subjects[next.subject])}
                    </button>}
                </div>
            </div>
        </section>
        <div className={styles.tiles}>
            <button type="button" className={styles.tile} onClick={onReview}>
                <Keepsake kind="book" /><span><b className="font-title">{c.review}</b><small>{c.plan}</small></span><ChevronRight />
            </button>
            <Link className={styles.tile} href={journal}>
                <Keepsake kind="diary" /><span><b className="font-title">{c.journal}</b>
                    <small>{data.entries.length ? c.saved.replace('{count}', String(data.entries.length)) : c.empty}</small></span><ChevronRight />
            </Link>
        </div>
    </div>;
}
