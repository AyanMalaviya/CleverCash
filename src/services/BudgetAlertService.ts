// src/services/BudgetAlertService.ts
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { openDatabase } from '../database/db';
import { parseTxDate } from '../utils/balanceTimeline';
import { formatCurrencyAmount } from './CurrencyService';
import { logActivity, logNotificationAlert } from './ActivityLogService';

const BUDGET_ALERTS_ENABLED_KEY = '@budget_crossing_notifications_enabled';

export const isBudgetAlertsEnabled = async (): Promise<boolean> => {
    try {
        const val = await AsyncStorage.getItem(BUDGET_ALERTS_ENABLED_KEY);
        // Enabled by default if not explicitly turned off
        return val === null ? true : val === 'true';
    } catch {
        return true;
    }
};

export const setBudgetAlertsEnabled = async (enabled: boolean): Promise<void> => {
    try {
        const prev = await isBudgetAlertsEnabled();
        await AsyncStorage.setItem(BUDGET_ALERTS_ENABLED_KEY, enabled ? 'true' : 'false');
        if (prev !== enabled) {
            await logActivity({
                category: 'NOTIFICATION',
                action: enabled ? 'BUDGET_ALERTS_ON' : 'BUDGET_ALERTS_OFF',
                title: `Budget Crossing Alerts turned ${enabled ? 'ON' : 'OFF'}`,
                details: enabled
                    ? 'Notifications active when spending hits 80% or 100% of category budgets.'
                    : 'Category budget limit alert notifications turned off.',
                previousValue: prev ? 'ON' : 'OFF',
                newValue: enabled ? 'ON' : 'OFF',
                source: 'Notifications & Alerts',
            });
        }
    } catch (err) {
        console.error('Failed to save budget alert setting:', err);
    }
};

interface BudgetRow {
    id: number;
    category_id: number;
    amount: number;
    period: 'WEEKLY' | 'MONTHLY' | 'YEARLY';
    category_name?: string;
}

interface TxRow {
    amount: number;
    type: string;
    date: string;
}

/**
 * Calculates start and end Date bounds and a deduplication key for a budget period.
 */
