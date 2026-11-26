// src/services/NotificationService.ts
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { formatCurrencyAmount } from './CurrencyService';
import {
    processScheduledPayments,
    getPendingApprovals,
    approvePendingPayment,
    snoozePendingApproval,
    delayScheduledPayment,
    addTransaction,
} from '../database/services';
import { openDatabase } from '../database/db';
import { triggerAutoBackupAfterTransaction } from './AutoBackupService';
import { ScheduledPayment } from '../types/database';
import { logActivity } from './ActivityLogService';

export interface PaymentNotificationMetadata {
    [key: string]: unknown;
    type: 'SCHEDULED_PAYMENT';
    title: string;
    amount: number;
    scheduleId?: number;
    pendingId?: number;
    accountId?: number;
    categoryId?: number | null;
    paymentType?: 'INCOME' | 'EXPENSE';
}

// 1. REGISTER CHANNELS AND BUTTONS
export const setupNotificationCategories = async () => {
    if (Platform.OS === 'android') {
        try {
            await Notifications.setNotificationChannelAsync('payment-alarms', {
                name: 'Payment Schedules',
                description: 'Notifications and alarms for scheduled bills & recurring payments',
                importance: Notifications.AndroidImportance.MAX,
                vibrationPattern: [0, 250, 250, 250],
                lightColor: '#6200ee',
                lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
            });
            await Notifications.setNotificationChannelAsync('budget-alerts', {
                name: 'Budget Alerts',
                description: 'Alerts when category budget thresholds are crossed',
                importance: Notifications.AndroidImportance.HIGH,
                vibrationPattern: [0, 250, 250, 250],
                lightColor: '#ef4444',
            });
            await Notifications.setNotificationChannelAsync('salary-reminders', {
                name: 'Salary & Monthly Reminders',
                description: 'Monthly reminders on the 1st of every month to log your salary and plan your budget',
                importance: Notifications.AndroidImportance.HIGH,
                vibrationPattern: [0, 250, 250, 250],
                lightColor: '#10b981',
                lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
            });
            await Notifications.setNotificationChannelAsync('announcements', {
                name: 'Announcements & News',
                description: 'Important updates, news, and official announcements from CleverCash',
                importance: Notifications.AndroidImportance.HIGH,
                vibrationPattern: [0, 300, 200, 300],
                lightColor: '#8b5cf6',
            });
            await Notifications.setNotificationChannelAsync('group-activity', {
                name: 'Group & Split Activity',
                description: 'Notifications for shared group expenses, settlements, and member activity',
                importance: Notifications.AndroidImportance.HIGH,
                vibrationPattern: [0, 250, 250, 250],
                lightColor: '#10b981',
            });
            await Notifications.setNotificationChannelAsync('default', {
                name: 'General Notifications',
                importance: Notifications.AndroidImportance.DEFAULT,
                vibrationPattern: [0, 250, 250, 250],
                lightColor: '#6366f1',
            });
        } catch (e) {
            console.warn('[NotificationService] Error setting up notification channels:', e);
        }
    }

    try {
        await Notifications.setNotificationCategoryAsync('PAYMENT_ACTION', [
            {
                identifier: 'ACCEPT',
                buttonTitle: 'Pay Now ✅',
                options: { opensAppToForeground: true },
            },
            {
                identifier: 'DELAY_1H',
                buttonTitle: 'Remind in 1 Hour ⏰',
                options: { opensAppToForeground: true },
            },
        ]);

        await Notifications.setNotificationCategoryAsync('SALARY_REMINDER_CATEGORY', [
            {
                identifier: 'ADD_SALARY',
                buttonTitle: '💰 Log Salary',
                options: { opensAppToForeground: true },
            },
            {
                identifier: 'DISMISS_SALARY',
                buttonTitle: 'Later',
                options: { opensAppToForeground: false },
            },
        ]);
    } catch (e) {
        console.warn('[NotificationService] Error setting up notification categories:', e);
    }
};

