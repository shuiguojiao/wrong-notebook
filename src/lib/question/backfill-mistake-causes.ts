import "server-only";

import type { User } from "@prisma/client";
import { getAIService } from "@/lib/ai";
import { parseErrorCode } from "@/lib/ai/error-classification";
import { consumeAiQuota, quotaRejectionCode } from "@/lib/ai-quota";
import { captureAiUsage } from "@/lib/ai-usage-context";
import { FINISHED_TASK_TTL_MS } from "@/lib/background-tasks";
import type { BackgroundTaskHandle } from "@/lib/background-tasks";
import { resolveNotebookScope, SUBJECT_DISPLAY_NAMES } from "@/lib/notebook-scope";
import { prisma } from "@/lib/prisma";
import { normalizeMistakeCause } from "./mistake-cause";
import { MISTAKE_CAUSE_BATCH_SIZE, toMistakeCauseInput } from "./mistake-cause-backfill";
import type { CauseBackfillStatus } from "./mistake-cause-backfill";

const jobs = new Map<string, CauseBackfillStatus>();
const jobKey = (userId: string, notebookId: string) => `${userId}:${notebookId}`;
export const emptyMistakeCause = { OR: [{ mistakeCause: null }, { mistakeCause: "" }] };

export function getCauseBackfillJob(userId: string, notebookId: string): CauseBackfillStatus | null {
    for (const [key, job] of jobs) {
        if (job.finishedAt && Date.now() - Date.parse(job.finishedAt) > FINISHED_TASK_TTL_MS) jobs.delete(key);
    }
    return jobs.get(jobKey(userId, notebookId)) ?? null;
}

export async function getCauseBackfillItems(userId: string, subjectId: string) {
    return prisma.errorItem.findMany({
        where: { userId, subjectId, ...emptyMistakeCause },
        select: { id: true, questionText: true, wrongAnswerText: true, answerText: true, mistakeAnalysis: true, mistakeStatus: true },
        orderBy: { id: "asc" },
    });
}

/** 首批额度已由路由检查；其余每批调用前重新检查授权及日/月额度，批次串行。 */
export function startCauseBackfillJob(
    user: User,
    notebook: { id: string; name: string; stage: string | null; subjectKey: string | null },
    items: Awaited<ReturnType<typeof getCauseBackfillItems>>,
    task: BackgroundTaskHandle,
): CauseBackfillStatus {
    const status: CauseBackfillStatus = {
        total: items.length, done: 0, updated: 0, unresolved: 0,
        running: items.length > 0, finishedAt: items.length ? null : new Date().toISOString(),
    };
    jobs.set(jobKey(user.id, notebook.id), status);
    task.setProgress(0, status.total, 0);
    const scope = resolveNotebookScope(notebook);
    const subject = scope?.subject ? SUBJECT_DISPLAY_NAMES[scope.subject] : notebook.name;
    const run = captureAiUsage(async () => {
        try {
            for (let offset = 0; offset < items.length; offset += MISTAKE_CAUSE_BATCH_SIZE) {
                if (offset > 0) {
                    // 后续批次重新读取授权，避免沿用发起时的授权快照。
                    const limited = await consumeAiQuota({ id: user.id, role: user.role }, "mistake_cause");
                    if (limited) {
                        status.error = await quotaRejectionCode(limited);
                        break;
                    }
                }
                const batch = items.slice(offset, offset + MISTAKE_CAUSE_BATCH_SIZE);
                const results = await getAIService().classifyMistakeCauses(batch.map(item => toMistakeCauseInput(item, subject)));
                const byId = new Map(results.map(result => [result.id, normalizeMistakeCause(result.mistakeCause)]));
                for (const item of batch) {
                    const mistakeCause = byId.get(item.id);
                    if (mistakeCause) {
                        // AI 等待期间可能已手工分类或移动错题，再次限定归属和空值。
                        const saved = await prisma.errorItem.updateMany({
                            where: { id: item.id, userId: user.id, subjectId: notebook.id, ...emptyMistakeCause },
                            data: { mistakeCause, reviewSyncedAt: null },
                        });
                        status.updated += saved.count;
                    }
                    status.done++;
                    task.setProgress(status.done, status.total, status.done - status.updated);
                }
            }
        } catch (error) {
            status.error = parseErrorCode(error);
        } finally {
            status.unresolved = status.total - status.updated;
            status.running = false;
            status.finishedAt = new Date().toISOString();
            task.setProgress(status.done, status.total, status.unresolved);
            if (status.error) task.fail(status.error);
            else task.succeed();
        }
    });
    void run();
    return { ...status };
}
