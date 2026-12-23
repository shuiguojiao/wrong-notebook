"use client";

import { useEffect, useRef, useState } from 'react';
import { BookOpenCheck } from 'lucide-react';
import { AnswerInput } from '@/components/handwriting/answer-input';
import { ReviewActionBar } from '@/components/review/review-action-bar';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiClient } from '@/lib/api-client';
import { coachLevel } from '@/lib/chinese-coach';
import type { CoachFeedback, CoachLog } from '@/lib/chinese-coach';
import { useHandwrittenAnswer } from '@/lib/hooks/use-handwritten-answer';

interface CoachProps {
    id: string;
    first: string;
    initial?: CoachFeedback;
    correct: boolean | null;
    question: string;
    grading: boolean;
    disabled: boolean;
    onStart: () => void;
    onReveal: (log?: CoachLog) => void;
}

export function ChineseCoach({ id, first, initial, correct, grading, question, disabled, onStart, onReveal }: CoachProps) {
    const { t, language } = useLanguage();
    const c = t.coach;
    const hand = useHandwrittenAnswer();
    const [draft, setDraft] = useState('');
    const [manual, setManual] = useState<CoachFeedback>();
    const start = initial ?? manual;
    const [editing, setEditing] = useState(false);
    const [hinted, setHinted] = useState(false);
    const [log, setLog] = useState<Required<Pick<CoachLog, 'revision' | 'comparison'>>>();
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);
    const [unreadable, setUnreadable] = useState(false);
    const request = useRef<AbortController | null>(null);
    useEffect(() => () => request.current?.abort(), []);
    const busy = pending || disabled || hand.photoBusy || hand.exporting;
    const hasDraft = !!(draft.trim() || hand.photos.length || hand.ink.strokes.length);
    async function ask() {
        if (busy || request.current || grading) return;
        onStart();
        const controller = new AbortController();
        request.current = controller;
        setFailed(false);
        setPending(true);
        setUnreadable(false);
        try {
            const prepared = start ? await hand.prepareImage() : null;
            if ((start && !prepared) || controller.signal.aborted) return;
            const result = await apiClient.post<CoachFeedback>('/api/review/coach', {
                id, first, language,
                ...(start ? { focus: start.focus, revision: draft, images: prepared?.images } : {}),
            }, { recoverable: true, timeout: 180000, signal: controller.signal });
            if (controller.signal.aborted) return;
            if (!start) { setManual(result); setEditing(true); }
            else if (result.status === 'unreadable') setUnreadable(true);
            else setLog({ comparison: result, revision: [draft.trim(), result.transcription].filter(Boolean).join('\n') });
        } catch {
            if (!controller.signal.aborted) setFailed(true);
        } finally {
            request.current = null;
            if (!controller.signal.aborted) setPending(false);
        }
    }
    const revise = start?.status === 'revise' && !log;
    return <div className="review-response min-w-0">
        <div className="review-feedback-body">
            <div className="space-y-4 break-words pb-4" aria-live="polite">
                <h2 className="flex items-center gap-2 text-lg font-semibold"><BookOpenCheck className="size-5" />{c.title}{start && ' · ' + c[start.focus]}</h2>
                <div className="rounded-md bg-muted/60 p-3">
                    <h3 className="text-sm text-muted-foreground">{c.first}</h3>
                    <p className="whitespace-pre-wrap">{first}</p>
                </div>
                {!start && <p>{grading ? c.waiting : c.offer}</p>}
                {start && <div className="space-y-2">
                    <h3 className={correct ? 'font-semibold text-amber-800 dark:text-amber-300' : 'font-semibold text-orange-700 dark:text-orange-300'}>{c[coachLevel(start, correct)]}</h3>
                    <p>{start.observation}</p>
                    <p className="text-lg font-semibold">{start.question}</p>
                    {revise && start.hint && (hinted ? <p className="border-l-4 border-primary pl-3">{start.hint}</p>
                        : <Button variant="link" disabled={busy} onClick={() => setHinted(true)}>{c.hint}</Button>)}
                </div>}
                {revise && editing && <AnswerInput id={'coach-' + id} question={{ text: question }} variant="card"
                    value={draft} onChange={setDraft} maxLength={5000} readOnly={busy}
                    mode={hand.answerMode} onModeChange={hand.setAnswerMode}
                    history={hand.ink} onInkChange={hand.setInk} photos={hand.photos}
                    onPhotosChange={hand.setPhotos} onPhotoBusyChange={hand.setPhotoBusy} error={hand.exportError} />}
                {log && <div className="space-y-3 border-t pt-3">
                    <h3 className="font-semibold">{c.revised}</h3>
                    <p className="whitespace-pre-wrap">{log.revision}</p>
                    <p className="rounded-md bg-muted p-3">{log.comparison.observation} {log.comparison.question}</p>
                    {log.comparison.transcription && <Button variant="outline" onClick={() => setLog(undefined)}>{c.again}</Button>}
                    <p className="text-sm text-muted-foreground">{c.confirm}</p>
                </div>}
                {unreadable && <p role="alert">{c.noText}</p>}
                {failed && <p role="alert">{c.error}</p>}
                {pending && <p role="status">{c.pending}</p>}
            </div>
        </div>
        <ReviewActionBar className="flex flex-wrap gap-2">
            {revise && !editing && <Button className="min-h-11" disabled={busy} onClick={() => { onStart(); setEditing(true); }}>{c.reviseNow}</Button>}
            {(!start || (revise && editing)) && <Button className="min-h-11" disabled={busy || grading || !first.trim() || (!!start && !hasDraft)}
                onClick={() => void ask()}>{failed ? c.retry : start ? c.submit : c.start}</Button>}
            <Button className="min-h-11" variant={log ? 'default' : 'outline'} disabled={disabled}
                onClick={() => onReveal(start ? { start, firstCorrect: correct, hinted, ...log } : undefined)}>{log ? c.finish : c.skip}</Button>
        </ReviewActionBar>
    </div>;
}
