"use client";

import { useEffect, useRef } from 'react';
import { deleteReviewDraft, writeReviewDraft } from '@/lib/review-draft-store';
import type { ReviewAnswerDraft } from '@/lib/review-draft-store';

const SAVE_DELAY = 400;

const hasContent = (draft: Omit<ReviewAnswerDraft, 'elapsedSec'>) =>
    !!(draft.typedAnswer.trim() || draft.choiceAnswer || draft.notes.trim() || draft.ink.strokes.length || draft.photos.length);

/** 停笔片刻后保存本题草稿，切到后台时立即保存；内容清空后删除草稿。 */
export function useReviewAnswerDraft(key: string | undefined, enabled: boolean, draft: Omit<ReviewAnswerDraft, 'elapsedSec'>, elapsed: () => number) {
    const { question, typedAnswer, choiceAnswer, notes, ink, photos, mode } = draft;
    const stored = useRef(false);
    useEffect(() => {
        if (!key || !enabled) return;
        const current = { question, typedAnswer, choiceAnswer, notes, ink, photos, mode };
        const save = () => {
            if (hasContent(current)) {
                stored.current = true;
                void writeReviewDraft(key, { ...current, elapsedSec: elapsed() });
            } else if (stored.current) {
                stored.current = false;
                void deleteReviewDraft(key);
            }
        };
        const timer = setTimeout(save, SAVE_DELAY);
        const flush = () => { if (document.hidden) save(); };
        document.addEventListener('visibilitychange', flush);
        window.addEventListener('pagehide', save);
        return () => {
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', flush);
            window.removeEventListener('pagehide', save);
        };
    }, [key, enabled, question, typedAnswer, choiceAnswer, notes, ink, photos, mode, elapsed]);
    return { markStored: () => { stored.current = true; } };
}
