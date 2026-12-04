"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useSession } from 'next-auth/react';
import { useUploadQueue } from '@/lib/hooks/use-upload-queue';
import { directEntryDraftSchema } from '@/lib/import/direct-entry-draft';
import { ENTRY_DRAFT_EVENT, entryDraftKey, readEntryDraft } from '@/lib/import/entry-draft-store';

function subscribeDraft(listener: () => void) {
    window.addEventListener(ENTRY_DRAFT_EVENT, listener);
    return () => window.removeEventListener(ENTRY_DRAFT_EVENT, listener);
}

/** 空白或仅选择了错题本的草稿不算进行中的录入。 */
export function hasTodayEntryDraft(userId: string | undefined, notebookId?: string): boolean {
    if (!userId) return false;
    const key = entryDraftKey(userId, notebookId || 'home');
    try {
        const text: unknown = JSON.parse(readEntryDraft(`${key}:text`) || 'null');
        if (typeof text === 'string' && text.trim()) return true;
    } catch { /* 损坏的草稿不阻断入口。 */ }
    try {
        const draft = directEntryDraftSchema.safeParse(JSON.parse(readEntryDraft(`${key}:direct`) || 'null'));
        return draft.success && [draft.data.questionText, draft.data.answerText, draft.data.analysis,
            draft.data.wrongAnswerText, draft.data.mistakeAnalysis, ...draft.data.knowledgePoints].some(value => !!value.trim());
    } catch { return false; }
}

interface TodayEntryOptions { notebookId?: string; photoEntry: boolean }

export function useTodayEntry({ notebookId, photoEntry }: TodayEntryOptions) {
    const { data: session } = useSession();
    const { items } = useUploadQueue();
    const readDraft = useCallback(() => hasTodayEntryDraft(session?.user?.id, notebookId), [session?.user?.id, notebookId]);
    const hasDraft = useSyncExternalStore(subscribeDraft, readDraft, () => false);
    const [open, setOpen] = useState(photoEntry);
    const [focusPhoto, setFocusPhoto] = useState(photoEntry);
    const required = hasDraft || items.length > 0;
    useEffect(() => {
        const focus = () => { setOpen(true); setFocusPhoto(true); };
        const syncLocation = () => {
            if (new URLSearchParams(window.location.search).get('entry') === 'photo' || window.location.hash === '#question-entry') focus();
        };
        syncLocation();
        window.addEventListener('hashchange', syncLocation);
        window.addEventListener('popstate', syncLocation);
        window.addEventListener('focus-photo-entry', focus);
        return () => {
            window.removeEventListener('hashchange', syncLocation);
            window.removeEventListener('popstate', syncLocation);
            window.removeEventListener('focus-photo-entry', focus);
        };
    }, []);
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 草稿、队列或路由入口恢复时保留展开状态。
        if (required || photoEntry) setOpen(true);
    }, [required, photoEntry]);
    return { open: open || required, setOpen, focusPhoto: focusPhoto || photoEntry, required };
}
