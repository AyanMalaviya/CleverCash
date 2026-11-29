// src/utils/scheduleDate.ts

export type ScheduleFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'ONCE';

/**
 * Returns the number of calendar days in the given 0-based month and year.
 */
export const getDaysInMonth = (year: number, monthIndex: number): number => {
    return new Date(year, monthIndex + 1, 0).getDate();
};

/**
 * Advances a scheduled date by one period according to frequency.
 * Clamps month-end days (29/30/31) using optional `anchorDay` so shorter months
 * do not overflow into the next month and subsequent months return to the anchor day.
 */
export const advanceScheduleDate = (
    baseDate: Date,
    frequency: string,
    anchorDay?: number
): Date => {
    const next = new Date(baseDate.getTime());
    const freq = (frequency || '').toUpperCase();
    const targetDay = anchorDay ?? baseDate.getDate();

    if (freq === 'DAILY') {
        next.setDate(next.getDate() + 1);
    } else if (freq === 'WEEKLY') {
        next.setDate(next.getDate() + 7);
    } else if (freq === 'MONTHLY') {
        const nextMonthRaw = next.getMonth() + 1;
        const targetYear = next.getFullYear() + Math.floor(nextMonthRaw / 12);
        const targetMonth = nextMonthRaw % 12;
        const maxDay = getDaysInMonth(targetYear, targetMonth);
        next.setFullYear(targetYear, targetMonth, Math.min(targetDay, maxDay));
    } else if (freq === 'YEARLY') {
        const targetYear = next.getFullYear() + 1;
        const targetMonth = next.getMonth();
        const maxDay = getDaysInMonth(targetYear, targetMonth);
        next.setFullYear(targetYear, targetMonth, Math.min(targetDay, maxDay));
    }

    return next;
};

/**
 * Computes up to `count` future occurrence Dates for a schedule starting at `startDate`.
 * Preserves the time-of-day and anchor day even if `startDate` is already in the past.
 */
export const buildUpcomingScheduleDates = (
    startDate: Date,
    frequency: string,
    count: number,
    nowMs: number = Date.now()
): Date[] => {
    if (isNaN(startDate.getTime()) || count <= 0) return [];

    const freq = (frequency || 'ONCE').toUpperCase();
    if (freq === 'ONCE') {
        return startDate.getTime() > nowMs ? [new Date(startDate.getTime())] : [];
    }

    const anchorDay = startDate.getDate();
    let cursor = new Date(startDate.getTime());

    // Fast-forward daily schedules if far behind in the past while keeping exact local time-of-day
    if (freq === 'DAILY' && cursor.getTime() <= nowMs) {
        const msBehind = nowMs - cursor.getTime();
        const wholeDaysBehind = Math.floor(msBehind / (24 * 60 * 60 * 1000));
        if (wholeDaysBehind > 0) {
            cursor.setDate(cursor.getDate() + wholeDaysBehind);
        }
    } else if (freq === 'WEEKLY' && cursor.getTime() <= nowMs) {
        const msBehind = nowMs - cursor.getTime();
        const wholeWeeksBehind = Math.floor(msBehind / (7 * 24 * 60 * 60 * 1000));
        if (wholeWeeksBehind > 0) {
            cursor.setDate(cursor.getDate() + wholeWeeksBehind * 7);
        }
    }

    let guard = 0;
    while (cursor.getTime() <= nowMs && guard < 600) {
        cursor = advanceScheduleDate(cursor, freq, anchorDay);
        guard += 1;
    }

    if (cursor.getTime() <= nowMs) return [];

    const results: Date[] = [new Date(cursor.getTime())];
    for (let i = 1; i < count; i++) {
        cursor = advanceScheduleDate(cursor, freq, anchorDay);
        results.push(new Date(cursor.getTime()));
    }
    return results;
};
