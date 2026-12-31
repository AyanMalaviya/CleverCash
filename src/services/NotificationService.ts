// src/services/NotificationService.ts
import * as Notifications from 'expo-notifications';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Application from 'expo-application';
import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { formatCurrencyAmount } from './CurrencyService';
import { runChunkedIdleWork } from '../utils/idleTask';
import {
    getScheduledPayments,
    getPendingApprovals,
    approveScheduledPaymentFromNotification,
    skipScheduledPaymentFromNotification,
    snoozePendingApproval,
    delayScheduledPayment,
    parseTxDate,
} from '../database/services';
import { initializeDatabase } from '../database/db';
import {
    logActivity,
    logNotificationAlert,
    markNotificationsResolvedByPayment,
} from './ActivityLogService';
import {
    buildUpcomingScheduleDates,
    getDaysInMonth,
} from '../utils/scheduleDate';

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
    dueDate?: string;
    isImmediateGrace?: boolean;
    graceTriggerAt?: number;
}

export interface ScheduledSyncResult {
    permissionGranted: boolean;
    activeSchedules: number;
    scheduledAlarms: number;
}

const SCHEDULED_PAYMENT_PREFIX = 'scheduled_payment_';
const DELAYED_PENDING_PREFIX = 'delayed_pending_';

let categoriesInitPromise: Promise<void> | null = null;
let scheduledSyncInFlight: Promise<ScheduledSyncResult> | null = null;

const buildCleanPaymentPayload = (
    title: string,
    amount: number,
    extraData?: {
        scheduleId?: number;
        pendingId?: number;
        accountId?: number;
        categoryId?: number | null;
        paymentType?: 'INCOME' | 'EXPENSE';
        dueDate?: string;
        isImmediateGrace?: boolean;
        graceTriggerAt?: number;
    }
): PaymentNotificationMetadata => {
    const payload: PaymentNotificationMetadata = {
        type: 'SCHEDULED_PAYMENT',
        title,
        amount,
        paymentType: extraData?.paymentType || 'EXPENSE',
    };
    if (extraData?.scheduleId !== undefined) payload.scheduleId = extraData.scheduleId;
    if (extraData?.pendingId !== undefined) payload.pendingId = extraData.pendingId;
    if (extraData?.accountId !== undefined) payload.accountId = extraData.accountId;
    if (extraData?.categoryId !== undefined && extraData.categoryId !== null) {
        payload.categoryId = extraData.categoryId;
    }
    if (extraData?.dueDate) payload.dueDate = extraData.dueDate;
    if (extraData?.isImmediateGrace) {
        payload.isImmediateGrace = true;
        if (extraData.graceTriggerAt !== undefined) {
            payload.graceTriggerAt = extraData.graceTriggerAt;
        }
    }
    return payload;
};

const getDefaultOccurrenceCount = (frequency: string): number => {
    switch ((frequency || 'ONCE').toUpperCase()) {
        case 'DAILY':
            return 14;
        case 'WEEKLY':
            return 12;
        case 'MONTHLY':
            return 12;
        case 'YEARLY':
            return 3;
        default:
            return 1;
    }
};

// 1. REGISTER CHANNELS AND BUTTONS
export const setupNotificationCategories = async (force: boolean = false): Promise<void> => {
    if (!force && categoriesInitPromise) {
        return categoriesInitPromise;
    }

    categoriesInitPromise = (async () => {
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
                    description: 'Monthly reminders on your payday to log income and plan your budget',
                    importance: Notifications.AndroidImportance.HIGH,
                    vibrationPattern: [0, 250, 250, 250],
                    lightColor: '#10b981',
                    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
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
                    options: { opensAppToForeground: false },
                },
                {
                    identifier: 'DELAY_1H',
                    buttonTitle: 'Remind in 1 Hour ⏰',
                    options: { opensAppToForeground: false },
                },
                {
                    identifier: 'REJECT',
                    buttonTitle: 'Skip ❌',
                    options: { opensAppToForeground: false, isDestructive: true },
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
    })();

    return categoriesInitPromise;
};

