import type { Language } from '@/lib/translations';

/** 服务器给出的是应用时区的日历日期，避免浏览器再做时区偏移。 */
export function companionDate(day: string, language: Language, weekday = false) {
    return new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en-US', {
        timeZone: 'UTC', month: 'long', day: 'numeric', weekday: weekday ? 'long' : undefined,
    }).format(new Date(day + 'T12:00:00Z'));
}
