// src/services/NotificationBackgroundTask.ts
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import {
    handlePaymentNotificationAction,
    PaymentNotificationMetadata,
} from './NotificationService';

export const BACKGROUND_NOTIFICATION_TASK = 'CLEVERCASH_BACKGROUND_NOTIFICATION_TASK';

export const handleBackgroundNotificationTask = async ({
    data,
    error,
}: {
    data?: unknown;
    error?: TaskManager.TaskManagerError | null;
}): Promise<Notifications.BackgroundNotificationTaskResult> => {
    const newDataResult = Notifications.BackgroundNotificationTaskResult?.NewData ?? 0;
    const noDataResult = Notifications.BackgroundNotificationTaskResult?.NoData ?? 1;
    const failedResult = Notifications.BackgroundNotificationTaskResult?.Failed ?? 2;

    if (error || !data || typeof data !== 'object') {
        return noDataResult;
    }

    const payload = data as Record<string, unknown>;
    if ('actionIdentifier' in payload && 'notification' in payload) {
        const actionIdentifier = String(payload.actionIdentifier || '');
        const notif = payload.notification as Notifications.Notification | undefined;
        const notifId = notif?.request?.identifier;
        const notifData = notif?.request?.content?.data as PaymentNotificationMetadata | undefined;

        if (
            (actionIdentifier === 'ACCEPT' ||
                actionIdentifier === 'DELAY_1H' ||
                actionIdentifier === 'REJECT') &&
            notifData?.type === 'SCHEDULED_PAYMENT'
        ) {
            const res = await handlePaymentNotificationAction(actionIdentifier, notifData, notifId);
            return res.success ? newDataResult : failedResult;
        }
    }

    return noDataResult;
};

let backgroundTaskRegistered = false;

export const registerBackgroundNotificationTask = async (): Promise<void> => {
    if (Platform.OS === 'web') {
        return;
    }
    try {
        const available =
            typeof TaskManager.isAvailableAsync === 'function'
                ? await TaskManager.isAvailableAsync()
                : false;
        if (!available) {
            return;
        }

        if (
            typeof TaskManager.isTaskDefined === 'function' &&
            !TaskManager.isTaskDefined(BACKGROUND_NOTIFICATION_TASK)
        ) {
            TaskManager.defineTask<Notifications.NotificationTaskPayload>(
                BACKGROUND_NOTIFICATION_TASK,
                handleBackgroundNotificationTask
            );
        }

        if (
            !backgroundTaskRegistered &&
            typeof Notifications.registerTaskAsync === 'function'
        ) {
            await Notifications.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK);
            backgroundTaskRegistered = true;
        }
    } catch (err) {
        console.warn('[NotificationBackgroundTask] Registration skipped safely:', err);
    }
};

// Define in module scope at startup so headless Android notification actions execute cleanly even if UI is killed.
// Async native task registration runs post-paint inside RootBootstrap's idle startup queue.
if (Platform.OS !== 'web') {
    try {
        if (
            typeof TaskManager.isTaskDefined === 'function' &&
            !TaskManager.isTaskDefined(BACKGROUND_NOTIFICATION_TASK)
        ) {
            TaskManager.defineTask<Notifications.NotificationTaskPayload>(
                BACKGROUND_NOTIFICATION_TASK,
                handleBackgroundNotificationTask
            );
        }
    } catch {
        // Ignore if native TaskManager is unavailable (e.g. Expo Go)
    }
}
