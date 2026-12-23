"use client";

import { useLanguage } from '@/contexts/LanguageContext';
import { coachLevel, readCoachLog } from '@/lib/chinese-coach';

interface CoachHistoryProps { value?: string | null }

export function CoachHistory({ value }: CoachHistoryProps) {
    const { t } = useLanguage();
    const coach = readCoachLog(value);
    if (!coach) return null;
    return <section className="space-y-2 whitespace-pre-wrap break-words border-t pt-2">
        <h4 className="font-semibold">{t.coach.title} · {t.coach[coach.start.focus]}</h4>
        {coach.firstCorrect !== undefined && <p>{t.coach[coachLevel(coach.start, coach.firstCorrect)]}</p>}
        <p>{coach.start.observation} {coach.start.question}</p>
        {coach.hinted && <p>{t.coach.hinted} · {coach.start.hint}</p>}
        {coach.comparison && <>
        <p>{t.coach.revised} · {coach.revision}</p>
        <p>{coach.comparison.observation} {coach.comparison.question}</p>
        </>}
    </section>;
}
