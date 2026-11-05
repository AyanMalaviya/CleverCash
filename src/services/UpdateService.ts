// src/services/UpdateService.ts
import { Alert, Linking } from 'react-native';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface VersionInfo {
    latestVersion: string;
    downloadUrl: string;
    releaseNotes: string;
}

export const LAST_NOTIFIED_UPDATE_VERSION_KEY = '@clevercash_last_notified_update_version';
export const UPDATE_NOTIFICATIONS_STORAGE_KEY = '@clevercash_update_notifications_enabled';

export interface PostUpdateNotificationOptions {
    version: string;
    isOTA: boolean;
    downloadUrl?: string;
    releaseNotes?: string;
    force?: boolean;
}

/**
 * Checks if app update notifications are enabled. Defaults to true.
 */
export const isUpdateNotificationsEnabled = async (): Promise<boolean> => {
    try {
        const stored = await AsyncStorage.getItem(UPDATE_NOTIFICATIONS_STORAGE_KEY);
        return stored === null ? true : stored === 'true';
    } catch {
        return true;
    }
};

/**
 * Enables or disables app update notifications in the notification bar.
 */
export const setUpdateNotificationsEnabled = async (enabled: boolean): Promise<void> => {
    try {
        await AsyncStorage.setItem(UPDATE_NOTIFICATIONS_STORAGE_KEY, enabled ? 'true' : 'false');
    } catch (e) {
        console.warn('[UpdateService] Failed to save update notification setting:', e);
    }
};

/**
 * Posts an update notification in Android's notification shade.
 * Automatically deduplicates APK notifications so users are not spammed.
 */
export const postUpdateNotification = async (options: PostUpdateNotificationOptions): Promise<void> => {
    try {
        if (!options.force) {
            const enabled = await isUpdateNotificationsEnabled();
            if (!enabled) {
                return; // User has turned off update notifications
            }

            const lastNotified = await AsyncStorage.getItem(LAST_NOTIFIED_UPDATE_VERSION_KEY);
            const dedupeKey = options.isOTA ? `ota_${options.version}_${Date.now()}` : `apk_${options.version}`;
            if (!options.isOTA && lastNotified === dedupeKey) {
                return; // Already notified user about this APK release
            }
            await AsyncStorage.setItem(LAST_NOTIFIED_UPDATE_VERSION_KEY, dedupeKey);
        }

        const title = options.isOTA
            ? 'Instant Update Ready! 🚀'
            : `CleverCash Update Available! (v${options.version}) 🚀`;

        const body = options.isOTA
            ? 'A new Over-The-Air update has been downloaded. Tap to restart CleverCash and apply the latest changes.'
            : options.releaseNotes
            ? `New release v${options.version} is ready: ${options.releaseNotes}`
            : `A new version (v${options.version}) of CleverCash is available. Tap to update!`;

        await Notifications.scheduleNotificationAsync({
            content: {
                title,
                body,
                sound: true,
                categoryIdentifier: 'APP_UPDATE_CATEGORY',
                data: {
                    type: 'APP_UPDATE',
                    isOTA: options.isOTA,
                    downloadUrl: options.downloadUrl,
                    version: options.version,
                },
            },
            trigger: {
                channelId: 'app-updates',
            },
        });
    } catch (e) {
        console.warn('[UpdateService] Failed to post update notification:', e);
    }
};

/**
 * Triggers a test/preview update notification.
 */
export const triggerTestUpdateNotification = async (version: string = '1.1.7'): Promise<void> => {
    await postUpdateNotification({
        version,
        isOTA: false,
        downloadUrl: 'https://github.com/AyanMalaviya/clevercash.prod/releases',
        releaseNotes: 'Performance improvements, salary reminders, and notification enhancements.',
        force: true,
    });
};

/**
 * URLs pointing to version.json metadata.
 * Vercel is queried first for instantaneous, un-cached updates managed by the repo.
 */
export const VERSION_JSON_URLS = [
    'https://clevercash.online/api/version',
    'https://clevercash.online/version.json',
    'https://clevercash.vercel.app/api/version',
    'https://clevercash.vercel.app/version.json',
    'https://raw.githubusercontent.com/AyanMalaviya/clevercash.prod/main/version.json',
    'https://ayanmalaviya.github.io/clevercash.prod/version.json',
];

/**
 * Fetches the latest version metadata from Vercel or GitHub.
 */
