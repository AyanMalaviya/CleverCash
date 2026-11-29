import {
    advanceScheduleDate,
    buildUpcomingScheduleDates,
    getDaysInMonth,
} from '../../src/utils/scheduleDate';

describe('scheduleDate calculations', () => {
    it('computes days in month accurately across leap and non-leap years', () => {
        expect(getDaysInMonth(2024, 1)).toBe(29); // Feb 2024 leap
        expect(getDaysInMonth(2025, 1)).toBe(28); // Feb 2025 non-leap
        expect(getDaysInMonth(2026, 3)).toBe(30); // April
    });

    it('clamps month-end anchor dates in shorter months and restores anchor day in longer months', () => {
        const jan31 = new Date(2025, 0, 31, 9, 30, 0);
        const feb = advanceScheduleDate(jan31, 'MONTHLY', 31);
        expect(feb.getFullYear()).toBe(2025);
        expect(feb.getMonth()).toBe(1);
        expect(feb.getDate()).toBe(28);
        expect(feb.getHours()).toBe(9);
        expect(feb.getMinutes()).toBe(30);

        const mar = advanceScheduleDate(feb, 'MONTHLY', 31);
        expect(mar.getMonth()).toBe(2);
        expect(mar.getDate()).toBe(31);
    });

    it('advances daily, weekly, and yearly schedules accurately', () => {
        const leapDay = new Date(2024, 1, 29, 8, 0, 0);
        const nextYear = advanceScheduleDate(leapDay, 'YEARLY', 29);
        expect(nextYear.getFullYear()).toBe(2025);
        expect(nextYear.getMonth()).toBe(1);
        expect(nextYear.getDate()).toBe(28);

        const daily = advanceScheduleDate(new Date(2026, 5, 15, 7, 15, 0), 'DAILY');
        expect(daily.getDate()).toBe(16);

        const weekly = advanceScheduleDate(new Date(2026, 5, 15, 7, 15, 0), 'WEEKLY');
        expect(weekly.getDate()).toBe(22);
    });

    it('builds upcoming dates cleanly for ONCE and overdue recurring schedules', () => {
        const nowMs = new Date(2026, 10, 29, 10, 0, 0).getTime();

        expect(
            buildUpcomingScheduleDates(new Date(2026, 10, 28, 10, 0, 0), 'ONCE', 3, nowMs)
        ).toEqual([]);

        const oneFuture = buildUpcomingScheduleDates(new Date(2026, 11, 1, 10, 0, 0), 'ONCE', 3, nowMs);
        expect(oneFuture).toHaveLength(1);
        expect(oneFuture[0].getMonth()).toBe(11);
        expect(oneFuture[0].getDate()).toBe(1);

        const oldDaily = new Date(2026, 0, 1, 9, 45, 0);
        const nextDaily = buildUpcomingScheduleDates(oldDaily, 'DAILY', 2, nowMs);
        expect(nextDaily).toHaveLength(2);
        expect(nextDaily[0].getTime()).toBeGreaterThan(nowMs);
        expect(nextDaily[0].getDate()).toBe(30);
        expect(nextDaily[0].getHours()).toBe(9);
        expect(nextDaily[0].getMinutes()).toBe(45);
    });
});
