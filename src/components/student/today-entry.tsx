"use client";

import { useCallback, useId, useState } from 'react';
import { Camera, ChevronDown } from 'lucide-react';
import { ImportWorkspace } from '@/components/question-entry/import-workspace';
import { useLanguage } from '@/contexts/LanguageContext';
import { useTodayEntry } from '@/lib/hooks/use-today-entry';

interface TodayEntryProps {
    notebookId?: string;
    notebookName?: string;
    photoEntry?: boolean;
}

/** 面板收起时保持挂载，草稿和正在处理的录入始终保留。 */
export function TodayEntry({ notebookId, notebookName, photoEntry = false }: TodayEntryProps) {
    const { t } = useLanguage();
    const { open, setOpen, focusPhoto, required } = useTodayEntry({ notebookId, photoEntry });
    const [busy, setBusy] = useState(false);
    const expanded = open || busy;
    const activityChanged = useCallback((active: boolean) => {
        setBusy(active);
        if (active) setOpen(true);
    }, [setOpen]);
    const panelId = useId();
    return <section className="space-y-3" aria-label={t.student.newQuestion}>
        <button type="button" data-testid="today-entry-toggle" aria-expanded={expanded} aria-controls={panelId}
            onClick={() => setOpen(!expanded)} disabled={required || busy}
            className="flex min-h-11 w-full items-center gap-2 rounded-md text-left text-base focus-visible:outline-2 focus-visible:outline-ring">
            <Camera aria-hidden="true" className="size-5" />
            <span className="flex-1">{t.student.entryToggle}</span>
            <ChevronDown aria-hidden="true" className={`size-4 ${expanded ? 'rotate-180' : ''}`} />
        </button>
        <div id={panelId} hidden={!expanded} className="space-y-3">
            <h2 className="text-base">{t.student.newQuestion}</h2>
            {notebookName && <p className="text-sm text-muted-foreground">{t.home.targetNotebook.replace('{name}', notebookName)}</p>}
            <ImportWorkspace notebookId={notebookId} notebookName={notebookName} photoEntry={focusPhoto} active={expanded} onActivityChange={activityChanged} />
        </div>
    </section>;
}