export const fetchRemoteVersionInfo = async (): Promise<VersionInfo | null> => {
    for (const url of VERSION_JSON_URLS) {
        try {
            const cacheBuster = `?t=${Date.now()}`;
            const response = await fetch(url + cacheBuster, {
                headers: { 'Cache-Control': 'no-cache' },
            });
            if (response.ok) {
                const data = await response.json();
                if (data && data.latestVersion && data.downloadUrl) {
                    return {
                        latestVersion: String(data.latestVersion).trim(),
                        downloadUrl: String(data.downloadUrl).trim(),
                        releaseNotes: String(data.releaseNotes || 'Bug fixes and performance improvements.').trim(),
                    };
                }
            }
        } catch {
            // Try next URL fallback
        }
    }
    return null;
};

/**
 * Compares two semantic version strings (e.g. "1.1.1" vs "1.1.0").
 * Returns true if remoteVersion is strictly greater than localVersion.
 */
export const isNewerVersion = (remoteVersion: string, localVersion: string): boolean => {
    try {
        return remoteVersion.localeCompare(localVersion, undefined, { numeric: true }) > 0;
    } catch {
        return remoteVersion !== localVersion;
    }
};

/**
 * Opens the download URL directly to install the APK from Vercel or GitHub releases.
 */
export const openAppDownloadUrl = async (downloadUrl: string) => {
    try {
        const canOpen = await Linking.canOpenURL(downloadUrl);
        if (canOpen) {
            await Linking.openURL(downloadUrl);
        } else {
            Alert.alert('Download Error', `Unable to open download URL: ${downloadUrl}`);
        }
    } catch (error: any) {
        Alert.alert('Download Error', error.message || 'Failed to open download link.');
    }
};

export interface UpdateCheckResult {
    updateAvailable: boolean;
    isOTA?: boolean;
    currentVersion: string;
    info: VersionInfo | null;
}

export interface OtaCheckDetails {
    enabled: boolean;
    checked: boolean;
    available: boolean;
    downloaded: boolean;
    error: string | null;
    channel: string | null;
    updateId: string | null;
    runtimeVersion: string | null;
}

/**
 * Tracks whether an EAS OTA update has already been downloaded during this session
 * and is waiting for a reload.
 */
let isOtaUpdateDownloaded = false;

/**
 * Returns true if running in local Metro development mode (__DEV__).
 */
export const isDevelopmentApp = (): boolean => {
    return __DEV__;
};

export const isDevelopmentOrPreviewApp = isDevelopmentApp;

/**
 * Checks for Over-The-Air (EAS OTA) JavaScript updates.
 * If an update is available:
 * - Downloads the bundle into local cache.
 * - Prompts the user to restart the app immediately via Updates.reloadAsync().
 */
export const checkOTAUpdate = async (manual: boolean = false): Promise<OtaCheckDetails> => {
    const details: OtaCheckDetails = {
        enabled: Updates.isEnabled,
        checked: false,
        available: false,
        downloaded: isOtaUpdateDownloaded,
        error: null,
        channel: Updates.channel || null,
        updateId: Updates.updateId || null,
        runtimeVersion: Updates.runtimeVersion || null,
    };

    if (__DEV__ || !Updates.isEnabled) {
        return details;
    }

    // If an update was already downloaded earlier this session and is pending reload:
    if (isOtaUpdateDownloaded) {
        if (manual) {
            Alert.alert(
                'Update Ready to Apply! 🚀',
                'A new Over-The-Air (EAS) update is downloaded and ready. Would you like to restart CleverCash now to apply it?',
                [
                    { text: 'Later', style: 'cancel' },
                    {
                        text: 'Restart Now',
                        onPress: async () => {
                            try {
                                await Updates.reloadAsync();
                            } catch (e: any) {
                                Alert.alert('Restart Failed', e?.message || 'Please close and reopen the app to apply the update.');
                            }
                        },
                    },
                ]
            );
        }
        return details;
    }

    try {
        details.checked = true;
        const update = await Updates.checkForUpdateAsync();
        if (update.isAvailable) {
            details.available = true;
            try {
                await Updates.fetchUpdateAsync();
                isOtaUpdateDownloaded = true;
                details.downloaded = true;

                // Post system status bar notification
                await postUpdateNotification({
                    version: Updates.runtimeVersion || 'latest',
                    isOTA: true,
                });

                Alert.alert(
                    'Instant EAS Update Ready! 🚀',
                    'A new Over-The-Air (EAS) update has been downloaded. Restart CleverCash now to apply the latest changes?',
                    [
                        { text: 'Later', style: 'cancel' },
                        {
                            text: 'Restart Now',
                            onPress: async () => {
                                try {
                                    await Updates.reloadAsync();
                                } catch (e: any) {
                                    Alert.alert('Restart Failed', e?.message || 'Please close and reopen the app to apply the update.');
                                }
                            },
                        },
                    ]
                );
                return details;
            } catch (fetchErr: any) {
                details.error = fetchErr?.message || 'Download failed';
                if (manual) {
                    Alert.alert('Update Download Failed', fetchErr?.message || 'Could not download the EAS update. Please check your internet connection.');
                }
                return details;
            }
        }
    } catch (e: any) {
        details.error = e?.message || 'Check failed';
        console.warn('[Updates] Failed to check for EAS update:', e?.message || e);
    }
    return details;
};

