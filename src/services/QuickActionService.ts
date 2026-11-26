// src/services/QuickActionService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { logActivity } from './ActivityLogService';

export const QUICK_ACTIONS_STORAGE_KEY = '@clevercash_quick_actions_enabled';
export const NOTIFICATION_WARNING_STORAGE_KEY = '@clevercash_notification_warning_disabled';

export const QUICK_ACTION_NOTIFICATION_ID = 'clevercash_lockscreen_quick_actions';
export const QUICK_ACTION_CATEGORY_ID = 'QUICK_TRANSACTION_ACTION';
export const QUICK_ACTION_CHANNEL_ID = 'quick-actions-channel';

/**
 * Registers the Quick Actions notification category and action buttons.
 * Configured with LOW importance to be 100% silent (no vibration, no sound, no popup).
 */
export const setupQuickActionCategories = async () => {
    if (Platform.OS === 'android') {
        // Delete previously created channel to clear any cached DEFAULT importance / vibration
        await Notifications.deleteNotificationChannelAsync(QUICK_ACTION_CHANNEL_ID).catch(() => {});
        await Notifications.setNotificationChannelAsync(QUICK_ACTION_CHANNEL_ID, {
            name: 'Quick Access & Shortcuts',
            description: 'Silent quick-action buttons for logging transactions directly from lock screen and notification panel',
            importance: Notifications.AndroidImportance.LOW,
            lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
            showBadge: false,
            enableVibrate: false,
            vibrationPattern: [0],
            sound: null,
        });
    }

    await Notifications.setNotificationCategoryAsync(QUICK_ACTION_CATEGORY_ID, [
        {
            identifier: 'SCAN_UPI',
            buttonTitle: '📷 Scan UPI',
            options: { opensAppToForeground: true },
        },
        {
            identifier: 'ADD_EXPENSE',
            buttonTitle: '+ Expense',
            options: { opensAppToForeground: true },
        },
        {
            identifier: 'ADD_INCOME',
            buttonTitle: '+ Income',
            options: { opensAppToForeground: true },
        },
        {
            identifier: 'ADD_TRANSFER',
            buttonTitle: '⇄ Transfer',
            options: { opensAppToForeground: true },
        },
    ]);
};

/**
 * Checks whether Quick Actions are enabled in settings (defaults to false).
 */
export const isQuickActionsEnabled = async (): Promise<boolean> => {
    try {
        const val = await AsyncStorage.getItem(QUICK_ACTIONS_STORAGE_KEY);
        return val === null ? false : val === 'true';
    } catch {
        return false;
    }
};

/**
 * Checks whether the startup notification disabled warning is suppressed (defaults to false / important alerts ON).
 */
export const isNotificationWarningDisabled = async (): Promise<boolean> => {
    try {
        const val = await AsyncStorage.getItem(NOTIFICATION_WARNING_STORAGE_KEY);
        return val === 'true';
    } catch {
        return false;
    }
};

/**
 * Sets Quick Actions setting and updates lock screen notification accordingly.
 */
export const setQuickActionsEnabled = async (enabled: boolean): Promise<void> => {
    const prev = await isQuickActionsEnabled();
    await AsyncStorage.setItem(QUICK_ACTIONS_STORAGE_KEY, enabled ? 'true' : 'false');
    if (enabled) {
        await publishQuickActionNotification();
    } else {
        await dismissQuickActionNotification();
    }
    if (prev !== enabled) {
        await logActivity({
            category: 'NOTIFICATION',
            action: enabled ? 'QUICK_ACTIONS_ON' : 'QUICK_ACTIONS_OFF',
            title: `Lock-Screen Quick Actions turned ${enabled ? 'ON' : 'OFF'}`,
            details: enabled
                ? 'Silent lock-screen notification shortcuts enabled.'
                : 'Lock-screen quick action shortcuts removed.',
            previousValue: prev ? 'ON' : 'OFF',
            newValue: enabled ? 'ON' : 'OFF',
            source: 'Notification Settings',
        });
    }
};

/**
 * Sets whether the startup notification disabled warning is suppressed.
 */
export const setNotificationWarningDisabled = async (disabled: boolean): Promise<void> => {
    const prev = await isNotificationWarningDisabled();
    await AsyncStorage.setItem(NOTIFICATION_WARNING_STORAGE_KEY, disabled ? 'true' : 'false');
    if (prev !== disabled) {
        await logActivity({
            category: 'NOTIFICATION',
            action: disabled ? 'WARNING_BANNER_DISMISSED' : 'WARNING_BANNER_ENABLED',
            title: `Notification Permission Warning ${disabled ? 'Dismissed' : 'Enabled'}`,
            details: disabled
                ? 'Dashboard missing-permission prompt silenced permanently.'
                : 'Dashboard missing-permission prompt re-enabled.',
            previousValue: prev ? 'OFF' : 'ON',
            newValue: disabled ? 'OFF' : 'ON',
            source: 'Dashboard',
        });
    }
};

/**
 * Posts or refreshes the persistent quick access notification on the lock screen / shade.
 */
export const publishQuickActionNotification = async () => {
    try {
        const { status } = await Notifications.getPermissionsAsync();
        if (status !== 'granted') return;

        await setupQuickActionCategories();

        await Notifications.scheduleNotificationAsync({
            identifier: QUICK_ACTION_NOTIFICATION_ID,
            content: {
                title: '⚡ CleverCash Quick Log',
                body: 'Tap an action below to quickly record transactions without searching',
                categoryIdentifier: QUICK_ACTION_CATEGORY_ID,
                sticky: true,
                autoDismiss: false,
                sound: false,
                priority: Notifications.AndroidNotificationPriority.LOW,
                data: { type: 'QUICK_ACTION_SHORTCUT' },
            },
            trigger: {
                channelId: QUICK_ACTION_CHANNEL_ID,
            } as any,
        });
    } catch (e) {
        console.warn('Failed to post Quick Action notification:', e);
    }
};

/**
 * Dismisses the persistent quick access notification.
 */
export const dismissQuickActionNotification = async () => {
    try {
        await Notifications.dismissNotificationAsync(QUICK_ACTION_NOTIFICATION_ID);
    } catch {
        // ignore
    }
};
