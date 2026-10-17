// src/services/NotificationService.ts
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { formatCurrencyAmount } from './CurrencyService';

// 1. REGISTER CHANNELS AND BUTTONS
export const setupNotificationCategories = async () => {
    if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('payment-alarms', {
            name: 'Payment Schedules',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#6200ee',
        });
        await Notifications.setNotificationChannelAsync('budget-alerts', {
            name: 'Budget Alerts',
            importance: Notifications.AndroidImportance.HIGH,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#ef4444',
        });
    }

    await Notifications.setNotificationCategoryAsync('PAYMENT_ACTION', [
        {
            identifier: 'ACCEPT',
            buttonTitle: 'Pay Now ✅',
            // --- CRITICAL FIX: Set to TRUE ---
            // Forces the app to open so React Native can safely execute the SQLite transaction!
            options: { opensAppToForeground: true }, 
        },
        {
            identifier: 'DELAY_1H',
            buttonTitle: 'Remind in 1 Hour ⏰',
            options: { opensAppToForeground: false }, // Delay can safely happen in background
        },
    ]);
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

    if (frequency === 'DAILY') return { seconds: 60 * 60 * 24, repeats: true, channelId: 'payment-alarms' };
    if (frequency === 'WEEKLY') return { seconds: 60 * 60 * 24 * 7, repeats: true, channelId: 'payment-alarms' };
    
    if (frequency === 'MONTHLY') {
        const nextMonth = new Date(safeDate);
        nextMonth.setMonth(nextMonth.getMonth() + 1);
        return { date: nextMonth, channelId: 'payment-alarms' }; 
    } 
    
    if (frequency === 'YEARLY') {
        const nextYear = new Date(safeDate);
        nextYear.setFullYear(nextYear.getFullYear() + 1);
        return { date: nextYear, channelId: 'payment-alarms' }; 
    }
    
    return { date: safeDate, channelId: 'payment-alarms' };
};

// 2. SCHEDULE THE INITIAL PAYMENT ALARM
export const schedulePaymentNotification = async (
    title: string, 
    amount: number, 
    date: Date, 
    frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'ONCE'
) => {
    let triggerTimestamp = date.getTime();
    const now = Date.now();

    if (triggerTimestamp <= now) {
        triggerTimestamp = now + 60000; 
    }

    const identifier = await Notifications.scheduleNotificationAsync({
        content: {
            title: "Payment Due! 💸",
            body: `Do you want to process ${title} for ${formatCurrencyAmount(amount)}?`,
            sound: true,
            categoryIdentifier: 'PAYMENT_ACTION', 
            data: { type: 'SCHEDULED_PAYMENT', title, amount },
        },
        trigger: { 
            type: 'date',
            date: triggerTimestamp,
            channelId: 'payment-alarms' 
        } as Notifications.NotificationTriggerInput,
    });
    
    return identifier;
};

// 3. SCHEDULE A 1-HOUR DELAY
export const scheduleDelayNotification = async (title: string, amount: number) => {
    const oneHourFromNow = Date.now() + (60 * 60 * 1000);

    await Notifications.scheduleNotificationAsync({
        content: {
            title: "Reminder! 💸",
            body: `Don't forget to process ${title} for ${formatCurrencyAmount(amount)}!`,
            sound: true,
            categoryIdentifier: 'PAYMENT_ACTION', 
            data: { type: 'SCHEDULED_PAYMENT', title, amount },
        },
        trigger: {
            type: 'date',
            date: oneHourFromNow,
            channelId: 'payment-alarms'
        } as Notifications.NotificationTriggerInput,
    });
};

export const cancelAllNotifications = async () => {
    await Notifications.cancelAllScheduledNotificationsAsync();
};