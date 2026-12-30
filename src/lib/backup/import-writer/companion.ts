import "server-only";

import { getAppTimeZone } from "@/lib/config";
import { formatDateTime } from "@/lib/date-time";
import { shiftDay } from "@/lib/rewards/rules";
import type { ImportContext } from "./types";

/** 同一天以本机已经完成的课为准，不覆盖为另一课，也不把已读回信改回未读。 */
export async function importCompanionLessons(ctx: ImportContext): Promise<void> {
    const { tx, normalized, user, importAll } = ctx;
    const lessons = normalized.data.companionLessons;
    if (!lessons?.length) return;
    const now = new Date();
    const timeZone = getAppTimeZone();
    for (const lesson of lessons) {
        if (!importAll && lesson.userId !== normalized.data.user.id) continue;
        const userId = importAll ? lesson.userId : user.id;
        const { dayKey, templateKey, id } = lesson;
        const createdAt = new Date(lesson.createdAt);
        if (createdAt > now) continue;
        const read = lesson.readAt && new Date(lesson.readAt);
        const readAt = read && read <= now && read >= createdAt &&
            formatDateTime(read, 'yyyy-MM-dd', timeZone) >= shiftDay(dayKey, 2) ? read : null;
        const existing = await tx.companionLesson.findUnique({ where: { userId_dayKey: { userId, dayKey } } });
        if (existing) {
            if (readAt && !existing.readAt && existing.templateKey === templateKey && readAt >= existing.createdAt) {
                await tx.companionLesson.update({ where: { id: existing.id }, data: { readAt } });
            }
            continue;
        }
        // 跨实例导入可能与已有 ID 冲突，手账没有外部引用，可安全重分配。
        const taken = await tx.companionLesson.findUnique({ where: { id }, select: { id: true } });
        await tx.companionLesson.create({ data: { id: taken ? undefined : id, userId, dayKey, templateKey, createdAt, readAt } });
    }
}