/**
 * Cancels all OS-scheduled notifications belonging to a specific schedule ID.
 */
export const cancelNotificationsForSchedule = async (scheduleId: number): Promise<void> => {
    try {
        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        const schedulePrefix = `${SCHEDULED_PAYMENT_PREFIX}${scheduleId}_`;
        const delayPrefix = `${DELAYED_PENDING_PREFIX}sched_${scheduleId}_`;
        for (const notif of scheduled) {
            const data = notif.content.data as Record<string, unknown> | undefined;
            if (
                notif.identifier.startsWith(schedulePrefix) ||
                notif.identifier.startsWith(delayPrefix) ||
                data?.scheduleId === scheduleId
            ) {
                await Notifications.cancelScheduledNotificationAsync(notif.identifier).catch(() => {});
            }
        }
    } catch (e) {
        console.warn('[NotificationService] Failed to cancel notifications for schedule:', scheduleId, e);
    }
};

/**
 * Cancels all OS-scheduled snooze notifications belonging to a specific pending approval ID.
 */
export const cancelNotificationsForPending = async (pendingId: number): Promise<void> => {
    try {
        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        const pendingPrefix = `${DELAYED_PENDING_PREFIX}id_${pendingId}`;
        for (const notif of scheduled) {
            const data = notif.content.data as Record<string, unknown> | undefined;
            if (
                notif.identifier.startsWith(pendingPrefix) ||
                data?.pendingId === pendingId
            ) {
                await Notifications.cancelScheduledNotificationAsync(notif.identifier).catch(() => {});
            }
        }
    } catch (e) {
        console.warn('[NotificationService] Failed to cancel notifications for pending approval:', pendingId, e);
    }
};

