// src/utils/dateUtils.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseTxDate } from '../database/services';

export const TIMEZONE_STORAGE_KEY = '@app_timezone';
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export interface TimezoneOption {
    label: string;
    value: string;
    offset: string;
}

export const TIMEZONE_OPTIONS: TimezoneOption[] = [
    { label: 'India Standard Time (IST)', value: 'Asia/Kolkata', offset: 'UTC+05:30' },
    { label: 'Coordinated Universal Time (UTC)', value: 'UTC', offset: 'UTC+00:00' },
    { label: 'US Eastern Time (EST/EDT)', value: 'America/New_York', offset: 'UTC-05:00' },
    { label: 'US Pacific Time (PST/PDT)', value: 'America/Los_Angeles', offset: 'UTC-08:00' },
    { label: 'British Time (GMT/BST)', value: 'Europe/London', offset: 'UTC+00:00' },
    { label: 'Central European Time (CET/CEST)', value: 'Europe/Paris', offset: 'UTC+01:00' },
    { label: 'Gulf Standard Time (GST - Dubai)', value: 'Asia/Dubai', offset: 'UTC+04:00' },
    { label: 'Singapore Time (SGT)', value: 'Asia/Singapore', offset: 'UTC+08:00' },
    { label: 'Japan Standard Time (JST)', value: 'Asia/Tokyo', offset: 'UTC+09:00' },
    { label: 'Australian Eastern Time (AEST/AEDT)', value: 'Australia/Sydney', offset: 'UTC+10:00' },
];

let cachedTimezone = DEFAULT_TIMEZONE;

export const loadStoredTimezone = async (): Promise<string> => {
    try {
        const saved = await AsyncStorage.getItem(TIMEZONE_STORAGE_KEY);
        if (saved) {
            cachedTimezone = saved;
            return saved;
        }
    } catch {
        // fallback
    }
    cachedTimezone = DEFAULT_TIMEZONE;
    return DEFAULT_TIMEZONE;
};

export const saveAppTimezone = async (tz: string): Promise<void> => {
    cachedTimezone = tz;
    await AsyncStorage.setItem(TIMEZONE_STORAGE_KEY, tz);
};

export const getCachedTimezone = (): string => cachedTimezone;

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/**
 * Formats date as DD/MM/YYYY in the given timezone (or cached timezone).
 */
export const formatTxDate = (dateVal: any, tz: string = cachedTimezone): string => {
    const d = parseTxDate(dateVal);
    try {
        const formatter = new Intl.DateTimeFormat('en-IN', {
            timeZone: tz,
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
        });
        return formatter.format(d);
    } catch {
        const dd = String(d.getDate()).padStart(2, '0');
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const yyyy = d.getFullYear();
        return `${dd}/${mm}/${yyyy}`;
    }
};

/**
 * Formats date and time as DD MMM YYYY, hh:mm AM/PM in the given timezone.
 */
export const formatTxDateTime = (dateVal: any, tz: string = cachedTimezone): string => {
    const d = parseTxDate(dateVal);
    try {
        const parts = new Intl.DateTimeFormat('en-IN', {
            timeZone: tz,
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
        }).formatToParts(d);

        let day = '', month = '', year = '', hour = '', minute = '', dayPeriod = '';
        for (const p of parts) {
            if (p.type === 'day') day = p.value;
            else if (p.type === 'month') month = p.value;
            else if (p.type === 'year') year = p.value;
            else if (p.type === 'hour') hour = p.value;
            else if (p.type === 'minute') minute = p.value;
            else if (p.type === 'dayPeriod') dayPeriod = p.value.toUpperCase();
        }
        return `${day} ${month} ${year}, ${hour}:${minute} ${dayPeriod}`;
    } catch {
        const dd = String(d.getDate()).padStart(2, '0');
        const mmm = MONTH_NAMES[d.getMonth()];
        const yyyy = d.getFullYear();
        const hours = d.getHours();
        const minutes = String(d.getMinutes()).padStart(2, '0');
        const ampm = hours >= 12 ? 'PM' : 'AM';
        const formattedHours = hours % 12 === 0 ? 12 : hours % 12;
        return `${dd} ${mmm} ${yyyy}, ${formattedHours}:${minutes} ${ampm}`;
    }
};

