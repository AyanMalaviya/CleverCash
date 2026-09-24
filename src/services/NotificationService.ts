// src/services/NotificationService.ts
import * as Notifications from 'expo-notifications';

export const schedulePaymentNotification = async (
    title: string, 
    amount: number, 
    date: Date, 
    frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'ONCE'
) => {
    let trigger: Notifications.NotificationTriggerInput = { date: date };

    if (frequency === 'DAILY') {
        trigger = { seconds: 60 * 60 * 24, repeats: true };
    } else if (frequency === 'WEEKLY') {
        trigger = { seconds: 60 * 60 * 24 * 7, repeats: true };
    } else if (frequency === 'MONTHLY') {
        const nextMonth = new Date(date);
        nextMonth.setMonth(nextMonth.getMonth() + 1);
        trigger = { date: nextMonth }; 
    } else if (frequency === 'YEARLY') {
        const nextYear = new Date(date);
        nextYear.setFullYear(nextYear.getFullYear() + 1);
        trigger = { date: nextYear }; 
    }

    const identifier = await Notifications.scheduleLocalNotificationAsync({
        content: {
            title: "Payment Due! 💸",
            body: `${title} for ₹${amount.toFixed(0)} requires your approval.`,
            sound: true,
            data: { type: 'SCHEDULED_PAYMENT' },
        },
        trigger,
    });

    return identifier;
};

export const cancelAllNotifications = async () => {
    await Notifications.cancelAllScheduledNotificationsAsync();
};