import 'server-only';

import { readCoachLog } from '@/lib/chinese-coach';
import { readStudies, RETEST_DELAY_MS } from '@/lib/coach-study';
import { getAppTimeZone } from '@/lib/config';
import { formatDateTime } from '@/lib/date-time';
import { prisma } from '@/lib/prisma';
import { getDueReviews } from '@/lib/review-due';
import { shiftDay } from '@/lib/rewards/rules';
import { inferSubjectFromName } from '@/lib/tags/knowledge-tags';
import { getCompanionTemplate, matchCompanionKeys } from './catalog';
import type { CompanionEntry, CompanionSnapshot, CompanionTemplate } from './types';
import type { Language } from '@/lib/translations';

export function companionDay(now: Date) {
    return formatDateTime(now, 'yyyy-MM-dd', getAppTimeZone());
}

function hasPendingStudy(value: string | null) {
    if (!value) return false;
    try {
        const [latest] = readStudies(value);
        return !!latest && !latest.attempt?.result;
    } catch {
        // 非法或缺失的复测记录不能用来判断这道题是否适合讲解。
        return true;
    }
}

/** 从当天真实队列选课。只下发固定课例，不向伙伴页发送学生错答、题号或复测内容。 */
async function pickLessons(userId: string, language: Language, now: Date, recent: Set<string>) {
    const due = await getDueReviews(userId, undefined, now);
    if (!due.length) return [];
    const items = await prisma.errorItem.findMany({
        where: { userId, id: { in: due.map(item => item.id) }, answerText: { not: null },
            OR: [{ checkStatus: null }, { checkStatus: { in: ['none', 'pass', 'resolved'] } }] },
        select: {
            id: true, questionText: true, answerText: true, mistakeCause: true, mistakeLesson: true, coachStudy: true,
            subject: { select: { name: true, subjectKey: true } }, tags: { select: { name: true } },
            practiceRecords: {
                where: { userId, createdAt: { gt: new Date(now.getTime() - RETEST_DELAY_MS) },
                    OR: [{ coachLog: { not: null } }, { source: 'variant_review' }] },
                orderBy: { createdAt: 'desc' }, take: 1, select: { coachLog: true },
            },
        },
    });
    const byId = new Map(items.map(item => [item.id, item]));
    const offers = new Map<string, CompanionTemplate>();
    for (const { id } of due) {
        const item = byId.get(id);
        if (!item?.questionText?.trim() || !item.answerText?.trim() || hasPendingStudy(item.coachStudy)) continue;
        const subject = item.subject?.subjectKey || inferSubjectFromName(item.subject?.name ?? null);
        if (subject !== 'math' && subject !== 'english' && subject !== 'chinese') continue;
        // 语文换文复测和反思后的独立复测是两套记录，分别保护等待期。
        if (subject === 'chinese' && readCoachLog(item.practiceRecords[0]?.coachLog)?.start.status === 'revise') continue;
        if (offers.has(subject)) continue;
        const keys = matchCompanionKeys({ subject, tags: item.tags.map(tag => tag.name),
            question: item.questionText, cause: item.mistakeCause, lesson: item.mistakeLesson });
        const key = keys.find(candidate => !recent.has(candidate));
        const lesson = key && getCompanionTemplate(key, language);
        if (lesson) offers.set(subject, { ...lesson, letter: [] });
    }
    return [...offers.values()];
}

export async function companionSnapshot(userId: string, language: Language, now = new Date()): Promise<CompanionSnapshot> {
    const today = companionDay(now);
    const rows = await prisma.companionLesson.findMany({
        where: { userId, dayKey: { lte: today } }, orderBy: { dayKey: 'desc' },
        select: { dayKey: true, templateKey: true, readAt: true },
    });
    const entries = rows.flatMap<CompanionEntry>(({ dayKey, templateKey, readAt }) => {
        const lesson = getCompanionTemplate(templateKey, language);
        if (!lesson) return [];
        const { subject, title, souvenir, tip, flags } = lesson;
        const opensOn = shiftDay(dayKey, 2);
        return [{ dayKey, subject, title, souvenir, tip, flags, opensOn, read: !!readAt,
            letter: opensOn <= today ? lesson.letter : null }];
    });
    // 一周内不重复相同故事。没有合适的课例时允许休息。
    const cutoff = shiftDay(today, -7);
    const recent = new Set(rows.filter(row => row.dayKey > cutoff).map(row => row.templateKey));
    const offers = rows[0]?.dayKey === today ? [] : await pickLessons(userId, language, now, recent);
    return { today, entries, offers };
}

/** 每人每天只留一条。并发设备不能替换先完成的课，同一请求可在断线后安全重发。 */
export async function finishCompanionLesson(userId: string, dayKey: string, templateKey: string, now = new Date()) {
    if (dayKey !== companionDay(now)) return false;
    const where = { userId_dayKey: { userId, dayKey } };
    const prior = await prisma.companionLesson.findUnique({ where });
    if (prior) return prior.templateKey === templateKey;
    const { offers } = await companionSnapshot(userId, 'zh', now);
    if (offers.some(lesson => lesson.key === templateKey)) {
        try {
            await prisma.companionLesson.create({ data: { userId, dayKey, templateKey, createdAt: now } });
            return true;
        } catch (error) {
            if (!(error instanceof Error && 'code' in error && error.code === 'P2002')) throw error;
        }
    }
    return (await prisma.companionLesson.findUnique({ where }))?.templateKey === templateKey;
}

export async function markLetterRead(userId: string, dayKey: string, now = new Date()) {
    if (dayKey > shiftDay(companionDay(now), -2)) return false;
    const where = { userId, dayKey };
    await prisma.companionLesson.updateMany({ where: { ...where, readAt: null }, data: { readAt: now } });
    return !!await prisma.companionLesson.findUnique({ where: { userId_dayKey: where }, select: { id: true } });
}
