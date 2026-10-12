// src/services/QuickActionService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export const QUICK_ACTIONS_STORAGE_KEY = '@clevercash_quick_actions_enabled';
export const VOICE_SHORTCUTS_STORAGE_KEY = '@clevercash_voice_shortcuts_enabled';
export const NOTIFICATION_WARNING_STORAGE_KEY = '@clevercash_notification_warning_disabled';

export const QUICK_ACTION_NOTIFICATION_ID = 'clevercash_lockscreen_quick_actions';
export const QUICK_ACTION_CATEGORY_ID = 'QUICK_TRANSACTION_ACTION';
export const QUICK_ACTION_CHANNEL_ID = 'quick-actions-channel';

/**
 * Registers the Quick Actions notification category and action buttons.
 */
export const setupQuickActionCategories = async () => {
    if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync(QUICK_ACTION_CHANNEL_ID, {
            name: 'Quick Access & Shortcuts',
            description: 'Quick-action buttons for logging transactions directly from your lock screen and notification panel',
            importance: Notifications.AndroidImportance.DEFAULT,
            lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
            showBadge: false,
            enableVibrate: false,
            sound: null,
        });
    }

    await Notifications.setNotificationCategoryAsync(QUICK_ACTION_CATEGORY_ID, [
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
 * Checks whether Quick Actions are enabled in settings (defaults to true).
 */
export const isQuickActionsEnabled = async (): Promise<boolean> => {
    try {
        const val = await AsyncStorage.getItem(QUICK_ACTIONS_STORAGE_KEY);
        return val === null ? true : val === 'true';
    } catch {
        return true;
    }
};

/**
 * Checks whether Voice Shortcuts / Deep Links are enabled in settings (defaults to true).
 */
export const isVoiceShortcutsEnabled = async (): Promise<boolean> => {
    try {
        const val = await AsyncStorage.getItem(VOICE_SHORTCUTS_STORAGE_KEY);
        return val === null ? true : val === 'true';
    } catch {
        return true;
    }
};

/**
 * Checks whether the startup notification disabled warning is suppressed.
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
    await AsyncStorage.setItem(QUICK_ACTIONS_STORAGE_KEY, enabled ? 'true' : 'false');
    if (enabled) {
        await publishQuickActionNotification();
    } else {
        await dismissQuickActionNotification();
    }
};

/**
 * Sets Voice Shortcuts setting.
 */
export const setVoiceShortcutsEnabled = async (enabled: boolean): Promise<void> => {
    await AsyncStorage.setItem(VOICE_SHORTCUTS_STORAGE_KEY, enabled ? 'true' : 'false');
};

/**
 * Sets whether the startup notification disabled warning is suppressed.
 */
export const setNotificationWarningDisabled = async (disabled: boolean): Promise<void> => {
    await AsyncStorage.setItem(NOTIFICATION_WARNING_STORAGE_KEY, disabled ? 'true' : 'false');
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
                data: { type: 'QUICK_ACTION_SHORTCUT' },
            },
            trigger: null,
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