// Helper for exact date scheduling with safety checks
const getTrigger = (
    date: Date,
    frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'ONCE'
): Notifications.NotificationTriggerInput => {
    const now = new Date();
    let safeDate = date;
    if (frequency === 'ONCE' && date.getTime() <= now.getTime()) {
        safeDate = new Date(now.getTime() + 5000); // Trigger within 5s if in past/now
    }

    if (frequency === 'DAILY') {
        return {
            type: Notifications.SchedulableTriggerInputTypes.DAILY,
            hour: safeDate.getHours(),
            minute: safeDate.getMinutes(),
            channelId: 'payment-alarms',
        };
    }
    if (frequency === 'WEEKLY') {
        // In Expo Notifications, Sunday is 1, Monday is 2, ..., Saturday is 7.
        // In JS Date, Sunday is 0, Monday is 1, ..., Saturday is 6.
        return {
            type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
            weekday: safeDate.getDay() + 1,
            hour: safeDate.getHours(),
            minute: safeDate.getMinutes(),
            channelId: 'payment-alarms',
        };
    }
    if (frequency === 'MONTHLY') {
        return {
            type: Notifications.SchedulableTriggerInputTypes.MONTHLY,
            day: safeDate.getDate(),
            hour: safeDate.getHours(),
            minute: safeDate.getMinutes(),
            channelId: 'payment-alarms',
        };
    }
    if (frequency === 'YEARLY') {
        return {
            type: Notifications.SchedulableTriggerInputTypes.YEARLY,
            day: safeDate.getDate(),
            month: safeDate.getMonth(),
            hour: safeDate.getHours(),
            minute: safeDate.getMinutes(),
            channelId: 'payment-alarms',
        };
    }

    return {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: safeDate,
        channelId: 'payment-alarms',
    };
};

// 2. SCHEDULE THE INITIAL PAYMENT ALARM
export const schedulePaymentNotification = async (
    title: string,
    amount: number,
    date: Date,
    frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'ONCE' = 'ONCE',
    extraData?: {
        scheduleId?: number;
        pendingId?: number;
        accountId?: number;
        categoryId?: number | null;
        paymentType?: 'INCOME' | 'EXPENSE';
    }
): Promise<string> => {
    let triggerDate = date;
    const now = new Date();

    if (triggerDate.getTime() <= now.getTime()) {
        triggerDate = new Date(now.getTime() + 60000);
    }

    const payload: PaymentNotificationMetadata = {
        type: 'SCHEDULED_PAYMENT',
        title,
        amount,
        scheduleId: extraData?.scheduleId,
        pendingId: extraData?.pendingId,
        accountId: extraData?.accountId,
        categoryId: extraData?.categoryId,
        paymentType: extraData?.paymentType || 'EXPENSE',
    };

    const trigger = getTrigger(triggerDate, frequency);

    const identifier = await Notifications.scheduleNotificationAsync({
        content: {
            title: 'Payment Due! 💸',
            body: `Do you want to process ${title} for ${formatCurrencyAmount(amount)}?`,
            sound: true,
            categoryIdentifier: 'PAYMENT_ACTION',
            data: payload,
        },
        trigger,
    });

    return identifier;
};

// 3. SCHEDULE A DELAY (1-HOUR DEFAULT OR CUSTOM DURATION)
export const scheduleDelayNotification = async (
    title: string,
    amount: number,
    delayMs: number = 60 * 60 * 1000,
    extraData?: {
        scheduleId?: number;
        pendingId?: number;
        accountId?: number;
        categoryId?: number | null;
        paymentType?: 'INCOME' | 'EXPENSE';
    }
): Promise<string> => {
    const targetDate = new Date(Date.now() + Math.max(5000, delayMs));

    const payload: PaymentNotificationMetadata = {
        type: 'SCHEDULED_PAYMENT',
        title,
        amount,
        scheduleId: extraData?.scheduleId,
        pendingId: extraData?.pendingId,
        accountId: extraData?.accountId,
        categoryId: extraData?.categoryId,
        paymentType: extraData?.paymentType || 'EXPENSE',
    };

    const identifier = await Notifications.scheduleNotificationAsync({
        content: {
            title: 'Payment Due! 💸',
            body: `Don't forget to process ${title} for ${formatCurrencyAmount(amount)}!`,
            sound: true,
            categoryIdentifier: 'PAYMENT_ACTION',
            data: payload,
        },
        trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: targetDate,
            channelId: 'payment-alarms',
        },
    });

    // Provide immediate silent confirmation notification
    try {
        const minutes = Math.round(delayMs / 60000);
        const timeText = minutes >= 60 ? `${(minutes / 60).toFixed(0)} hour${minutes >= 120 ? 's' : ''}` : `${minutes} minutes`;
        await Notifications.scheduleNotificationAsync({
            content: {
                title: 'Reminder Snoozed ⏰',
                body: `Payment reminder for ${title} (${formatCurrencyAmount(amount)}) snoozed for ${timeText}.`,
                sound: false,
                data: { type: 'NOTIFICATION_SNOOZE_CONFIRMATION' },
            },
            trigger: null,
        });
    } catch { /* ignore confirmation error */ }

    return identifier;
};

