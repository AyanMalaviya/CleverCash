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
let inFlightOtaCheck: Promise<OtaCheckDetails> | null = null;
let hasShownOtaRestartPrompt = false;

const showOtaRestartAlert = (title: string, message: string) => {
    Alert.alert(
        title,
        message,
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
};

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
 * Concurrent calls share the same in-flight check to avoid racing native expo-updates calls.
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
            showOtaRestartAlert(
                'Update Ready to Apply! 🚀',
                'A new Over-The-Air (EAS) update is downloaded and ready. Would you like to restart CleverCash now to apply it?'
            );
        }
        return details;
    }

    if (inFlightOtaCheck) {
        const result = await inFlightOtaCheck;
        if (manual) {
            if (result.downloaded) {
                showOtaRestartAlert(
                    'Update Ready to Apply! 🚀',
                    'A new Over-The-Air (EAS) update is downloaded and ready. Would you like to restart CleverCash now to apply it?'
                );
            } else if (result.error && result.available) {
                Alert.alert(
                    'Update Download',
                    `Could not complete the update download (${result.error}). Please check your internet connection and try again.`
                );
            }
        }
        return result;
    }

    inFlightOtaCheck = (async (): Promise<OtaCheckDetails> => {
        try {
            details.checked = true;
            const update = await Updates.checkForUpdateAsync();
            if (update.isAvailable) {
                details.available = true;
                try {
                    await Updates.fetchUpdateAsync();
                    isOtaUpdateDownloaded = true;
                    details.downloaded = true;

                    if (!hasShownOtaRestartPrompt || manual) {
                        hasShownOtaRestartPrompt = true;
                        showOtaRestartAlert(
                            'Update Ready to Apply! 🚀',
                            'A new update has been downloaded. Restart CleverCash now to apply the latest improvements?'
                        );
                    }
                    return details;
                } catch (fetchErr: any) {
                    details.error = fetchErr?.message || 'Download failed';
                    if (manual) {
                        Alert.alert(
                            'Update Download',
                            `Could not complete the update download (${details.error}). Please check your internet connection and try again.`
                        );
                    }
                    return details;
                }
            }
        } catch (e: any) {
            details.error = e?.message || 'Check failed';
            console.warn('[Updates] Failed to check for EAS update:', e?.message || e);
        } finally {
            inFlightOtaCheck = null;
        }
        return details;
    })();

    return inFlightOtaCheck;
};

let pendingPassiveUpdateCheck: Promise<UpdateCheckResult> | null = null;
let cachedPassiveUpdateResult: { result: UpdateCheckResult; checkedAt: number } | null = null;
const PASSIVE_UPDATE_CACHE_TTL_MS = 5 * 60 * 1000;

/**
 * Checks for updates and prompts the user with an alert.
 * 1. Checks EAS OTA updates first.
 * 2. If no OTA update, checks version.json for newer APK release.
 * Automatic startup prompts are disabled in local __DEV__ mode.
 * Deduplicates concurrent/recent passive (`manual = false`) calls cleanly.
 */
export const checkAppUpdate = async (manual: boolean = false): Promise<UpdateCheckResult> => {
    if (!manual) {
        if (cachedPassiveUpdateResult && Date.now() - cachedPassiveUpdateResult.checkedAt < PASSIVE_UPDATE_CACHE_TTL_MS) {
            return cachedPassiveUpdateResult.result;
        }
        if (pendingPassiveUpdateCheck) {
            return pendingPassiveUpdateCheck;
        }
    }

    const executeCheck = async (): Promise<UpdateCheckResult> => {
        const currentVersion = Application.nativeApplicationVersion || '1.2.1';
        const buildNumber = Application.nativeBuildVersion || '16';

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
                const msg = otaResult.error
                    ? `Unable to check for updates right now (${otaResult.error}). Please check your internet connection and try again.`
                    : 'Unable to check for updates right now. Please check your internet connection and try again.';
                Alert.alert('Update Check', msg);
            }
            return { updateAvailable: false, isOTA: false, currentVersion, info: null };
        }

        const updateAvailable = isNewerVersion(info.latestVersion, currentVersion);

        if (updateAvailable) {
            Alert.alert(
                `Update Available! (v${info.latestVersion}) 🚀`,
                `A new and improved version of CleverCash (v${info.latestVersion}) is ready!\n\nWhat's new:\n${info.releaseNotes}\n\nUpdate now to enjoy the latest features and improvements.`,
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
            if (otaResult.error) {
                Alert.alert(
                    'Update Check Failed',
                    `Installed version is v${currentVersion} (Build ${buildNumber}), but checking for Over-The-Air updates failed:\n\n${otaResult.error}`
                );
            } else {
                Alert.alert(
                    'You\'re All Up to Date! 🎉',
                    `You are using the latest version of CleverCash (v${currentVersion}, Build ${buildNumber}). You have all the newest features, bug fixes, and improvements!`
                );
            }
            return { updateAvailable: false, isOTA: false, currentVersion, info };
        }

        return { updateAvailable: false, isOTA: false, currentVersion, info };
    } catch {
        if (manual) {
            Alert.alert('Update Check', 'Unable to check for updates right now. Please check your internet connection and try again.');
        }
        if (!manual) {
            cachedPassiveUpdateResult = {
                result: { updateAvailable: false, isOTA: false, currentVersion, info: null },
                checkedAt: Date.now(),
            };
        }
        return { updateAvailable: false, isOTA: false, currentVersion, info: null };
    }
    };

    if (!manual) {
        pendingPassiveUpdateCheck = executeCheck().finally(() => {
            pendingPassiveUpdateCheck = null;
        });
        return pendingPassiveUpdateCheck;
    }

    return executeCheck();
};
