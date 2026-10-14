// src/services/UpdateService.ts
import { Alert, Linking } from 'react-native';
import * as Application from 'expo-application';

export interface VersionInfo {
    latestVersion: string;
    downloadUrl: string;
    releaseNotes: string;
}

/**
 * URL pointing to the raw version.json file in the repository.
 * Update this file in your repo whenever a new build is published.
 */
export const VERSION_JSON_URLS = [
    'https://raw.githubusercontent.com/AyanMalaviya/CleverCash/main/version.json',
    'https://raw.githubusercontent.com/AyanMalaviya/clevercash.prod/main/version.json',
    'https://ayanmalaviya.github.io/clevercash.prod/version.json',
];

/**
 * Fetches the latest version metadata from GitHub.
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
 * Compares two semantic version strings (e.g. "1.1.0" vs "1.0.7").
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
 * Opens the download URL directly to install the APK from GitHub releases.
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
 * Returns true if running in development mode (__DEV__) or using the dev package name.
 */
export const isDevelopmentApp = (): boolean => {
    if (__DEV__) return true;
    const appId = Application.applicationId;
    return appId ? appId !== 'com.ayanmalaviya.CleverCash.prod' : false;
};

/**
 * Checks for updates and optionally prompts the user with an alert.
 */
export const checkAppUpdate = async (manual: boolean = false): Promise<UpdateCheckResult> => {
    const currentVersion = Application.nativeApplicationVersion || '1.1.0';

    // Disable automatic startup update prompts completely in development app
    if (!manual && isDevelopmentApp()) {
        return { updateAvailable: false, currentVersion, info: null };
    }

    // If user manually tapped "Check for updates" while in dev mode, show a clear message
    if (manual && isDevelopmentApp()) {
        Alert.alert(
            'Development Build',
            `You are running the development build (${Application.applicationId || 'dev'}). App update prompts are disabled for development builds.`
        );
        return { updateAvailable: false, currentVersion, info: null };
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
