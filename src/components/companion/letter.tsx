"use client";

import { useState } from 'react';
import Link from 'next/link';
import { useSession } from 'next-auth/react';
import { BookHeart, ChevronLeft, MailOpen, PawPrint } from 'lucide-react';
import { Keepsake, Orange } from '@/components/companion/orange';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiClient } from '@/lib/api-client';
import type { CompanionEntry } from '@/lib/companion/types';
import { companionDate } from './date';
import styles from './letter.module.css';

function PhotoLine() {
    return <div className={styles.line} aria-hidden="true">
        {(['plant', 'plane', 'orange', 'flag', 'star'] as const).map(kind =>
            <span key={kind} className={styles.photo}>{kind === 'orange' ? <Orange pose="hello" /> : <Keepsake kind={kind} />}</span>)}
    </div>;
}

interface LetterProps { entry: CompanionEntry; onJournal: () => void }

export function CompanionLetter({ entry, onJournal }: LetterProps) {
    const { language, t } = useLanguage();
    const c = t.companion;
    const { data } = useSession();
    const [state, setState] = useState<'ready' | 'saving' | 'failed'>('ready');
    async function keep() {
        setState('saving');
        try {
            if (!entry.read) await apiClient.post('/api/companion', { kind: 'read', dayKey: entry.dayKey });
            onJournal();
        } catch { setState('failed'); }
    }

    return <main className={styles.wrap}>
        <header className="relative flex min-h-20 items-center justify-center gap-3">
            <Link href="/collection?tab=companion" className="absolute left-0 flex min-h-11 min-w-11 items-center" aria-label={c.backJournal}>
                <ChevronLeft /><span className="hidden sm:inline">{c.backJournal}</span>
            </Link>
            <MailOpen aria-hidden="true" /><h1 className="font-title text-xl sm:text-2xl">{c.letter}</h1>
        </header>
        <div className={styles.envelope}>
            <article className={styles.letter}>
                <header className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="font-title">{c.dear.replace('{name}', data?.user?.name || c.teacher)}</h2>
                    <time dateTime={entry.opensOn}>{companionDate(entry.opensOn, language)}</time>
                </header>
                {entry.letter?.slice(0, 2).map(line => <p key={line}>{line}</p>)}
                {entry.flags ? <PhotoLine /> : <Keepsake kind={entry.souvenir} className="mx-auto w-28 -rotate-6" />}
                {entry.letter?.slice(2).map(line => <p key={line}>{line}</p>)}
                <footer className="mt-4 flex flex-col-reverse items-center justify-between gap-6 sm:flex-row">
                    <button type="button" onClick={keep} disabled={state === 'saving'}><BookHeart />{entry.read ? c.backJournal : c.keep}</button>
                    <div className="flex items-center gap-4 font-title">{c.student}<PawPrint className="size-9 rotate-12 fill-[#dd7a60] text-[#ba5d4f]" /></div>
                </footer>
                {state === 'failed' && <p role="alert">{c.readFailed}</p>}
            </article>
        </div>
    </main>;
}
