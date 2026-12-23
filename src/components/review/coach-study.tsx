"use client";

import { useEffect, useRef, useState } from 'react';
import { BookOpenCheck } from 'lucide-react';
import { AnswerInput } from '@/components/handwriting/answer-input';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiClient } from '@/lib/api-client';
import type { StudyRow, StudyView } from '@/lib/coach-study';
import { STUDY_ANCHOR } from '@/lib/coach-study-link';
import { useHandwrittenAnswer } from '@/lib/hooks/use-handwritten-answer';

function useAttemptLabel() {
    const { t: { study: c } } = useLanguage();
    return (attempt?: StudyRow['attempt']) => {
        if (!attempt) return c.wait;
        if (!attempt.result) return c.ungraded;
        return attempt.result === 'partial' ? c.partialResult : c[attempt.result];
    };
}

function Report({ row, archive = false }: { row: StudyRow; archive?: boolean }) {
    const { t: { study: c } } = useLanguage();
    const label = useAttemptLabel();
    return <div className="space-y-2">
        <p className="text-sm text-muted-foreground">{c.reflection} · {row.reflection}</p>
        <strong className="block text-primary">{c[row.verdict]}</strong>
        <p>{row.evidence}</p><p>{row.gap}</p>
        <p className="rounded-lg bg-muted p-3"><b>{c.action}</b> · {row.action}</p>
        {(archive || row.attempt) && row.task && <p className="whitespace-pre-wrap">{row.task}</p>}
        {row.attempt && <>
            {row.attempt.answer && <p className="whitespace-pre-wrap border-l-2 pl-3">{row.attempt.answer}</p>}
            {row.attempt.hasImages && <p className="text-sm text-muted-foreground">{c.savedImages}</p>}
            <strong className="block">{label(row.attempt)}</strong>
            {row.attempt.result && <><p>{row.attempt.evidence}</p><p>{row.attempt.next}</p></>}
        </>}
    </div>;
}