/**
 * Checks for updates and prompts the user with an alert.
 * 1. Checks EAS OTA updates first.
 * 2. If no OTA update, checks version.json for newer APK release.
 * Automatic startup prompts are disabled in local __DEV__ mode.
 */
export const checkAppUpdate = async (manual: boolean = false): Promise<UpdateCheckResult> => {
    const currentVersion = Application.nativeApplicationVersion || '1.1.6';
    const buildNumber = Application.nativeBuildVersion || '1';

    // Disable automatic startup update prompts only in active Metro dev (__DEV__) mode
    if (!manual && __DEV__) {
        return { updateAvailable: false, isOTA: false, currentVersion, info: null };
    }

    // 1. Check EAS OTA update first (only in production / preview standalone builds)
    let otaResult: OtaCheckDetails = {
        enabled: Updates.isEnabled,
        checked: false,
        available: false,
        downloaded: isOtaUpdateDownloaded,
        error: null,
        channel: Updates.channel || null,
        updateId: Updates.updateId || null,
        runtimeVersion: Updates.runtimeVersion || null,
    };

    if (!__DEV__ && Updates.isEnabled) {
        otaResult = await checkOTAUpdate(manual);
        if (otaResult.downloaded || otaResult.available) {
            return { updateAvailable: true, isOTA: true, currentVersion, info: null };
        }
    }

    // 2. Check remote version.json for full APK updates
    try {
        const info = await fetchRemoteVersionInfo();

        if (!info) {
            if (manual) {
                const otaStatus = !Updates.isEnabled
                    ? 'EAS Updates: Disabled in this build'
                    : otaResult.error
                    ? `EAS Check: ${otaResult.error}`
                    : `EAS Over-The-Air: Up to date (Channel: ${Updates.channel || 'production'})`;
                Alert.alert(
                    'Update Check',
                    `${otaStatus}\n\nCould not reach GitHub release server. Please check your internet connection.`
                );
            }
            return { updateAvailable: false, isOTA: false, currentVersion, info: null };
        }

        const updateAvailable = isNewerVersion(info.latestVersion, currentVersion);

        if (updateAvailable) {
            // Post system status bar notification
            await postUpdateNotification({
                version: info.latestVersion,
                isOTA: false,
                downloadUrl: info.downloadUrl,
                releaseNotes: info.releaseNotes,
                force: manual,
            });

            Alert.alert(
                `Update Available! (v${info.latestVersion}) 🚀`,
                `You are currently on v${currentVersion}.\n\n• EAS Cloud: Up to date\n• GitHub: New APK version v${info.latestVersion} available\n\nWhat's new:\n${info.releaseNotes}`,
                [
                    { text: 'Later', style: 'cancel' },
                    {
                        text: 'Update Now',
                        onPress: () => openAppDownloadUrl(info.downloadUrl),
                    },
                ]
            );
            return { updateAvailable: true, isOTA: false, currentVersion, info };
        } else if (manual) {
            const otaStatus = !Updates.isEnabled
                ? 'EAS Over-The-Air: Disabled in this build'
                : otaResult.error
                ? `EAS Over-The-Air: ${otaResult.error}`
                : `EAS Over-The-Air: Up to date (Channel: ${Updates.channel || 'production'})`;

            Alert.alert(
                'Up to Date! 🎉',
                `CleverCash v${currentVersion} (Build ${buildNumber}) is running the latest version.\n\n• ${otaStatus}\n• GitHub Release: Up to date (v${info.latestVersion})`
            );
            return { updateAvailable: false, isOTA: false, currentVersion, info };
        }

        return { updateAvailable: false, isOTA: false, currentVersion, info };
    } catch {
        if (manual) {
            Alert.alert('Update Check', 'An error occurred while checking for updates.');
        }
        return { updateAvailable: false, isOTA: false, currentVersion, info: null };
    }
};
