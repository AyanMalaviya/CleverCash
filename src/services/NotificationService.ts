// src/services/NotificationService.ts
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { formatCurrencyAmount } from './CurrencyService';
import {
    processScheduledPayments,
    getPendingApprovals,
    approvePendingPayment,
    snoozePendingApproval,
    delayScheduledPayment,
    addTransaction,
} from '../database/services';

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
        safeDate = new Date(now.getTime() + 60000);
    }

    if (frequency === 'DAILY') {
        return {
            type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
            seconds: 60 * 60 * 24,
            repeats: true,
            channelId: 'payment-alarms',
        };
    }
    if (frequency === 'WEEKLY') {
        return {
            type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
            seconds: 60 * 60 * 24 * 7,
            repeats: true,
            channelId: 'payment-alarms',
        };
    }
    if (frequency === 'MONTHLY') {
        const nextMonth = new Date(safeDate);
        nextMonth.setMonth(nextMonth.getMonth() + 1);
        return {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: nextMonth,
            channelId: 'payment-alarms',
        };
    }
    if (frequency === 'YEARLY') {
        const nextYear = new Date(safeDate);
        nextYear.setFullYear(nextYear.getFullYear() + 1);
        return {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: nextYear,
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
            await processScheduledPayments();
            const pending = await getPendingApprovals();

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
            } else if (data.accountId) {
                // Record transaction directly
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
                const pending = await getPendingApprovals().catch(() => []);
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