/**
 * Calculates 'Today', 'Yesterday', or 'DD MMM [YYYY]' relative to now in the specified timezone.
 */
export const getTxDateSeparatorLabel = (dateVal: any, tz: string = cachedTimezone): string => {
    const d = parseTxDate(dateVal);
    const now = new Date();

    const getParts = (date: Date) => {
        try {
            const parts = new Intl.DateTimeFormat('en-IN', {
                timeZone: tz,
                year: 'numeric',
                month: 'numeric',
                day: 'numeric',
            }).formatToParts(date);
            let y = 0, m = 0, day = 0;
            for (const p of parts) {
                if (p.type === 'year') y = parseInt(p.value, 10);
                else if (p.type === 'month') m = parseInt(p.value, 10);
                else if (p.type === 'day') day = parseInt(p.value, 10);
            }
            return { y, m, day };
        } catch {
            return { y: date.getFullYear(), m: date.getMonth() + 1, day: date.getDate() };
        }
    };

    const txP = getParts(d);
    const nowP = getParts(now);

    const txMidnight = new Date(Date.UTC(txP.y, txP.m - 1, txP.day)).getTime();
    const nowMidnight = new Date(Date.UTC(nowP.y, nowP.m - 1, nowP.day)).getTime();
    const diffDays = Math.round((nowMidnight - txMidnight) / (24 * 60 * 60 * 1000));

    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';

    const dd = String(txP.day).padStart(2, '0');
    const mmm = MONTH_NAMES[txP.m - 1] || '';
    if (txP.y === nowP.y) {
        return `${dd} ${mmm}`;
    }
    return `${dd} ${mmm} ${txP.y}`;
};

/**
 * Returns the UTC offset string formatted as '+HH:MM' or '-HH:MM' (e.g. '+05:30', '-04:00', '+00:00')
 * for the given timezone, taking daylight saving time into account.
 */
export const getTimezoneOffsetString = (timeZone: string = cachedTimezone, date: Date = new Date()): string => {
    try {
        const formatter = new Intl.DateTimeFormat('en-US', {
            timeZone,
            timeZoneName: 'longOffset',
        });
        const parts = formatter.formatToParts(date);
        const tzPart = parts.find((p) => p.type === 'timeZoneName')?.value;
        if (tzPart) {
            const match = tzPart.match(/GMT([+-]\d{2}:\d{2})/);
            if (match) return match[1];
            if (tzPart === 'GMT' || tzPart === 'UTC') return '+00:00';
        }
    } catch {}
    try {
        const utcDate = new Date(date.toLocaleString('en-US', { timeZone: 'UTC' }));
        const tzDate = new Date(date.toLocaleString('en-US', { timeZone }));
        const diffMinutes = Math.round((tzDate.getTime() - utcDate.getTime()) / 60000);
        const sign = diffMinutes >= 0 ? '+' : '-';
        const absMinutes = Math.abs(diffMinutes);
        const hours = String(Math.floor(absMinutes / 60)).padStart(2, '0');
        const minutes = String(absMinutes % 60).padStart(2, '0');
        return `${sign}${hours}:${minutes}`;
    } catch {
        return '+00:00';
    }
};

/**
 * Returns full friendly label for the given timezone (e.g. "India Standard Time (IST)")
 */
export const getTimezoneDisplay = (tz: string = cachedTimezone): string => {
    const opt = TIMEZONE_OPTIONS.find((t) => t.value === tz);
    return opt?.label || tz;
};

/**
 * Returns short abbreviation code for the given timezone (e.g. "IST", "EST", "UTC")
 */
export const getTimezoneShortCode = (tz: string = cachedTimezone): string => {
    const opt = TIMEZONE_OPTIONS.find((t) => t.value === tz);
    if (opt) {
        const match = opt.label.match(/\(([^)]+)\)/);
        if (match) return match[1];
    }
    return tz;
};

export interface LocalTimeDetails {
    localDate: string; // YYYY-MM-DD
    localTime: string; // HH:mm:ss
    localTime12h: string; // hh:mm AM/PM
    dayOfWeek: string; // Friday
    startOfWeekDate: string; // YYYY-MM-DD (Monday)
    startOfMonthDate: string; // YYYY-MM-01
    startOfYearDate: string; // YYYY-01-01
    sevenDaysAgoDate: string; // YYYY-MM-DD
    thirtyDaysAgoDate: string; // YYYY-MM-DD
    offset: string; // +05:30
    tzDisplay: string; // India Standard Time (IST)
    tzShortCode: string; // IST
}

