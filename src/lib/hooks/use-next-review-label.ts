"use client";

import { useLanguage } from '@/contexts/LanguageContext';
import { useTimeZone } from '@/contexts/TimeZoneContext';
import { formatDateTime, shiftCalendarDate } from '@/lib/date-time';

/** 复习间隔因题而异，按实际排定的日期说“明天再见”或“12月29日再见”。 */
export function useNextReviewLabel() {
    const { t } = useLanguage();
    const { timeZone } = useTimeZone();
    return (nextReviewAt: string) => {
        const day = (value: Date | string) => formatDateTime(value, 'yyyy-MM-dd', timeZone);
        const isTomorrow = day(nextReviewAt) === day(shiftCalendarDate(new Date(), timeZone, 1));
        return t.review.nextOn.replace('{date}', isTomorrow ? t.review.tomorrowDate : formatDateTime(nextReviewAt, t.detail.reviewDateFormat, timeZone));
    };
}
