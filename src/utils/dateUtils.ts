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

