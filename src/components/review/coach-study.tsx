"use client";

import { useState } from 'react';
import { BookOpenCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useLanguage } from '@/contexts/LanguageContext';
import { apiClient } from '@/lib/api-client';
import type { StudyView, Studies } from '@/lib/coach-study';

function Report({ row, archive = false }: { row: Studies[number]; archive?: boolean }) {
    const { t: { study: c } } = useLanguage();
    return <div className="space-y-2">
        <p className="text-sm text-muted-foreground">{c.reflection} · {row.reflection}</p>
        <strong className="block text-primary">{c[row.verdict]}</strong>
        <p>{row.evidence}</p><p>{row.gap}</p>
        <p className="rounded-lg bg-muted p-3"><b>{c.action}</b> · {row.action}</p>
        {(archive || row.attempt) && <p className="whitespace-pre-wrap">{row.task}</p>}
        {row.attempt && <>
            <p className="whitespace-pre-wrap border-l-2 pl-3">{row.attempt.answer}</p>
            <strong className="block">{row.attempt.result === 'partial' ? c.partialResult : c[row.attempt.result]}</strong>
            <p>{row.attempt.evidence}</p><p>{row.attempt.next}</p>
        </>}
    </div>;
}

export function CoachStudy({ id }: { id: string }) {
    const { language, t: { study: c } } = useLanguage();
    const [data, setData] = useState<StudyView>();
    const [reflection, setReflection] = useState('');
    const [answer, setAnswer] = useState('');
    const [mode, setMode] = useState<'write' | 'read' | 'test'>('write');
    const [pending, setPending] = useState(false);
    const [failed, setFailed] = useState(false);
    const row = data?.history[0];
    async function run(kind: 'load' | 'diagnose' | 'submit') {
        if (pending) return;
        setPending(true);
        setFailed(false);
        try {
            const view = await apiClient.post<StudyView>('/api/review/study', {
                id, language, operation: { kind, key: row?.key ?? null,
                    ...(kind === 'diagnose' ? { reflection } : kind === 'submit' ? { answer } : {}) },
            }, { recoverable: true, timeout: 180000 });
            setData(view);
            setReflection(view.draft);
            setAnswer('');
            setMode(view.history.length ? 'read' : 'write');
        } catch { setFailed(true); }
        finally { setPending(false); }
    }
    const testing = mode === 'test';
    const editing = mode === 'write';
    return <details className="my-3 min-w-0 space-y-3 rounded-xl border border-primary/25 bg-background p-4 leading-relaxed break-words"
        onToggle={event => { if (event.currentTarget.open && !data && !pending) void run('load'); }}>
        <summary className="cursor-pointer font-semibold"><BookOpenCheck className="mr-2 inline size-5 text-primary" />{c.title}</summary>
        {data && <>
            {editing && <><p className="font-semibold">{c.original}</p><p className="whitespace-pre-wrap">{data.original}</p></>}
            {row && mode === 'read' && <Report row={row} />}
            {row && testing && <><h3 className="font-semibold">{c.test}</h3><p className="whitespace-pre-wrap">{row.task}</p></>}
            {(editing || testing) && <label className="block text-sm">{testing ? c.independent : c.prompt}
                <textarea className="mt-2 block min-h-28 w-full rounded-lg border bg-background p-3 text-base"
                    value={testing ? answer : reflection} maxLength={2000} disabled={pending}
                    onChange={e => (testing ? setAnswer : setReflection)(e.target.value)} />
            </label>}
            <div className="flex flex-wrap gap-2">
                {editing && <Button disabled={pending || !reflection.trim()} onClick={() => void run('diagnose')}>{c.diagnose}</Button>}
                {row && mode === 'read' && !row.attempt && <Button onClick={() => setMode('test')}>{c.start}</Button>}
                {testing && <Button disabled={pending || !answer.trim()} onClick={() => void run('submit')}>{c.submit}</Button>}
                {row && !testing && <Button variant="outline" disabled={pending}
                    onClick={() => setMode(editing ? 'read' : 'write')}>{editing ? c.cancel : c.again}</Button>}
            </div>
            {!testing && <p className="text-xs text-muted-foreground">{c.note}</p>}
            {!testing && data.history.slice(1).map(entry => <details key={entry.key}>
                <summary className="cursor-pointer">{new Date(entry.date).toLocaleString()} · {c[entry.verdict]} · {entry.attempt ? entry.attempt.result === 'partial' ? c.partialResult : c[entry.attempt.result] : c.wait}</summary>
                <Report row={entry} archive />
            </details>)}
        </>}
        {pending && <p role="status">{c.pending}</p>}
        {failed && <p role="alert">{c.error} <Button variant="link" disabled={pending} onClick={() => void run('load')}>{c.refresh}</Button></p>}
    </details>;
}
