"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiClient, ApiError } from "@/lib/api-client";
import { getApiErrorMessage, getErrorMessage } from "@/lib/error-message";
import type { CauseBackfillStatus } from "@/lib/question/mistake-cause-backfill";

interface BackfillProgress {
    notebook: number;
    notebooks: number;
    done: number;
    total: number;
    updated: number;
    unresolved: number;
}

/** 按错题本串行发起，单本任务由服务端继续执行；离开页面停止前端排队和轮询。 */
export function useCauseBackfill(notebookId?: string, onFinished?: () => void) {
    const [running, setRunning] = useState(false);
    const [progress, setProgress] = useState<BackfillProgress | null>(null);
    const [error, setError] = useState<string | null>(null);
    const controllerRef = useRef<AbortController | null>(null);
    const activeRef = useRef(false);
    const finishedRef = useRef(onFinished);
    useEffect(() => { finishedRef.current = onFinished; }, [onFinished]);

    const execute = useCallback(async (signal: AbortSignal, ids?: string[], resumed?: CauseBackfillStatus) => {
        let updated = 0;
        let unresolved = 0;
        let touched = false;
        try {
            const queue = ids ?? (await apiClient.get<{ id: string }[]>("/api/notebooks", { signal })).map(book => book.id);
            for (const [index, id] of queue.entries()) {
                if (signal.aborted) return;
                const url = `/api/notebooks/${encodeURIComponent(id)}/backfill-causes`;
                let job = index === 0 ? resumed : undefined;
                if (!job) {
                    try {
                        job = await apiClient.post<CauseBackfillStatus>(url, {}, { signal });
                    } catch (err) {
                        if (!(err instanceof ApiError) || err.status !== 409) throw err;
                        job = await apiClient.get<CauseBackfillStatus>(url, { signal });
                    }
                }
                touched = true;
                while (!signal.aborted) {
                    if (!job) throw new Error("SERVER_RESTARTED");
                    setProgress({ notebook: index + 1, notebooks: queue.length, done: job.done, total: job.total, updated: updated + job.updated, unresolved: unresolved + job.unresolved });
                    if (!job.running) break;
                    await new Promise<void>(resolve => {
                        const finish = () => { clearTimeout(timer); signal.removeEventListener("abort", finish); resolve(); };
                        const timer = setTimeout(finish, 2000);
                        signal.addEventListener("abort", finish, { once: true });
                    });
                    if (signal.aborted) return;
                    job = await apiClient.get<CauseBackfillStatus>(url, { signal });
                }
                if (job?.error) throw new Error(job.error);
                updated += job?.updated ?? 0;
                unresolved += job?.unresolved ?? 0;
            }
            if (!signal.aborted && !queue.length) setProgress({ notebook: 0, notebooks: 0, done: 0, total: 0, updated: 0, unresolved: 0 });
        } catch (err) {
            if (!signal.aborted) setError(getApiErrorMessage(err) ?? getErrorMessage(err));
        } finally {
            if (!signal.aborted) {
                activeRef.current = false;
                setRunning(false);
                if (touched) finishedRef.current?.();
            }
        }
    }, []);

    const start = useCallback(() => {
        if (activeRef.current) return;
        activeRef.current = true;
        controllerRef.current?.abort();
        const controller = new AbortController();
        controllerRef.current = controller;
        setError(null);
        setProgress(null);
        setRunning(true);
        void execute(controller.signal, notebookId ? [notebookId] : undefined);
    }, [execute, notebookId]);

    // 进入错题本时恢复本机进程里仍在执行的任务，历史结果不重复触发刷新。
    useEffect(() => {
        const controller = new AbortController();
        controllerRef.current = controller;
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 切换错题本时重置界面状态，旧任务仍在后台继续
        setRunning(false);
        setProgress(null);
        setError(null);
        if (notebookId) {
            void apiClient.get<CauseBackfillStatus | null>(`/api/notebooks/${encodeURIComponent(notebookId)}/backfill-causes`, { signal: controller.signal })
                .then(job => {
                    if (!job?.running || controller.signal.aborted || activeRef.current) return;
                    activeRef.current = true;
                    setRunning(true);
                    void execute(controller.signal, [notebookId], job);
                }).catch(() => undefined);
        }
        return () => { controllerRef.current?.abort(); activeRef.current = false; };
    }, [execute, notebookId]);

    return { running, progress, error, start };
}