function getPeriodBoundsAndKey(period: 'WEEKLY' | 'MONTHLY' | 'YEARLY', refDate: Date = new Date()) {
    const year = refDate.getFullYear();
    const month = refDate.getMonth();
    const date = refDate.getDate();

    let startDate: Date;
    let endDate: Date;
    let periodKey: string;

    if (period === 'WEEKLY') {
        const dayOfWeek = refDate.getDay();
        const distToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
        startDate = new Date(year, month, date + distToMonday, 0, 0, 0, 0);
        endDate = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + 6, 23, 59, 59, 999);
        const mondayStr = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-${String(startDate.getDate()).padStart(2, '0')}`;
        periodKey = `week_${mondayStr}`;
    } else if (period === 'YEARLY') {
        startDate = new Date(year, 0, 1, 0, 0, 0, 0);
        endDate = new Date(year, 11, 31, 23, 59, 59, 999);
        periodKey = `year_${year}`;
    } else {
        // MONTHLY (default)
        startDate = new Date(year, month, 1, 0, 0, 0, 0);
        endDate = new Date(year, month + 1, 0, 23, 59, 59, 999);
        periodKey = `month_${year}-${String(month + 1).padStart(2, '0')}`;
    }

    return { startDate, endDate, periodKey };
}

/**
 * Checks if the newly recorded or updated transaction pushes spending past 80% or 100% of any budget.
 * Dispatches an immediate notification with sound and deep link if enabled, and prevents duplicate alerts.
 */
export const checkAndNotifyBudgetCrossing = async (categoryId?: number | null): Promise<void> => {
    if (!categoryId || isNaN(categoryId)) return;

    try {
        const enabled = await isBudgetAlertsEnabled();
        if (!enabled) return;

        const db = await openDatabase();

        // 1. Fetch any budgets set for this category
        const budgets = await db.getAllAsync<BudgetRow>(
            `SELECT b.id, b.category_id, b.amount, b.period, c.name as category_name
             FROM category_budgets b
             LEFT JOIN categories c ON b.category_id = c.id
             WHERE b.category_id = ?`,
            [Number(categoryId)]
        );

        if (!budgets || budgets.length === 0) return;

        // 2. Fetch expense transactions for this category using index-friendly type filter
        const txs = await db.getAllAsync<TxRow>(
            `SELECT amount, type, date FROM transactions 
             WHERE category_id = ? AND type IN ('EXPENSE', 'DEBIT', 'expense', 'debit')`,
            [Number(categoryId)]
        );

        const now = new Date();

        for (const budget of budgets) {
            if (!budget.amount || budget.amount <= 0) continue;

            const { startDate, endDate, periodKey } = getPeriodBoundsAndKey(budget.period, now);

            // Calculate spent within period
            let spent = 0;
            for (const tx of txs) {
                const txDate = parseTxDate(tx.date);
                if (!isNaN(txDate.getTime()) && txDate >= startDate && txDate <= endDate) {
                    spent += Math.abs(Number(tx.amount) || 0);
                }
            }

            const percentage = (spent / budget.amount) * 100;
            const categoryName = budget.category_name || 'Category';
            const periodLabel = budget.period.toLowerCase();

            // Threshold 1: Exceeded 100%
            if (percentage >= 100) {
                const exceededStorageKey = `@budget_alert_sent_${budget.id}_${periodKey}_EXCEEDED`;
                const alreadySent = await AsyncStorage.getItem(exceededStorageKey);

                if (!alreadySent) {
                    await sendBudgetNotification({
                        title: `🚨 Budget Exceeded: ${categoryName}`,
                        body: `You've spent ${formatCurrencyAmount(spent)} of your ${formatCurrencyAmount(budget.amount)} ${periodLabel} budget (${percentage.toFixed(0)}%).`,
                        categoryId: budget.category_id,
                        period: budget.period,
                        level: 'EXCEEDED',
                        dedupeKey: `budget_${budget.id}_${periodKey}_EXCEEDED`,
                        spent,
                        limit: budget.amount,
                        percentage,
                    });
                    await AsyncStorage.setItem(exceededStorageKey, 'true');
                }
            }
            // Threshold 2: Approaching Warning (>= 80% and < 100%)
            else if (percentage >= 80) {
                const warningStorageKey = `@budget_alert_sent_${budget.id}_${periodKey}_WARNING`;
                const alreadySent = await AsyncStorage.getItem(warningStorageKey);

                if (!alreadySent) {
                    await sendBudgetNotification({
                        title: `⚠️ Budget Warning: ${categoryName}`,
                        body: `You've used ${percentage.toFixed(0)}% of your ${periodLabel} budget (${formatCurrencyAmount(spent)} / ${formatCurrencyAmount(budget.amount)}).`,
                        categoryId: budget.category_id,
                        period: budget.period,
                        level: 'WARNING',
                        dedupeKey: `budget_${budget.id}_${periodKey}_WARNING`,
                        spent,
                        limit: budget.amount,
                        percentage,
                    });
                    await AsyncStorage.setItem(warningStorageKey, 'true');
                }
            } else {
                // If spending dropped below 80% (e.g. user reduced an amount or deleted an expense),
                // clear deduplication flags so user can receive alerts if they cross it again
                const warningStorageKey = `@budget_alert_sent_${budget.id}_${periodKey}_WARNING`;
                const exceededStorageKey = `@budget_alert_sent_${budget.id}_${periodKey}_EXCEEDED`;
                await Promise.all([
                    AsyncStorage.removeItem(warningStorageKey),
                    AsyncStorage.removeItem(exceededStorageKey),
                ]);
            }
        }
    } catch (err) {
        console.warn('checkAndNotifyBudgetCrossing failed:', err);
    }
};

interface SendNotifParams {
    title: string;
    body: string;
    categoryId: number;
    period: string;
    level: 'WARNING' | 'EXCEEDED';
    dedupeKey: string;
    spent: number;
    limit: number;
    percentage: number;
}

const sendBudgetNotification = async ({
    title,
    body,
    categoryId,
    period,
    level,
    dedupeKey,
    spent,
    limit,
    percentage,
}: SendNotifParams) => {
    try {
        await logNotificationAlert({
            action: level === 'EXCEEDED' ? 'BUDGET_EXCEEDED' : 'BUDGET_WARNING',
            title,
            details: body,
            delta: -spent,
            source: 'Budget Alert',
            dedupeKey,
            metadata: {
                type: 'BUDGET_ALERT',
                categoryId,
                period,
                level,
                spent,
                limit,
                percentage: Math.round(percentage),
            },
        });

        if (Platform.OS === 'android') {
            await Notifications.setNotificationChannelAsync('budget-alerts', {
                name: 'Budget Alerts',
                description: 'Alerts when category budget thresholds are crossed',
                importance: Notifications.AndroidImportance.HIGH,
                vibrationPattern: [0, 250, 250, 250],
                lightColor: '#ef4444',
            }).catch(() => {});
        }

        const { status } = await Notifications.getPermissionsAsync();
        if (status !== 'granted') {
            const requested = await Notifications.requestPermissionsAsync();
            if (requested.status !== 'granted') return;
        }

        await Notifications.scheduleNotificationAsync({
            content: {
                title,
                body,
                sound: true,
                data: {
                    type: 'BUDGET_ALERT',
                    categoryId,
                    period,
                    dedupeKey,
                },
            },
            trigger: {
                channelId: 'budget-alerts',
            },
        });
    } catch (err) {
        console.warn('Failed to schedule budget notification:', err);
    }
};