// 2. SCHEDULE PAYMENT NOTIFICATIONS (DETERMINISTIC EXACT DATE TRIGGERS)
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
    },
    options?: {
        occurrenceLimit?: number;
        allowImmediatePastGrace?: boolean;
        skipCancelExisting?: boolean;
    }
): Promise<string> => {
    await setupNotificationCategories();

    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted') {
        return '';
    }

    if (extraData?.scheduleId !== undefined && !options?.skipCancelExisting) {
        await cancelNotificationsForSchedule(extraData.scheduleId);
    }

    const now = new Date();
    const limit = options?.occurrenceLimit ?? getDefaultOccurrenceCount(frequency);

    let triggerDates = buildUpcomingScheduleDates(date, frequency, limit, now.getTime());
    let isImmediateGrace = false;

    // If user just created/saved a one-time reminder whose time slipped slightly into the past,
    // trigger it in 5 seconds; for recurring, keep exact chosen time-of-day on next cycle.
    if (triggerDates.length === 0 && options?.allowImmediatePastGrace && frequency === 'ONCE') {
        triggerDates = [new Date(now.getTime() + 5000)];
        isImmediateGrace = true;
    }

    let firstIdentifier = '';
    for (let i = 0; i < triggerDates.length; i++) {
        const triggerDate = triggerDates[i];
        const deterministicId = extraData?.scheduleId !== undefined
            ? `${SCHEDULED_PAYMENT_PREFIX}${extraData.scheduleId}_${i}`
            : undefined;
        const occurrencePayload = buildCleanPaymentPayload(title, amount, {
            ...extraData,
            dueDate: triggerDate.toISOString(),
            ...(isImmediateGrace ? { isImmediateGrace: true, graceTriggerAt: triggerDate.getTime() } : {}),
        });

        try {
            const identifier = await Notifications.scheduleNotificationAsync({
                ...(deterministicId ? { identifier: deterministicId } : {}),
                content: {
                    title: 'Payment Due! 💸',
                    body: `Do you want to process ${title} for ${formatCurrencyAmount(amount)}?`,
                    sound: true,
                    categoryIdentifier: 'PAYMENT_ACTION',
                    data: occurrencePayload,
                },
                trigger: {
                    type: Notifications.SchedulableTriggerInputTypes.DATE,
                    date: triggerDate,
                    channelId: 'payment-alarms',
                },
            });
            if (!firstIdentifier) firstIdentifier = identifier;
        } catch (err) {
            console.warn('[NotificationService] Failed to schedule payment occurrence:', triggerDate.toISOString(), err);
        }
    }

    return firstIdentifier;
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
        dueDate?: string;
    }
): Promise<string> => {
    await setupNotificationCategories();

    const perm = await Notifications.getPermissionsAsync();
    if (perm.status !== 'granted') {
        return '';
    }

    const targetDate = new Date(Date.now() + Math.max(5000, delayMs));
    const payload = buildCleanPaymentPayload(title, amount, {
        ...extraData,
        dueDate: extraData?.dueDate || targetDate.toISOString(),
    });

    if (extraData?.pendingId !== undefined) {
        await cancelNotificationsForPending(extraData.pendingId);
    }

    const deterministicId = extraData?.pendingId !== undefined
        ? `${DELAYED_PENDING_PREFIX}id_${extraData.pendingId}`
        : extraData?.scheduleId !== undefined
            ? `${DELAYED_PENDING_PREFIX}sched_${extraData.scheduleId}`
            : undefined;

    const identifier = await Notifications.scheduleNotificationAsync({
        ...(deterministicId ? { identifier: deterministicId } : {}),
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

/**
 * Reconciles all active SQLite scheduled payments and snoozed pending approvals
 * against OS scheduled notifications. Fixes missing alarms after updates, restarts,
 * permission grants, pauses/resumes, and cloud/local backup restores.
 */
export const syncScheduledPaymentNotifications = async (): Promise<ScheduledSyncResult> => {
    if (scheduledSyncInFlight) {
        return scheduledSyncInFlight;
    }

    scheduledSyncInFlight = (async () => {
        try {
            await setupNotificationCategories();
            const perm = await Notifications.getPermissionsAsync();
            if (perm.status !== 'granted') {
                return { permissionGranted: false, activeSchedules: 0, scheduledAlarms: 0 };
            }

            const [schedules, allPending, existingScheduled] = await Promise.all([
                getScheduledPayments(),
                getPendingApprovals(false),
                Notifications.getAllScheduledNotificationsAsync(),
            ]);

            const activeSchedules = schedules.filter((s) => s.is_active === 1);
            const activeScheduleIds = new Set(activeSchedules.map((s) => s.id));
            const preservedGraceScheduleIds = new Set<number>();
            const nowMs = Date.now();
            const futurePendingMap = new Map(
                allPending
                    .filter((p) => parseTxDate(p.due_date).getTime() > nowMs + 2000)
                    .map((p) => [p.id, p])
            );

            // Cancel all existing SCHEDULED_PAYMENT notifications in idle-scheduled chunks,
            // preserving any newly armed 5-second grace trigger that hasn't fired yet.
            const toCancel = existingScheduled.filter((notif) => {
                const data = notif.content.data as Record<string, unknown> | undefined;
                const isManaged =
                    notif.identifier.startsWith(SCHEDULED_PAYMENT_PREFIX) ||
                    notif.identifier.startsWith(DELAYED_PENDING_PREFIX) ||
                    data?.type === 'SCHEDULED_PAYMENT';
                if (!isManaged) return false;

                const schedId = Number(data?.scheduleId);
                const graceAt = Number(data?.graceTriggerAt);
                if (
                    data?.isImmediateGrace &&
                    !isNaN(schedId) &&
                    activeScheduleIds.has(schedId) &&
                    !isNaN(graceAt) &&
                    graceAt > nowMs
                ) {
                    preservedGraceScheduleIds.add(schedId);
                    return false;
                }
                return true;
            });
            await runChunkedIdleWork(
                toCancel,
                async (notif) => {
                    await Notifications.cancelScheduledNotificationAsync(notif.identifier).catch(() => {});
                },
                { maxItemsPerSlice: 12, timeout: 1000 }
            );

            // Budget cap to stay well beneath Android's concurrent AlarmManager limit
            const perScheduleCap = activeSchedules.length > 0
                ? Math.max(1, Math.floor(200 / activeSchedules.length))
                : 1;

            let totalAlarms = preservedGraceScheduleIds.size;
            const pendingPayloads: {
                identifier: string;
                body: string;
                data: Record<string, unknown>;
                date: Date;
                logContext: string;
            }[] = [];

            for (const sched of activeSchedules) {
                if (preservedGraceScheduleIds.has(sched.id)) {
                    continue;
                }
                const freq = (sched.frequency || 'ONCE').toUpperCase() as
                    | 'DAILY'
                    | 'WEEKLY'
                    | 'MONTHLY'
                    | 'YEARLY'
                    | 'ONCE';
                const desiredCount = Math.min(getDefaultOccurrenceCount(freq), perScheduleCap);
                const nextDate = parseTxDate(sched.next_due_date);

                // Check if nextDate is valid and in the future
                if (!isNaN(nextDate.getTime())) {
                    const dates = buildUpcomingScheduleDates(nextDate, freq, desiredCount, nowMs);

                    for (let i = 0; i < dates.length; i++) {
                        const occurrenceDate = dates[i];
                        const occurrencePayload = buildCleanPaymentPayload(sched.title, sched.amount, {
                            scheduleId: sched.id,
                            accountId: sched.account_id,
                            categoryId: sched.category_id,
                            paymentType: sched.type,
                            dueDate: occurrenceDate.toISOString(),
                        });
                        pendingPayloads.push({
                            identifier: `${SCHEDULED_PAYMENT_PREFIX}${sched.id}_${i}`,
                            body: `Do you want to process ${sched.title} for ${formatCurrencyAmount(sched.amount)}?`,
                            data: occurrencePayload,
                            date: occurrenceDate,
                            logContext: `Sync schedule occurrence error: ${sched.id}`,
                        });
                    }
                }
            }

            // Include any future snoozed pending approvals whose due_date > now
            for (const pending of futurePendingMap.values()) {
                const dueDate = parseTxDate(pending.due_date);
                if (!isNaN(dueDate.getTime()) && dueDate.getTime() > nowMs + 2000) {
                    const payload = buildCleanPaymentPayload(pending.title, pending.amount, {
                        pendingId: pending.id,
                        scheduleId: pending.schedule_id,
                        accountId: pending.account_id,
                        categoryId: pending.category_id,
                        paymentType: pending.type,
                        dueDate: dueDate.toISOString(),
                    });
                    pendingPayloads.push({
                        identifier: `${DELAYED_PENDING_PREFIX}id_${pending.id}`,
                        body: `Don't forget to process ${pending.title} for ${formatCurrencyAmount(pending.amount)}!`,
                        data: payload,
                        date: dueDate,
                        logContext: `Sync snoozed pending error: ${pending.id}`,
                    });
                }
            }

            await runChunkedIdleWork(
                pendingPayloads,
                async (item) => {
                    try {
                        await Notifications.scheduleNotificationAsync({
                            identifier: item.identifier,
                            content: {
                                title: 'Payment Due! 💸',
                                body: item.body,
                                sound: true,
                                categoryIdentifier: 'PAYMENT_ACTION',
                                data: item.data,
                            },
                            trigger: {
                                type: Notifications.SchedulableTriggerInputTypes.DATE,
                                date: item.date,
                                channelId: 'payment-alarms',
                            },
                        });
                        totalAlarms += 1;
                    } catch (err) {
                        console.warn(`[NotificationService] ${item.logContext}`, err);
                    }
                },
                { maxItemsPerSlice: 8, timeout: 1000 }
            );

            return {
                permissionGranted: true,
                activeSchedules: activeSchedules.length,
                scheduledAlarms: totalAlarms,
            };
        } catch (err) {
            console.warn('[NotificationService] syncScheduledPaymentNotifications error:', err);
            return { permissionGranted: false, activeSchedules: 0, scheduledAlarms: 0 };
        } finally {
            scheduledSyncInFlight = null;
        }
    })();

    return scheduledSyncInFlight;
};

/**
 * Returns the count of currently armed OS payment schedule alarms.
 */
export const getScheduledPaymentAlertCount = async (): Promise<number> => {
    try {
        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        return scheduled.filter((n) => {
            const data = n.content.data as Record<string, unknown> | undefined;
            return (
                n.identifier.startsWith(SCHEDULED_PAYMENT_PREFIX) ||
                n.identifier.startsWith(DELAYED_PENDING_PREFIX) ||
                data?.type === 'SCHEDULED_PAYMENT'
            );
        }).length;
    } catch {
        return 0;
    }
};

// 5. UNIFIED ACTION HANDLER FOR NOTIFICATION QUICK ACTIONS
export interface PaymentNotificationActionResult {
    success: boolean;
    handled: boolean;
    alreadyProcessed?: boolean;
    message?: string;
}

const paymentActionInFlightMap = new Map<string, Promise<PaymentNotificationActionResult>>();

const buildPaymentActionDedupeKey = (
    action: string,
    data: PaymentNotificationMetadata,
    notificationId?: string
): string => {
    const scope =
        notificationId ||
        (data.pendingId !== undefined ? `pending_${data.pendingId}` : undefined) ||
        (data.scheduleId !== undefined ? `sched_${data.scheduleId}` : undefined) ||
        `${data.title}_${data.amount}`;
    return `${action}:${scope}`;
};

export const handlePaymentNotificationAction = async (
    action: string,
    data: PaymentNotificationMetadata,
    notificationId?: string
): Promise<PaymentNotificationActionResult> => {
    if (!data || data.type !== 'SCHEDULED_PAYMENT') {
        return { success: false, handled: false };
    }

    if (action !== 'ACCEPT' && action !== 'DELAY_1H' && action !== 'REJECT') {
        return { success: false, handled: false };
    }

    const inFlightKey = buildPaymentActionDedupeKey(action, data, notificationId);
    const existingPromise = paymentActionInFlightMap.get(inFlightKey);
    if (existingPromise) {
        return existingPromise;
    }

    const task = (async (): Promise<PaymentNotificationActionResult> => {
        if (notificationId) {
            await Notifications.dismissNotificationAsync(notificationId).catch(() => {});
        }

        if (typeof initializeDatabase === 'function') {
            await initializeDatabase();
        }

        const dueDate = typeof data.dueDate === 'string' && data.dueDate ? data.dueDate : undefined;

        if (action === 'ACCEPT') {
            try {
                const outcome = await approveScheduledPaymentFromNotification({
                    pendingId: data.pendingId !== undefined ? Number(data.pendingId) : undefined,
                    scheduleId: data.scheduleId !== undefined ? Number(data.scheduleId) : undefined,
                    accountId: data.accountId !== undefined ? Number(data.accountId) : undefined,
                    categoryId: data.categoryId ?? null,
                    title: data.title,
                    amount: Number(data.amount),
                    paymentType: data.paymentType,
                    dueDate,
                });

                // Re-sync OS alarms cleanly
                await syncScheduledPaymentNotifications().catch(() => {});

                await markNotificationsResolvedByPayment({
                    pendingId: outcome.pendingId ?? data.pendingId,
                    scheduleId: outcome.scheduleId ?? data.scheduleId,
                    resolvedAction: 'PAID',
                }).catch(() => {});

                if (outcome.status === 'ALREADY_PROCESSED') {
                    return {
                        success: true,
                        handled: true,
                        alreadyProcessed: true,
                        message: `Payment for ${outcome.title || data.title} was already processed.`,
                    };
                }

                await Notifications.scheduleNotificationAsync({
                    content: {
                        title: 'Payment Approved! ✅',
                        body: `Your payment of ${formatCurrencyAmount(outcome.amount)} for ${outcome.title} was successfully processed.`,
                        sound: false,
                        data: { type: 'PAYMENT_APPROVED_CONFIRMATION' },
                    },
                    trigger: Platform.OS === 'android' ? { channelId: 'default' } : null,
                }).catch(() => {});

                return {
                    success: true,
                    handled: true,
                    message: `Payment for ${outcome.title} approved.`,
                };
            } catch (error: any) {
                console.error('[NotificationService] Quick action ACCEPT error:', error);
                return {
                    success: false,
                    handled: true,
                    message: error?.message || 'Unable to process scheduled payment.',
                };
            }
        }

        if (action === 'REJECT') {
            try {
                const outcome = await skipScheduledPaymentFromNotification({
                    pendingId: data.pendingId !== undefined ? Number(data.pendingId) : undefined,
                    scheduleId: data.scheduleId !== undefined ? Number(data.scheduleId) : undefined,
                    accountId: data.accountId !== undefined ? Number(data.accountId) : undefined,
                    categoryId: data.categoryId ?? null,
                    title: data.title,
                    amount: Number(data.amount),
                    paymentType: data.paymentType,
                    dueDate,
                });

                await syncScheduledPaymentNotifications().catch(() => {});

                await markNotificationsResolvedByPayment({
                    pendingId: outcome.pendingId ?? data.pendingId,
                    scheduleId: outcome.scheduleId ?? data.scheduleId,
                    resolvedAction: 'SKIPPED',
                }).catch(() => {});

                if (outcome.status === 'ALREADY_PROCESSED') {
                    return {
                        success: true,
                        handled: true,
                        alreadyProcessed: true,
                        message: `Payment for ${outcome.title || data.title} was already resolved.`,
                    };
                }

                await Notifications.scheduleNotificationAsync({
                    content: {
                        title: 'Payment Skipped ⏭️',
                        body: `Skipped due occurrence of ${outcome.title} (${formatCurrencyAmount(outcome.amount)}).`,
                        sound: false,
                        data: { type: 'PAYMENT_SKIPPED_CONFIRMATION' },
                    },
                    trigger: Platform.OS === 'android' ? { channelId: 'default' } : null,
                }).catch(() => {});

                return {
                    success: true,
                    handled: true,
                    message: `Payment for ${outcome.title} skipped.`,
                };
            } catch (error: any) {
                console.error('[NotificationService] Quick action REJECT error:', error);
                return {
                    success: false,
                    handled: true,
                    message: error?.message || 'Unable to skip scheduled payment.',
                };
            }
        }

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
                dueDate: newDueDate,
            });
            await markNotificationsResolvedByPayment({
                pendingId: data.pendingId,
                scheduleId: data.scheduleId,
                resolvedAction: 'SNOOZED_1H',
            }).catch(() => {});

            return { success: true, handled: true, message: `Payment reminder for ${data.title} delayed by 1 hour.` };
        } catch (error: any) {
            console.error('[NotificationService] Quick action DELAY_1H error:', error);
            return { success: false, handled: true, message: error?.message || 'Unable to snooze reminder.' };
        }
    })().finally(() => {
        paymentActionInFlightMap.delete(inFlightKey);
    });

    paymentActionInFlightMap.set(inFlightKey, task);
    return task;
};

