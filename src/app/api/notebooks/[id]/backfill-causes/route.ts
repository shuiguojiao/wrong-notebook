import { NextResponse } from "next/server";
import { withUser } from "@/lib/api-handler";
import { notFound, taskAlreadyRunning } from "@/lib/api-errors";
import { consumeAiQuota } from "@/lib/ai-quota";
import { findRunningTask, reserveBackgroundTask } from "@/lib/background-tasks";
import { prisma } from "@/lib/prisma";
import { getCauseBackfillItems, getCauseBackfillJob, startCauseBackfillJob } from "@/lib/question/backfill-mistake-causes";

type RouteContext = { params: Promise<{ id: string }> };

export const GET = withUser<RouteContext>(async (_req, { user, params }) => {
    const { id } = await params;
    const notebook = await prisma.subject.findFirst({ where: { id, userId: user.id }, select: { id: true } });
    if (!notebook) return notFound();
    return NextResponse.json(getCauseBackfillJob(user.id, id));
});

export const POST = withUser<RouteContext>(async (_req, { user, params }) => {
    const { id } = await params;
    const notebook = await prisma.subject.findFirst({
        where: { id, userId: user.id }, select: { id: true, name: true, stage: true, subjectKey: true },
    });
    if (!notebook) return notFound();
    const target = `notebook:${id}:backfill-causes`;
    const task = reserveBackgroundTask({ userId: user.id, kind: "mistake_cause", target, subject: notebook.name, link: `/notebooks/${id}` });
    if (!task) return taskAlreadyRunning(findRunningTask(user.id, target) ?? { id: "", kind: "mistake_cause", startedAt: "", target });
    try {
        const items = await getCauseBackfillItems(user.id, id);
        if (items.length) {
            const limited = await consumeAiQuota(user, "mistake_cause");
            if (limited) {
                task.cancel();
                return limited;
            }
        }
        return NextResponse.json(startCauseBackfillJob(user, notebook, items, task), { status: 202 });
    } catch (error) {
        task.cancel();
        throw error;
    }
});