/**
 * Computes all localized date/time anchors for the user's selected timezone.
 */
export const getUserLocalTimeDetails = (tz: string = cachedTimezone, now: Date = new Date()): LocalTimeDetails => {
    let year = now.getFullYear();
    let month = String(now.getMonth() + 1).padStart(2, '0');
    let day = String(now.getDate()).padStart(2, '0');
    let hour = String(now.getHours()).padStart(2, '0');
    let minute = String(now.getMinutes()).padStart(2, '0');
    let second = String(now.getSeconds()).padStart(2, '0');

    try {
        const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
        });
        const parts = formatter.formatToParts(now);
        const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';
        year = parseInt(getPart('year'), 10) || year;
        month = getPart('month') || month;
        day = getPart('day') || day;
        hour = getPart('hour') || hour;
        minute = getPart('minute') || minute;
        second = getPart('second') || second;
    } catch {}

    const localDate = `${year}-${month}-${day}`;
    const localTime = `${hour}:${minute}:${second}`;

    const numH = parseInt(hour, 10);
    const ampm = numH >= 12 ? 'PM' : 'AM';
    const h12 = numH % 12 === 0 ? 12 : numH % 12;
    const localTime12h = `${String(h12).padStart(2, '0')}:${minute} ${ampm}`;

    let dayOfWeek = 'Today';
    try {
        const dayFormatter = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' });
        dayOfWeek = dayFormatter.format(now);
    } catch {
        const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        dayOfWeek = days[now.getDay()];
    }

    const localRef = new Date(year, parseInt(month, 10) - 1, parseInt(day, 10));
    const dayNum = (localRef.getDay() + 6) % 7; // Monday = 0
    const startOfWeek = new Date(localRef);
    startOfWeek.setDate(localRef.getDate() - dayNum);
    const startOfWeekDate = `${startOfWeek.getFullYear()}-${String(startOfWeek.getMonth() + 1).padStart(2, '0')}-${String(startOfWeek.getDate()).padStart(2, '0')}`;

    const startOfMonthDate = `${year}-${month}-01`;
    const startOfYearDate = `${year}-01-01`;

    const sevenDaysAgo = new Date(localRef);
    sevenDaysAgo.setDate(localRef.getDate() - 7);
    const sevenDaysAgoDate = `${sevenDaysAgo.getFullYear()}-${String(sevenDaysAgo.getMonth() + 1).padStart(2, '0')}-${String(sevenDaysAgo.getDate()).padStart(2, '0')}`;

    const thirtyDaysAgo = new Date(localRef);
    thirtyDaysAgo.setDate(localRef.getDate() - 30);
    const thirtyDaysAgoDate = `${thirtyDaysAgo.getFullYear()}-${String(thirtyDaysAgo.getMonth() + 1).padStart(2, '0')}-${String(thirtyDaysAgo.getDate()).padStart(2, '0')}`;

    const offset = getTimezoneOffsetString(tz, now);
    const tzDisplay = getTimezoneDisplay(tz);
    const tzShortCode = getTimezoneShortCode(tz);

    return {
        localDate,
        localTime,
        localTime12h,
        dayOfWeek,
        startOfWeekDate,
        startOfMonthDate,
        startOfYearDate,
        sevenDaysAgoDate,
        thirtyDaysAgoDate,
        offset,
        tzDisplay,
        tzShortCode,
    };
};

/**
 * Converts a UTC ISO date string (e.g. '2026-10-30T09:20:00.000Z') to local datetime 'YYYY-MM-DD HH:mm:ss'
 * in the specified user timezone.
 */
export const convertUtcIsoToLocal = (isoString: string, tz: string = cachedTimezone): string => {
    try {
        const d = parseTxDate(isoString);
        const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: tz,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
        });
        const parts = formatter.formatToParts(d);
        const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '';
        return `${getPart('year')}-${getPart('month')}-${getPart('day')} ${getPart('hour')}:${getPart('minute')}:${getPart('second')}`;
    } catch {
        return isoString;
    }
};