/**
 * Opens Android system notification, exact alarm, or battery-optimization settings
 * with a clean fallback to generic app settings on unsupported OEMs/platforms.
 */
export const openAndroidNotificationReliabilitySettings = async (
    target: 'notifications' | 'alarms' | 'battery'
): Promise<void> => {
    if (Platform.OS !== 'android') {
        await Linking.openSettings().catch(() => {});
        return;
    }

    const pkg = Application.applicationId || 'com.ayanmalaviya.CleverCash';
    try {
        if (target === 'alarms') {
            await IntentLauncher.startActivityAsync(
                IntentLauncher.ActivityAction.REQUEST_SCHEDULE_EXACT_ALARM,
                { data: `package:${pkg}` }
            );
            return;
        }
        if (target === 'battery') {
            await IntentLauncher.startActivityAsync(
                IntentLauncher.ActivityAction.IGNORE_BATTERY_OPTIMIZATION_SETTINGS
            );
            return;
        }
        await IntentLauncher.startActivityAsync(
            IntentLauncher.ActivityAction.APP_NOTIFICATION_SETTINGS,
            { extra: { 'android.provider.extra.APP_PACKAGE': pkg } }
        );
    } catch {
        await IntentLauncher.startActivityAsync(
            IntentLauncher.ActivityAction.APPLICATION_DETAILS_SETTINGS,
            { data: `package:${pkg}` }
        ).catch(() => Linking.openSettings().catch(() => {}));
    }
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
 * Formats hour and minute into 12-hour AM/PM string (e.g. "9:00 AM")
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
 * Schedules the next 6 monthly occurrences of the user's customized payday date and time
 * using exact DATE triggers (safe for day 29/30/31 in shorter months).
 */
export const scheduleMonthlySalaryReminder = async (
    forceRefresh: boolean = false,
    customConfig?: SalaryReminderConfig
): Promise<string | null> => {
    try {
        await setupNotificationCategories();
        const perm = await Notifications.getPermissionsAsync();
        if (perm.status !== 'granted') {
            return null;
        }

        const config = customConfig || await getSalaryReminderConfig();
        if (!config.enabled) {
            await cancelSalaryReminder();
            return null;
        }

        const scheduled = await Notifications.getAllScheduledNotificationsAsync();
        const existingSalary = scheduled.filter((n) => {
            const data = n.content.data as any;
            return data?.type === 'SALARY_REMINDER' || n.identifier.includes(SALARY_REMINDER_TAG);
        });

        if (existingSalary.length >= 2 && !forceRefresh) {
            return existingSalary[0].identifier;
        }

        await cancelSalaryReminder();

        const titleText = config.title || 'Salary';
        const dayOrdinal = getDayOrdinal(config.dayOfMonth);
        const now = new Date();

        let year = now.getFullYear();
        let month = now.getMonth();

        const makePaydayDate = (y: number, m: number) => {
            const maxDay = getDaysInMonth(y, m);
            return new Date(y, m, Math.min(config.dayOfMonth, maxDay), config.hour, config.minute, 0, 0);
        };

        let firstCandidate = makePaydayDate(year, month);
        if (firstCandidate.getTime() <= now.getTime()) {
            month += 1;
            if (month > 11) {
                month = 0;
                year += 1;
            }
            firstCandidate = makePaydayDate(year, month);
        }

        let firstIdentifier: string | null = null;
        for (let i = 0; i < 6; i++) {
            const mRaw = month + i;
            const y = year + Math.floor(mRaw / 12);
            const m = mRaw % 12;
            const triggerDate = i === 0 ? firstCandidate : makePaydayDate(y, m);

            const identifier = await Notifications.scheduleNotificationAsync({
                identifier: `${SALARY_REMINDER_TAG}_${i}`,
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
                    type: Notifications.SchedulableTriggerInputTypes.DATE,
                    date: triggerDate,
                    channelId: 'salary-reminders',
                },
            });
            if (!firstIdentifier) firstIdentifier = identifier;
        }

        return firstIdentifier;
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
 * Dispatches an immediate test notification on Android/iOS and logs it into
 * the Activity -> Notifications inbox so users can verify delivery & actions.
 */
export const sendTestNotification = async (): Promise<{ deliveredOsBanner: boolean }> => {
    await setupNotificationCategories();
    const dedupeKey = `test_${Date.now()}`;
    const title = 'CleverCash Notifications Active';
    const body = 'Scheduled payment alerts, budget warnings, and group updates will appear here.';

    await logNotificationAlert({
        action: 'TEST_NOTIFICATION',
        title,
        details: body,
        source: 'Notification Settings',
        dedupeKey,
        metadata: {
            type: 'TEST_NOTIFICATION',
            screen: 'NotificationSettings',
        },
    });

    try {
        const perm = await Notifications.getPermissionsAsync();
        let status = perm.status;
        if (status !== 'granted') {
            const req = await Notifications.requestPermissionsAsync();
            status = req.status;
        }
        if (status !== 'granted') {
            return { deliveredOsBanner: false };
        }

        await Notifications.scheduleNotificationAsync({
            content: {
                title: `🔔 ${title}`,
                body,
                sound: true,
                data: {
                    type: 'TEST_NOTIFICATION',
                    dedupeKey,
                },
            },
            trigger: Platform.OS === 'android' ? { channelId: 'default' } : null,
        });
        return { deliveredOsBanner: true };
    } catch (e) {
        console.warn('[NotificationService] Test notification failed:', e);
        return { deliveredOsBanner: false };
    }
};
