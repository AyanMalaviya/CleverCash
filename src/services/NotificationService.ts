// src/services/NotificationService.ts
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

// 1. REGISTER CHANNELS AND BUTTONS
export const setupNotificationCategories = async () => {
    // --- NEW: Force Android to allow loud, pop-up notifications ---
    if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('payment-alarms', {
            name: 'Payment Schedules',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#6200ee',
        });
    }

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
    ]);
};

// Helper for exact date scheduling with safety checks
const getTrigger = (
    date: Date, 
    frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'ONCE'
): Notifications.NotificationTriggerInput => {
    
    // --- NEW: Safety Check! If the user accidentally scheduled it in the past (even by 1 second), 
    // force it to fire in exactly 1 minute so it doesn't fail silently. ---
    const now = new Date();
    let safeDate = date;
    if (frequency === 'ONCE' && date.getTime() <= now.getTime()) {
        safeDate = new Date(now.getTime() + 60000); // Add 60 seconds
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
    // 1. Get exact raw milliseconds so Android can't mess up the timezone!
    let triggerTimestamp = date.getTime();
    const now = Date.now();

    // 2. Safety Check: If it's even 1 millisecond in the past, Android will fire it instantly.
    // Let's force it to fire in exactly 60 seconds if it's accidentally in the past.
    if (triggerTimestamp <= now) {
        triggerTimestamp = now + 60000; 
    }

    // 3. We ALWAYS schedule it as a one-time exact date alarm. 
    // Your SQLite database will handle calculating the *next* cycle when you approve this one!
    const identifier = await Notifications.scheduleNotificationAsync({
        content: {
            title: "Payment Due! 💸",
            body: `Do you want to process ${title} for ₹${amount.toFixed(0)}?`,
            sound: true,
            categoryIdentifier: 'PAYMENT_ACTION', 
            data: { type: 'SCHEDULED_PAYMENT', title, amount },
        },
        trigger: { 
            type: 'date',
            date: triggerTimestamp, // Use raw timestamp
            channelId: 'payment-alarms' 
        } as Notifications.NotificationTriggerInput,
    });
    
    return identifier;
};

// 3. SCHEDULE A 1-HOUR DELAY
export const scheduleDelayNotification = async (title: string, amount: number) => {
    // 1. Calculate exactly 1 hour (3,600,000 milliseconds) into the future
    const oneHourFromNow = Date.now() + (60 * 60 * 1000);

    await Notifications.scheduleNotificationAsync({
        content: {
            title: "Reminder! 💸",
            body: `Don't forget to process ${title} for ₹${amount.toFixed(0)}!`,
            sound: true,
            categoryIdentifier: 'PAYMENT_ACTION', 
            data: { type: 'SCHEDULED_PAYMENT', title, amount },
        },
        // 2. Use the exact date trigger instead of the flaky seconds trigger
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