// 4. SCHEDULE CUSTOM DATE/TIME DELAY
export const scheduleCustomDelayNotification = async (
    title: string,
    amount: number,
    targetDate: Date,
    extraData?: {
        scheduleId?: number;
        pendingId?: number;
        accountId?: number;
        categoryId?: number | null;
        paymentType?: 'INCOME' | 'EXPENSE';
    }
): Promise<string> => {
    const delayMs = targetDate.getTime() - Date.now();
    return scheduleDelayNotification(title, amount, Math.max(5000, delayMs), extraData);
};

// 5. UNIFIED ACTION HANDLER FOR NOTIFICATION QUICK ACTIONS
export const handlePaymentNotificationAction = async (
    action: string,
    data: PaymentNotificationMetadata,
    notificationId?: string
): Promise<{ success: boolean; handled: boolean; message?: string }> => {
    if (!data || data.type !== 'SCHEDULED_PAYMENT') {
        return { success: false, handled: false };
    }

    if (notificationId) {
        await Notifications.dismissNotificationAsync(notificationId).catch(() => {});
    }

    if (action === 'ACCEPT') {
        try {
            const db = await openDatabase();
            await processScheduledPayments();
            const pending = await getPendingApprovals(false);

            let targetPending = data.pendingId ? pending.find((p) => p.id === data.pendingId) : null;
            if (!targetPending && data.scheduleId) {
                targetPending = pending.find((p) => p.schedule_id === data.scheduleId);
            }
            if (!targetPending) {
                targetPending = pending.find(
                    (p) => p.title === data.title && Math.abs(Number(p.amount) - Number(data.amount)) < 0.01
                );
            }

            if (targetPending) {
                await approvePendingPayment(targetPending.id);
            } else if (data.scheduleId) {
                // If schedule exists in scheduled_payments, process transaction and advance schedule
                const sched = await db.getFirstAsync<ScheduledPayment>(
                    'SELECT * FROM scheduled_payments WHERE id = ?',
                    [data.scheduleId]
                );
                if (sched) {
                    await db.execAsync('BEGIN TRANSACTION;');
                    try {
                        await db.runAsync(
                            `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, date) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                            [sched.amount, sched.type, sched.account_id, sched.category_id ?? null, sched.title, 'Approved Scheduled Payment', new Date().toISOString()]
                        );

                        const balanceModifier = sched.type === 'EXPENSE' ? -sched.amount : sched.amount;
                        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [balanceModifier, sched.account_id]);

                        if (sched.frequency === 'ONCE') {
                            await db.runAsync('UPDATE scheduled_payments SET is_active = 0 WHERE id = ?', [sched.id]);
                        } else {
                            const nextDate = new Date(sched.next_due_date);
                            if (sched.frequency === 'DAILY') nextDate.setDate(nextDate.getDate() + 1);
                            else if (sched.frequency === 'WEEKLY') nextDate.setDate(nextDate.getDate() + 7);
                            else if (sched.frequency === 'MONTHLY') nextDate.setMonth(nextDate.getMonth() + 1);
                            else if (sched.frequency === 'YEARLY') nextDate.setFullYear(nextDate.getFullYear() + 1);
                            await db.runAsync('UPDATE scheduled_payments SET next_due_date = ? WHERE id = ?', [nextDate.toISOString(), sched.id]);
                        }

                        await db.runAsync('DELETE FROM pending_approvals WHERE schedule_id = ?', [sched.id]);
                        await db.execAsync('COMMIT;');
                        triggerAutoBackupAfterTransaction();
                    } catch (err) {
                        await db.execAsync('ROLLBACK;');
                        throw err;
                    }
                } else if (data.accountId) {
                    await addTransaction(
                        Number(data.amount),
                        data.paymentType || 'EXPENSE',
                        Number(data.accountId),
                        data.title,
                        data.categoryId ?? null,
                        'Approved via Scheduled Payment Notification',
                        null,
                        new Date().toISOString()
                    );
                }
            } else if (data.accountId) {
                // Direct fallback
                await addTransaction(
                    Number(data.amount),
                    data.paymentType || 'EXPENSE',
                    Number(data.accountId),
                    data.title,
                    data.categoryId ?? null,
                    'Approved via Scheduled Payment Notification',
                    null,
                    new Date().toISOString()
                );
            }

            // Post confirmation notification
            await Notifications.scheduleNotificationAsync({
                content: {
                    title: 'Payment Approved! ✅',
                    body: `Your payment of ${formatCurrencyAmount(data.amount)} for ${data.title} was successfully processed.`,
                    sound: false,
                    data: { type: 'PAYMENT_APPROVED_CONFIRMATION' },
                },
                trigger: null,
            }).catch(() => {});

            return { success: true, handled: true, message: `Payment for ${data.title} approved.` };
        } catch (error: any) {
            console.error('[NotificationService] Quick action ACCEPT error:', error);
            return { success: false, handled: true, message: error?.message };
        }
    }

    if (action === 'DELAY_1H') {
        try {
            const delayMs = 60 * 60 * 1000;
            const newDueDate = new Date(Date.now() + delayMs).toISOString();

            if (data.pendingId) {
                await snoozePendingApproval(data.pendingId, newDueDate).catch(() => {});
            } else {
                const pending = await getPendingApprovals(false).catch(() => []);
                const match = pending.find(
                    (p) => (data.scheduleId && p.schedule_id === data.scheduleId) ||
                           (p.title === data.title && Math.abs(Number(p.amount) - Number(data.amount)) < 0.01)
                );
                if (match) {
                    await snoozePendingApproval(match.id, newDueDate).catch(() => {});
                }
            }

            if (data.scheduleId) {
                await delayScheduledPayment(data.scheduleId, newDueDate).catch(() => {});
            }

            await scheduleDelayNotification(data.title, Number(data.amount), delayMs, {
                scheduleId: data.scheduleId,
                pendingId: data.pendingId,
                accountId: data.accountId,
                categoryId: data.categoryId,
                paymentType: data.paymentType,
            });

            return { success: true, handled: true, message: `Payment reminder for ${data.title} delayed by 1 hour.` };
        } catch (error: any) {
            console.error('[NotificationService] Quick action DELAY_1H error:', error);
            return { success: false, handled: true, message: error?.message };
        }
    }

    return { success: false, handled: false };
};

export const cancelAllNotifications = async () => {
    await Notifications.cancelAllScheduledNotificationsAsync();
};

// ─── MONTHLY SALARY REMINDER (CUSTOMIZABLE DATE & TIME) ─────────────────────────────
export const SALARY_REMINDER_STORAGE_KEY = '@clevercash_salary_reminder_enabled';
export const SALARY_REMINDER_CONFIG_KEY = '@clevercash_salary_reminder_config';
export const SALARY_REMINDER_TAG = 'clevercash_monthly_salary_reminder';

export interface SalaryReminderConfig {
    enabled: boolean;
    dayOfMonth: number; // 1 - 31 (default 1)
    hour: number;       // 0 - 23 (default 9)
    minute: number;     // 0 - 59 (default 0)
    title: string;      // default "Salary"
}

export const DEFAULT_SALARY_REMINDER_CONFIG: SalaryReminderConfig = {
    enabled: true,
    dayOfMonth: 1,
    hour: 9,
    minute: 0,
    title: 'Salary',
};

/**
 * Returns ordinal suffix for day of month (e.g. 1st, 2nd, 3rd, 4th, 21st, 31st)
 */
export const getDayOrdinal = (n: number): string => {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

/**
 * Formats hour and minute into 12-hour AM/PM string (e.g. "09:00 AM")
 */
export const formatReminderTime = (hour: number, minute: number): string => {
    const period = hour >= 12 ? 'PM' : 'AM';
    const displayHour = hour % 12 === 0 ? 12 : hour % 12;
    const padMin = String(minute).padStart(2, '0');
    return `${displayHour}:${padMin} ${period}`;
};

/**
 * Loads the current salary reminder configuration from AsyncStorage.
 */
export const getSalaryReminderConfig = async (): Promise<SalaryReminderConfig> => {
    try {
        const json = await AsyncStorage.getItem(SALARY_REMINDER_CONFIG_KEY);
        if (json) {
            const parsed = JSON.parse(json);
            return {
                enabled: parsed.enabled ?? true,
                dayOfMonth: Math.min(31, Math.max(1, Number(parsed.dayOfMonth) || 1)),
                hour: Math.min(23, Math.max(0, Number(parsed.hour) ?? 9)),
                minute: Math.min(59, Math.max(0, Number(parsed.minute) ?? 0)),
                title: parsed.title?.trim() || 'Salary',
            };
        }
        // Fallback to legacy single key if set
        const legacyEnabled = await AsyncStorage.getItem(SALARY_REMINDER_STORAGE_KEY);
        if (legacyEnabled !== null) {
            return {
                ...DEFAULT_SALARY_REMINDER_CONFIG,
                enabled: legacyEnabled === 'true',
            };
        }
    } catch (e) {
        console.warn('[NotificationService] Failed to get salary reminder config:', e);
    }
    return DEFAULT_SALARY_REMINDER_CONFIG;
};

/**
 * Saves and applies updated salary reminder settings, immediately rescheduling notifications.
 */
export const saveSalaryReminderConfig = async (config: Partial<SalaryReminderConfig>): Promise<SalaryReminderConfig> => {
    const current = await getSalaryReminderConfig();
    const updated: SalaryReminderConfig = {
        enabled: config.enabled !== undefined ? config.enabled : current.enabled,
        dayOfMonth: config.dayOfMonth !== undefined ? Math.min(31, Math.max(1, config.dayOfMonth)) : current.dayOfMonth,
        hour: config.hour !== undefined ? Math.min(23, Math.max(0, config.hour)) : current.hour,
        minute: config.minute !== undefined ? Math.min(59, Math.max(0, config.minute)) : current.minute,
        title: config.title !== undefined && config.title.trim() ? config.title.trim() : current.title,
    };

    try {
        await AsyncStorage.setItem(SALARY_REMINDER_CONFIG_KEY, JSON.stringify(updated));
        await AsyncStorage.setItem(SALARY_REMINDER_STORAGE_KEY, updated.enabled ? 'true' : 'false');
        if (updated.enabled) {
            await scheduleMonthlySalaryReminder(true, updated);
        } else {
            await cancelSalaryReminder();
        }
        if (updated.enabled !== current.enabled) {
            await logActivity({
                category: 'NOTIFICATION',
                action: updated.enabled ? 'SALARY_REMINDER_ON' : 'SALARY_REMINDER_OFF',
                title: `Monthly ${updated.title} Reminder turned ${updated.enabled ? 'ON' : 'OFF'}`,
                details: updated.enabled
                    ? `Scheduled on ${getDayOrdinal(updated.dayOfMonth)} of every month at ${formatReminderTime(updated.hour, updated.minute)}.`
                    : `Monthly ${updated.title.toLowerCase()} payday reminder paused.`,
                previousValue: current.enabled ? 'ON' : 'OFF',
                newValue: updated.enabled ? 'ON' : 'OFF',
                source: 'Notification Settings',
            });
        } else if (
            updated.dayOfMonth !== current.dayOfMonth ||
            updated.hour !== current.hour ||
            updated.minute !== current.minute ||
            updated.title !== current.title
        ) {
            await logActivity({
                category: 'NOTIFICATION',
                action: 'SALARY_REMINDER_CUSTOMIZED',
                title: `Payday Reminder updated (${updated.title})`,
                details: `Scheduled on ${getDayOrdinal(updated.dayOfMonth)} at ${formatReminderTime(updated.hour, updated.minute)}.`,
                source: 'Notification Settings',
            });
        }
    } catch (e) {
        console.warn('[NotificationService] Failed to save salary reminder config:', e);
    }
    return updated;
};

/**
 * Checks if the monthly salary reminder is enabled. Defaults to true.
 */
export const isSalaryReminderEnabled = async (): Promise<boolean> => {
    const config = await getSalaryReminderConfig();
    return config.enabled;
};

/**
 * Cancels any currently scheduled monthly salary reminder notification.
 */
export const cancelSalaryReminder = async (): Promise<void> => {
    try {
        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        for (const notif of scheduled) {
            const data = notif.content.data as any;
            if (data?.type === 'SALARY_REMINDER' || notif.identifier.includes(SALARY_REMINDER_TAG)) {
                await Notifications.cancelScheduledNotificationAsync(notif.identifier).catch(() => {});
            }
        }
    } catch (e) {
        console.warn('[NotificationService] Failed to cancel salary reminder:', e);
    }
};

/**
 * Schedules a recurring monthly notification for the user's customized payday date and time.
 * Does not create duplicates if one is already scheduled.
 */
export const scheduleMonthlySalaryReminder = async (
    forceRefresh: boolean = false,
    customConfig?: SalaryReminderConfig
): Promise<string | null> => {
    try {
        const config = customConfig || await getSalaryReminderConfig();
        if (!config.enabled) {
            await cancelSalaryReminder();
            return null;
        }

        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        const existing = scheduled.find((n) => {
            const data = n.content.data as any;
            return data?.type === 'SALARY_REMINDER' || n.identifier.includes(SALARY_REMINDER_TAG);
        });

        if (existing && !forceRefresh) {
            return existing.identifier;
        }

        if (existing) {
            await Notifications.cancelScheduledNotificationAsync(existing.identifier).catch(() => {});
        }

        const titleText = config.title || 'Salary';
        const dayOrdinal = getDayOrdinal(config.dayOfMonth);

        const identifier = await Notifications.scheduleNotificationAsync({
            content: {
                title: `Received the ${titleText}? 💰🎉`,
                body: `It's the ${dayOrdinal}! Tap to record your ${titleText.toLowerCase()} and set your monthly budget.`,
                sound: true,
                categoryIdentifier: 'SALARY_REMINDER_CATEGORY',
                data: {
                    type: 'SALARY_REMINDER',
                    screen: 'AddTransaction',
                    prefilledType: 'INCOME',
                    prefilledTitle: titleText,
                },
            },
            trigger: {
                type: Notifications.SchedulableTriggerInputTypes.MONTHLY,
                day: config.dayOfMonth,
                hour: config.hour,
                minute: config.minute,
                channelId: 'salary-reminders',
            },
        });

        return identifier;
    } catch (e) {
        console.warn('[NotificationService] Failed to schedule monthly salary reminder:', e);
        return null;
    }
};

/**
 * Enables or disables the monthly salary reminder.
 */
export const setSalaryReminderEnabled = async (enabled: boolean): Promise<void> => {
    await saveSalaryReminderConfig({ enabled });
};

/**
 * Triggers an immediate test/preview salary notification using the current customization settings.
 */
export const triggerTestSalaryNotification = async (customConfig?: SalaryReminderConfig): Promise<void> => {
    const config = customConfig || await getSalaryReminderConfig();
    const titleText = config.title || 'Salary';
    const dayOrdinal = getDayOrdinal(config.dayOfMonth);

    await Notifications.scheduleNotificationAsync({
        content: {
            title: `Received the ${titleText}? 💰🎉 (Preview)`,
            body: `It's the ${dayOrdinal}! Tap "+ Log ${titleText}" below to record your income and budget.`,
            sound: true,
            categoryIdentifier: 'SALARY_REMINDER_CATEGORY',
            data: {
                type: 'SALARY_REMINDER',
                screen: 'AddTransaction',
                prefilledType: 'INCOME',
                prefilledTitle: titleText,
            },
        },
        trigger: {
            channelId: 'salary-reminders',
        },
    });
};