export function CoachStudy({ id }: { id: string }) {
    const { language, t: { study: c } } = useLanguage();
    const label = useAttemptLabel();
    const hand = useHandwrittenAnswer({ mode: 'handwriting' });
    const [data, setData] = useState<StudyView>();
    const [reflection, setReflection] = useState('');
    const [answer, setAnswer] = useState('');
    const [mode, setMode] = useState<'write' | 'read' | 'test'>('write');
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);
    const panel = useRef<HTMLDetailsElement>(null);
    const row = data?.history[0];
    // 从今天页的复测入口进来时直接展开，展开事件会触发加载。
    useEffect(() => {
        if (!panel.current || window.location.hash !== `#${STUDY_ANCHOR}`) return;
        panel.current.open = true;
        panel.current.scrollIntoView({ block: 'start' });
    }, []);

    const send = (operation: object) => apiClient.post<StudyView>('/api/review/study', { id, language, operation }, { recoverable: true, timeout: 180000 });
    function show(view: StudyView) {
        setData(view);
        setReflection(view.draft);
        setAnswer('');
        hand.resetInk();
        hand.setAnswerMode('handwriting');
        setMode(view.history.length ? 'read' : 'write');
    }
    async function run(kind: 'load' | 'diagnose' | 'submit' | 'grade') {
        if (pending) return;
        setPending(true);
        setFailed(false);
        try {
            const key = row?.key ?? null;
            if (kind === 'submit') {
                const prepared = await hand.prepareImage();
                if (!prepared) return;
                show(await send({ kind, key, answer, images: prepared.images }));
            } else show(await send({ kind, key, ...(kind === 'diagnose' ? { reflection } : {}) }));
        } catch {
            setFailed(true);
            // 批改失败时答案通常已保存；确认落库后才收起草稿，否则保留笔迹供重交。
            if (kind === 'submit') {
                const saved = await send({ kind: 'load' }).catch(() => null);
                if (saved?.history[0]?.key === row?.key && saved?.history[0]?.attempt) show(saved);
            }
        } finally { setPending(false); }
    }
    const testing = mode === 'test';
    const editing = mode === 'write';
    const busy = pending || hand.photoBusy || hand.exporting;
    const hasAnswer = !!(answer.trim() || hand.photos.length || hand.ink.strokes.length);
    const waiting = !!row?.attempt && !row.attempt.result;
    return <details ref={panel} id={STUDY_ANCHOR} className="my-3 min-w-0 scroll-mt-20 space-y-3 rounded-xl border border-primary/25 bg-background p-4 leading-relaxed break-words"
        onToggle={event => { if (event.currentTarget.open && !data && !pending) void run('load'); }}>
        <summary className="cursor-pointer font-semibold"><BookOpenCheck className="mr-2 inline size-5 text-primary" />{c.title}</summary>
        {data && <>
            {editing && <><p className="font-semibold">{c.original}</p><p className="whitespace-pre-wrap">{data.original}</p></>}
            {row && mode === 'read' && <Report row={row} />}
            {row && mode === 'read' && !row.attempt && !row.task && <p>{c.opensAt.replace('{time}', new Date(row.opensAt).toLocaleString(language === 'zh' ? 'zh-CN' : 'en-US', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</p>}
            {mode === 'read' && data.unreadable && <p role="alert">{c.unreadable}</p>}
            {row?.task && testing && <>
                <h3 className="font-semibold">{c.test}</h3><p className="whitespace-pre-wrap">{row.task}</p>
                <p className="text-sm">{c.independent}</p>
                <AnswerInput id={`study-${id}`} question={{ text: row.task }} variant="card"
                    value={answer} onChange={setAnswer} maxLength={2000} readOnly={busy}
                    mode={hand.answerMode} onModeChange={hand.setAnswerMode}
                    history={hand.ink} onInkChange={hand.setInk} photos={hand.photos}
                    onPhotosChange={hand.setPhotos} onPhotoBusyChange={hand.setPhotoBusy} error={hand.exportError} />
            </>}
            {editing && <label className="block text-sm">{c.prompt}
                <textarea className="mt-2 block min-h-28 w-full rounded-lg border bg-background p-3 text-base"
                    value={reflection} maxLength={2000} disabled={pending} onChange={e => setReflection(e.target.value)} />
            </label>}
            <div className="flex flex-wrap gap-2">
                {editing && <Button className="min-h-11" disabled={pending || !reflection.trim()} onClick={() => void run('diagnose')}>{c.diagnose}</Button>}
                {row?.task && mode === 'read' && !row.attempt && <Button className="min-h-11" disabled={pending} onClick={() => setMode('test')}>{c.start}</Button>}
                {mode === 'read' && waiting && <>
                    {!data.unreadable && <Button className="min-h-11" disabled={pending} onClick={() => void run('grade')}>{c.grade}</Button>}
                    <Button className="min-h-11" variant={data.unreadable ? 'default' : 'outline'} disabled={pending} onClick={() => setMode('test')}>{c.redo}</Button>
                </>}
                {testing && <Button className="min-h-11" disabled={busy || !hasAnswer} onClick={() => void run('submit')}>{c.submit}</Button>}
                {row && !testing && <Button className="min-h-11" variant="outline" disabled={pending}
                    onClick={() => setMode(editing ? 'read' : 'write')}>{editing ? c.cancel : c.again}</Button>}
            </div>
            {!testing && <p className="text-xs text-muted-foreground">{c.note}</p>}
            {!testing && data.history.slice(1).map(entry => <details key={entry.key}>
                <summary className="cursor-pointer">{new Date(entry.date).toLocaleString()} · {c[entry.verdict]} · {label(entry.attempt)}</summary>
                <Report row={entry} archive />
            </details>)}
        </>}
        {pending && <p role="status">{c.pending}</p>}
        {failed && <p role="alert">{c.error} {!testing && <Button variant="link" disabled={pending} onClick={() => void run('load')}>{c.refresh}</Button>}</p>}
    </details>;
}
