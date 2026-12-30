"use client";

import { Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { CompanionClass } from '@/components/companion/lesson';
import { CompanionLetter } from '@/components/companion/letter';
import { NetworkNotice } from '@/components/student/network-notice';
import { StudentSkeleton } from '@/components/student/student-skeleton';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiClient } from '@/lib/api-client';
import { useStatsData } from '@/lib/hooks/use-stats-data';
import { usePageTitle } from '@/lib/page-title';
import type { CompanionSnapshot } from '@/lib/companion/types';

function CompanionActivity() {
    const { t, language } = useLanguage();
    const params = useSearchParams();
    const router = useRouter();
    const { data, loading, error, reload } = useStatsData<CompanionSnapshot>('/api/companion?lang=' + language);
    const letter = params.get('letter');
    usePageTitle(letter ? t.companion.letter : t.companionLesson.classTitle);
    if (loading) return <StudentSkeleton variant="block" className="h-96" />;
    const entry = data?.entries.find(item => item.dayKey === letter);
    const lesson = data?.offers.find(item => item.key === params.get('lesson'));
    const onJournal = () => router.replace('/collection?tab=companion');
    if (!error && entry?.letter) return <CompanionLetter entry={entry} onJournal={onJournal} />;
    if (!error && data && lesson && !letter) return <CompanionClass lesson={lesson} onExit={() => router.replace('/')} onJournal={onJournal}
        onComplete={async choice => {
            await apiClient.post('/api/companion', { kind: 'complete', dayKey: data.today, templateKey: lesson.key, choice });
        }} />;
    return <main className="mx-auto max-w-xl space-y-6 p-8">
        {error ? <NetworkNotice onRetry={reload} /> : <p role="status">{t.companion.unavailable}</p>}
        <Button asChild className="min-h-11"><Link href="/">{t.companion.home}</Link></Button>
    </main>;
}

export default function CompanionPage() {
    return <Suspense fallback={<StudentSkeleton variant="block" />}><CompanionActivity /></Suspense>;
}
