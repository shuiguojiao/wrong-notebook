import "server-only";

import { canCoach } from '@/lib/chinese-coach';
import { isRetestDue, readStudies } from '@/lib/coach-study';
import { prisma } from '@/lib/prisma';
import { reviewQuestionPreview } from '@/lib/question/review-preview';

/** 已满 48 小时、尚未完成批改的陌生题复测，按出题时间先后排列。 */
export async function getDueStudyRetests(userId: string, subjectId?: string, now = Date.now()) {
    const items = await prisma.errorItem.findMany({
        where: { userId, ...(subjectId ? { subjectId } : {}), coachStudy: { not: null } },
        select: { id: true, coachStudy: true, questionType: true, questionText: true, ocrText: true, answerText: true, wrongAnswerText: true,
            subject: { select: { name: true, subjectKey: true } } },
    });
    return items.flatMap(item => {
        // 与复测接口的前提一致，避免入口打开后无法作答。
        if (!canCoach(item) || !item.answerText?.trim() || !item.wrongAnswerText?.trim() || !(item.questionText || item.ocrText)?.trim()) return [];
        let history;
        // 单条记录损坏不影响今天页的其他内容。
        try { history = readStudies(item.coachStudy); } catch { return []; }
        if (!isRetestDue(history, now)) return [];
        return [{ id: item.id, date: history[0].date, ungraded: !!history[0].attempt, questionPreview: reviewQuestionPreview(item.questionText || item.ocrText) }];
    }).sort((a, b) => a.date.localeCompare(b.date)).map(({ id, ungraded, questionPreview }) => ({ id, ungraded, questionPreview }));
}
