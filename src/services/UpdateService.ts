// src/services/UpdateService.ts
import { Alert, Linking } from 'react-native';
import * as Application from 'expo-application';
import Constants from 'expo-constants';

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
    'https://raw.githubusercontent.com/AyanMalaviya/CleverCash/main/version.json',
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
 * Returns true if running in development mode (__DEV__), a preview build, or non-production environment.
 */
export const isDevelopmentOrPreviewApp = (): boolean => {
    if (__DEV__) return true;

    // Check EXPO_PUBLIC_APP_ENV or APP_ENV
    const appEnv = (process.env.EXPO_PUBLIC_APP_ENV || process.env.APP_ENV || '').toLowerCase();
    if (appEnv === 'preview' || appEnv === 'development') return true;

    // Check extra passed from app.config.js
    const extra = (Constants?.expoConfig as any)?.extra;
    if (extra?.isPreview === true || extra?.isProduction === false) return true;
    if (extra?.appEnv === 'preview' || extra?.appEnv === 'development') return true;
    if (extra?.easBuildProfile === 'preview' || extra?.easBuildProfile === 'development') return true;

    // Check package name (production is 'com.ayanmalaviya.CleverCash.prod')
    const appId = Application.applicationId;
    if (appId && appId !== 'com.ayanmalaviya.CleverCash.prod') return true;

    return false;
};

export const isDevelopmentApp = isDevelopmentOrPreviewApp;

/**
 * Checks for updates and optionally prompts the user with an alert.
 * Preview and development builds NEVER receive automatic startup update prompts.
 */
export const checkAppUpdate = async (manual: boolean = false): Promise<UpdateCheckResult> => {
    const currentVersion = Application.nativeApplicationVersion || '1.1.1';

    // Disable automatic startup update prompts completely in development or preview builds
    if (!manual && isDevelopmentOrPreviewApp()) {
        return { updateAvailable: false, currentVersion, info: null };
    }

    // If user manually tapped "Check for updates" while in preview/dev mode, show a friendly explanation
    if (manual && isDevelopmentOrPreviewApp()) {
        Alert.alert(
            'Preview / Development Build 🛠️',
            `You are running a preview build (v${currentVersion}, ${Application.applicationId || 'preview'}).\n\nAutomatic update prompts are disabled for preview builds so you can test features without interruptions.`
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
