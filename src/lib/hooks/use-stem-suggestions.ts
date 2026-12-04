"use client";

import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/contexts/LanguageContext";
import { apiClient } from "@/lib/api-client";
import { getApiErrorMessage } from "@/lib/error-message";
import type { QuestionStemSuggestion } from "@/lib/ai/question-stem";
import type { PendingQuestion } from "@/lib/question/pending-checks";

export interface StemState { loading?: boolean; suggestion?: QuestionStemSuggestion; error?: string }

/** 缓存与串行队列只属于当前页面；单题与批量共用队列，不重复请求。 */
export function useStemSuggestions() {
    const { t, language } = useLanguage();
    const [states, setStates] = useState<Record<string, StemState>>({});
    const [progress, setProgress] = useState<{ done: number; total: number }>();
    const mounted = useRef(true);
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
    const cache = useRef<Record<string, StemState>>({});
    const queue = useRef(Promise.resolve());
    const inflight = useRef(new Map<string, Promise<void>>());
    const batchRunning = useRef(false);
    const keyOf = (item: PendingQuestion) => `${item.id}:${item.updatedAt}:${language}`;
    const generate = (item: PendingQuestion, force = false): Promise<void> => {
        const key = keyOf(item);
        const running = inflight.current.get(key);
        if (running) return running;
        if (!force && cache.current[key]?.suggestion) return Promise.resolve();
        const update = (state: StemState) => {
            cache.current[key] = state;
            if (mounted.current) setStates(previous => ({ ...previous, [key]: state }));
        };
        update({ loading: true });
        const task = queue.current.then(async () => {
            if (!mounted.current) { inflight.current.delete(key); return; }
            try {
                const suggestion = await apiClient.post<QuestionStemSuggestion>(`/api/checks/${encodeURIComponent(item.id)}/complete-stem`, { language, expectedUpdatedAt: item.updatedAt }, { recoverable: true });
                update({ suggestion });
            } catch (error) {
                const code = getApiErrorMessage(error);
                const translated = code ? (t.errors as Record<string, unknown>)[code] : undefined;
                update({ error: code === "CHECK_CONFLICT" ? t.checks.conflict : code === "CHECK_SOURCE_REQUIRED" ? t.checks.sourceRequired : typeof translated === "string" ? translated : t.checks.stemFailed });
            } finally { inflight.current.delete(key); }
        });
        inflight.current.set(key, task);
        queue.current = task;
        return task;
    };
    const generateBatch = async (items: PendingQuestion[]) => {
        if (batchRunning.current) return;
        batchRunning.current = true;
        setProgress({ done: 0, total: items.length });
        try {
            for (const [index, item] of items.entries()) {
                if (!mounted.current) break;
                await generate(item);
                if (mounted.current) setProgress({ done: index + 1, total: items.length });
            }
        } finally { batchRunning.current = false; }
    };
    return { stateFor: (item: PendingQuestion) => states[keyOf(item)] ?? {}, generate, generateBatch, progress };
}
