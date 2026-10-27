// src/services/UpdateService.ts
import { Alert, Linking } from 'react-native';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';

export interface VersionInfo {
    latestVersion: string;
    downloadUrl: string;
    releaseNotes: string;
}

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
    currentVersion: string;
    info: VersionInfo | null;
}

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
 * - If manual=true: prompts the user to download and immediately restart.
 * - If manual=false: downloads silently in background for the next cold restart.
 *
 * NOTE: EAS updates are not supported in development builds (__DEV__ or dev-client).
 */
export const checkOTAUpdate = async (manual: boolean = false): Promise<boolean> => {
    if (__DEV__ || !Updates.isEnabled) {
        return false;
    }
    try {
        const update = await Updates.checkForUpdateAsync();
        if (update.isAvailable) {
            if (manual) {
                Alert.alert(
                    'Instant Update Found! 🚀',
                    'A new update is available. Would you like to download and restart the app to apply it now?',
                    [
                        { text: 'Later', style: 'cancel' },
                        {
                            text: 'Restart Now',
                            onPress: async () => {
                                try {
                                    await Updates.fetchUpdateAsync();
                                    await Updates.reloadAsync();
                                } catch (e: any) {
                                    Alert.alert('Update Failed', e?.message || 'Failed to download update.');
                                }
                            },
                        },
                    ]
                );
            } else {
                await Updates.fetchUpdateAsync();
            }
            return true;
        }
    } catch (e: any) {
        // Development builds throw "Updates.checkForUpdateAsync() is not supported in development builds."
        if (manual && !__DEV__) {
            console.warn('[Updates] Failed to check for EAS update:', e?.message || e);
        }
    }
    return false;
};

/**
 * Checks for updates and optionally prompts the user with an alert.
 * First checks for Over-The-Air (EAS) updates if enabled; falls back to version.json APK check.
 * Automatic startup prompts are disabled in local __DEV__ (Metro hot-reload) mode,
 * but manual checks in Settings or Drawer always run.
 */
export const checkAppUpdate = async (manual: boolean = false): Promise<UpdateCheckResult> => {
    const currentVersion = Application.nativeApplicationVersion || '1.1.1';

    // Disable automatic startup update prompts only in active Metro dev (__DEV__) mode
    if (!manual && __DEV__) {
        return { updateAvailable: false, currentVersion, info: null };
    }

    // Check EAS OTA first (only in production / preview builds)
    if (!__DEV__ && Updates.isEnabled) {
        const otaAvailable = await checkOTAUpdate(manual);
        if (otaAvailable) {
            return { updateAvailable: true, currentVersion, info: null };
        }
    }

    try {
        const info = await fetchRemoteVersionInfo();

        if (!info) {
            if (manual) {
                Alert.alert(
                    'Update Check',
                    'Unable to check for updates. Please check your internet connection.'
                );
            }
            return { updateAvailable: false, currentVersion, info: null };
        }

        const updateAvailable = isNewerVersion(info.latestVersion, currentVersion);

        if (updateAvailable) {
            Alert.alert(
                `Update Available! (v${info.latestVersion}) 🚀`,
                `You are currently on v${currentVersion}.\n\nWhat's new:\n${info.releaseNotes}`,
                [
                    { text: 'Later', style: 'cancel' },
                    {
                        text: 'Update Now',
                        onPress: () => openAppDownloadUrl(info.downloadUrl),
                    },
                ]
            );
            return { updateAvailable: true, currentVersion, info };
        } else if (manual) {
            Alert.alert(
                'Up to Date! 🎉',
                `CleverCash v${currentVersion} is currently the latest version.`
            );
            return { updateAvailable: false, currentVersion, info };
        }

        return { updateAvailable: false, currentVersion, info };
    } catch {
        if (manual) {
            Alert.alert('Update Check', 'An error occurred while checking for updates.');
        }
        return { updateAvailable: false, currentVersion, info: null };
    }
};
