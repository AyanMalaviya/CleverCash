// src/services/AutoBackupService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { documentDirectory, writeAsStringAsync, deleteAsync, EncodingType } from 'expo-file-system/legacy';

import { encryptBackup } from '../database/security';
import { createBackupPayload } from './BackupPayloadService';
import {
    uploadBackupToDriveDetailed,
    cleanupOldBackups,
    getValidGoogleAccessToken,
    listDriveBackupsDetailed,
    getDriveBackupEffectiveTimestamp,
} from './GoogleDriveService';
import { classifyError } from './ErrorReporterService';
import { logActivity } from './ActivityLogService';
export { getValidGoogleAccessToken } from './GoogleDriveService';

export const STORAGE_KEY_ENABLED = '@auto_backup_enabled';
export const STORAGE_KEY_FREQUENCY = '@auto_backup_frequency_days';
export const STORAGE_KEY_RETENTION = '@auto_backup_retention_days';
export const STORAGE_KEY_LAST_TIMESTAMP = '@last_auto_backup_timestamp';
export const STORAGE_KEY_LAST_STATUS = '@last_auto_backup_status';
export const STORAGE_KEY_LAST_MESSAGE = '@last_auto_backup_message';
export const STORAGE_KEY_LAST_ERROR_DETAIL = '@last_auto_backup_error_detail';
export const STORAGE_KEY_BACKUP_AFTER_TX = '@auto_backup_after_tx';
export const SECURE_STORE_PASSWORD_KEY = 'CLEVERCASH_AUTO_BACKUP_PASSWORD';

export const DEFAULT_FREQUENCY_DAYS = 1; // 0 to 7 days (0 = only after transaction)
export const DEFAULT_RETENTION_DAYS = 7; // Default 7 days

export interface AutoBackupConfig {
    enabled: boolean;
    backupAfterTransaction: boolean; // Back up immediately after every transaction
    frequencyDays: number; // 0 (transaction-based only) or 1 to 7
    retentionDays: number; // Days to keep backups (older deleted if > 2 backups exist)
    hasPassword: boolean;
    lastBackupTimestamp: number | null;
    lastStatus: 'SUCCESS' | 'FAILED' | 'NONE' | null;
    lastMessage: string | null;
    lastErrorDetail?: string | null;
}

const ensureAbsoluteUri = (path: string) => {
    if (!path) return '';
    if (path.startsWith('file://') || path.startsWith('content://')) return path;
    const cleanPath = path.replace(/^[/\\]+/, '');
    return `file:///${cleanPath}`;
};

/**
 * Loads current auto-backup configuration from AsyncStorage & SecureStore
 */
export const getAutoBackupConfig = async (): Promise<AutoBackupConfig> => {
    try {
        const [
            enabledStr,
            freqStr,
            retentionStr,
            lastTsStr,
            lastStatus,
            lastMessage,
            lastErrorDetail,
            savedPassword,
            afterTxStr,
        ] = await Promise.all([
            AsyncStorage.getItem(STORAGE_KEY_ENABLED),
            AsyncStorage.getItem(STORAGE_KEY_FREQUENCY),
            AsyncStorage.getItem(STORAGE_KEY_RETENTION),
            AsyncStorage.getItem(STORAGE_KEY_LAST_TIMESTAMP),
            AsyncStorage.getItem(STORAGE_KEY_LAST_STATUS),
            AsyncStorage.getItem(STORAGE_KEY_LAST_MESSAGE),
            AsyncStorage.getItem(STORAGE_KEY_LAST_ERROR_DETAIL),
            SecureStore.getItemAsync(SECURE_STORE_PASSWORD_KEY),
            AsyncStorage.getItem(STORAGE_KEY_BACKUP_AFTER_TX),
        ]);

        const rawFreq = freqStr ? parseInt(freqStr, 10) : DEFAULT_FREQUENCY_DAYS;
        // Frequency clamped between 0 and 7 days (0 = after transaction only)
        const frequencyDays = isNaN(rawFreq) ? DEFAULT_FREQUENCY_DAYS : Math.max(0, Math.min(7, rawFreq));

        const rawRetention = retentionStr ? parseInt(retentionStr, 10) : DEFAULT_RETENTION_DAYS;
        const retentionDays = isNaN(rawRetention) || rawRetention < 1 ? DEFAULT_RETENTION_DAYS : rawRetention;

        const lastBackupTimestamp = lastTsStr ? parseInt(lastTsStr, 10) : null;
        const backupAfterTransaction = afterTxStr === 'true' || frequencyDays === 0;

        return {
            enabled: enabledStr === 'true',
            backupAfterTransaction,
            frequencyDays,
            retentionDays,
            hasPassword: !!savedPassword && savedPassword.length >= 4,
            lastBackupTimestamp: isNaN(lastBackupTimestamp as number) ? null : lastBackupTimestamp,
            lastStatus: (lastStatus as any) || null,
            lastMessage: lastMessage || null,
            lastErrorDetail: lastErrorDetail || null,
        };
    } catch (e) {
        console.error("Failed to load auto-backup config:", e);
        return {
            enabled: false,
            backupAfterTransaction: false,
            frequencyDays: DEFAULT_FREQUENCY_DAYS,
            retentionDays: DEFAULT_RETENTION_DAYS,
            hasPassword: false,
            lastBackupTimestamp: null,
            lastStatus: null,
            lastMessage: null,
            lastErrorDetail: null,
        };
    }
};

/**
 * Saves auto-backup configuration
 */
export const saveAutoBackupConfig = async (
    enabled: boolean,
    frequencyDays: number,
    retentionDays: number,
    password?: string,
    backupAfterTransaction?: boolean
): Promise<void> => {
    const prevConfig = await getAutoBackupConfig();
    // Clamp frequency between 0 and 7 days (0 = after transaction only)
    const safeFrequency = Math.max(0, Math.min(7, Math.round(frequencyDays)));
    const safeRetention = Math.max(1, Math.round(retentionDays));

    const promises: Promise<any>[] = [
        AsyncStorage.setItem(STORAGE_KEY_ENABLED, enabled ? 'true' : 'false'),
        AsyncStorage.setItem(STORAGE_KEY_FREQUENCY, safeFrequency.toString()),
        AsyncStorage.setItem(STORAGE_KEY_RETENTION, safeRetention.toString()),
    ];

    if (backupAfterTransaction !== undefined) {
        promises.push(
            AsyncStorage.setItem(STORAGE_KEY_BACKUP_AFTER_TX, backupAfterTransaction ? 'true' : 'false')
        );
    } else if (safeFrequency === 0) {
        promises.push(
            AsyncStorage.setItem(STORAGE_KEY_BACKUP_AFTER_TX, 'true')
        );
    }

    await Promise.all(promises);

    if (password && password.trim().length >= 4) {
        await SecureStore.setItemAsync(SECURE_STORE_PASSWORD_KEY, password.trim());
    }

    if (prevConfig.enabled !== enabled) {
        await logActivity({
            category: 'SYSTEM',
            action: enabled ? 'AUTO_BACKUP_ON' : 'AUTO_BACKUP_OFF',
            title: `Google Drive Auto-Backup turned ${enabled ? 'ON' : 'OFF'}`,
            details: enabled
                ? (safeFrequency === 0 ? 'Backed up after every transaction.' : `Scheduled every ${safeFrequency} day(s).`)
                : 'Automatic Google Drive cloud backup paused.',
            previousValue: prevConfig.enabled ? 'ON' : 'OFF',
            newValue: enabled ? 'ON' : 'OFF',
            source: 'Backup Settings',
        });
    }
};

export const setBackupAfterTransaction = async (enabled: boolean): Promise<void> => {
    const prevStr = await AsyncStorage.getItem(STORAGE_KEY_BACKUP_AFTER_TX);
    const prev = prevStr === 'true';
    await AsyncStorage.setItem(STORAGE_KEY_BACKUP_AFTER_TX, enabled ? 'true' : 'false');
    if (prev !== enabled) {
        await logActivity({
            category: 'SYSTEM',
            action: enabled ? 'BACKUP_AFTER_TX_ON' : 'BACKUP_AFTER_TX_OFF',
            title: `Instant Cloud Backup After Transaction ${enabled ? 'ON' : 'OFF'}`,
            previousValue: prev ? 'ON' : 'OFF',
            newValue: enabled ? 'ON' : 'OFF',
            source: 'Backup Settings',
        });
    }
};

export const getAutoBackupPassword = async (): Promise<string | null> => {
    try {
        return await SecureStore.getItemAsync(SECURE_STORE_PASSWORD_KEY);
    } catch (e) {
        return null;
    }
};

export const setAutoBackupPassword = async (password: string): Promise<void> => {
    if (!password || password.trim().length < 4) {
        throw new Error("Password must be at least 4 characters.");
    }
    await SecureStore.setItemAsync(SECURE_STORE_PASSWORD_KEY, password.trim());
};

/**
 * Executes the auto-backup to Google Drive:
 * 1. Verifies Google Drive credentials and auto-backup password.
 * 2. Encrypts the local database.
 * 3. Uploads timestamped file to Google Drive.
 * 4. Cleans up backups older than retentionDays (keeping at least 2 newest).
 * 5. Updates status and timestamp.
 */
export const performAutoBackup = async (
    manual: boolean = false,
    customPassword?: string
): Promise<{ success: boolean; message: string; timestamp?: number; errorDetail?: string; isUserIssue?: boolean }> => {
    const config = await getAutoBackupConfig();

    if (!manual && !config.enabled) {
        return { success: false, message: 'Auto-backup is disabled.' };
    }

    const token = await getValidGoogleAccessToken();
    if (!token) {
        const msg = 'Google Drive account is not connected or token expired. Please connect in Settings.';
        await AsyncStorage.setItem(STORAGE_KEY_LAST_STATUS, 'FAILED');
        await AsyncStorage.setItem(STORAGE_KEY_LAST_MESSAGE, msg);
        await AsyncStorage.setItem(STORAGE_KEY_LAST_ERROR_DETAIL, msg);
        return { success: false, message: msg, errorDetail: msg, isUserIssue: true };
    }

    let password = customPassword || (await getAutoBackupPassword());
    if (customPassword && customPassword.trim().length >= 4) {
        try {
            await SecureStore.setItemAsync(SECURE_STORE_PASSWORD_KEY, customPassword.trim());
        } catch { /* ignore secure store write error */ }
    }

    if (!password) {
        const msg = 'No encryption password set. Please set an encryption password to secure your backup.';
        await AsyncStorage.setItem(STORAGE_KEY_LAST_STATUS, 'FAILED');
        await AsyncStorage.setItem(STORAGE_KEY_LAST_MESSAGE, msg);
        await AsyncStorage.setItem(STORAGE_KEY_LAST_ERROR_DETAIL, msg);
        return { success: false, message: msg, errorDetail: msg, isUserIssue: true };
    }

    const now = new Date();
    const pad = (n: number) => (n < 10 ? '0' + n : n.toString());
    const dateFormatted = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const fileName = `CleverCash_Backup_${dateFormatted}.enc`;
    const tempLocalPath = ensureAbsoluteUri(`${documentDirectory}Temp_AutoBackup_${now.getTime()}.enc`);

    try {
        const payloadString = await createBackupPayload();
        const encryptedData = await encryptBackup(payloadString, password);

        await writeAsStringAsync(tempLocalPath, encryptedData, { encoding: EncodingType.UTF8 });

        // Upload timestamped file with automatic token refresh recovery
        const uploadResult = await uploadBackupToDriveDetailed(token, tempLocalPath, null, fileName);
        if (!uploadResult.success) {
            throw new Error(uploadResult.error || 'Google Drive upload request failed.');
        }

        // Apply retention cleanup (safeguards 2 newest backups, deletes older than retentionDays)
        const cleanupResult = await cleanupOldBackups(token, config.retentionDays);

        const currentTs = Date.now();
        const successMsg = `Backup saved (${cleanupResult.keptCount} active, ${cleanupResult.deletedCount} pruned)`;

        await AsyncStorage.setItem(STORAGE_KEY_LAST_TIMESTAMP, currentTs.toString());
        await AsyncStorage.setItem(STORAGE_KEY_LAST_STATUS, 'SUCCESS');
        await AsyncStorage.setItem(STORAGE_KEY_LAST_MESSAGE, successMsg);
        await AsyncStorage.removeItem(STORAGE_KEY_LAST_ERROR_DETAIL);

        return { success: true, message: successMsg, timestamp: currentTs };
    } catch (error: any) {
        console.error("Auto-backup failed:", error);
        const classified = classifyError(error, 'Auto Backup');
        const userFacingMsg = classified.userFacingMessage;
        const technicalDetail = classified.technicalDetails;

        await AsyncStorage.setItem(STORAGE_KEY_LAST_STATUS, 'FAILED');
        await AsyncStorage.setItem(STORAGE_KEY_LAST_MESSAGE, userFacingMsg);
        await AsyncStorage.setItem(STORAGE_KEY_LAST_ERROR_DETAIL, technicalDetail);

        return { 
            success: false, 
            message: userFacingMsg, 
            errorDetail: technicalDetail, 
            isUserIssue: classified.isUserIssue 
        };
    } finally {
        try {
            await deleteAsync(tempLocalPath, { idempotent: true });
        } catch (e) {
            // ignore
        }
    }
};

/**
 * Synchronizes local last-backup timestamp with the latest backup file present in Google Drive.
 * Prevents showing stale dates (e.g. from older restored payloads or another device).
 */
export const syncLastBackupTimestampFromDrive = async (
    accessTokenOverride?: string
): Promise<number | null> => {
    try {
        const token = accessTokenOverride || (await getValidGoogleAccessToken());
        const existingStr = await AsyncStorage.getItem(STORAGE_KEY_LAST_TIMESTAMP);
        const existingTs = existingStr ? parseInt(existingStr, 10) : NaN;
        const fallbackTs = Number.isFinite(existingTs) ? existingTs : null;

        if (!token) return fallbackTs;

        const { ok, files } = await listDriveBackupsDetailed(token);
        if (!ok) return fallbackTs;

        if (files.length === 0) {
            await AsyncStorage.removeItem(STORAGE_KEY_LAST_TIMESTAMP);
            return null;
        }

        const latestDriveTs = getDriveBackupEffectiveTimestamp(files[0]);
        if (latestDriveTs > 0) {
            await AsyncStorage.setItem(STORAGE_KEY_LAST_TIMESTAMP, String(latestDriveTs));
            return latestDriveTs;
        }
        return fallbackTs;
    } catch (err) {
        console.warn('syncLastBackupTimestampFromDrive warning:', err);
        return null;
    }
};

/**
 * Checks whether an auto-backup is due based on set frequency and executes it in background
 */
let isCheckingAutoBackup = false;

export const checkAndRunAutoBackup = async (): Promise<void> => {
    if (isCheckingAutoBackup) return;
    isCheckingAutoBackup = true;

    try {
        const config = await getAutoBackupConfig();
        if (!config.enabled) return;
        // If frequency is 0 (transaction-based only), skip periodic interval run
        if (config.frequencyDays <= 0) return;

        const now = Date.now();
        let lastTime = config.lastBackupTimestamp || 0;
        const intervalMs = config.frequencyDays * 24 * 60 * 60 * 1000;

        if (now - lastTime >= intervalMs) {
            const syncedDriveTs = await syncLastBackupTimestampFromDrive();
            if (syncedDriveTs && syncedDriveTs > lastTime) {
                lastTime = syncedDriveTs;
            }
            if (now - lastTime >= intervalMs) {
                console.log(`Auto-backup is due (Frequency: ${config.frequencyDays}d). Running in background...`);
                await performAutoBackup(false);
            }
        }
    } catch (e) {
        console.warn("Silent checkAndRunAutoBackup warning:", e);
    } finally {
        isCheckingAutoBackup = false;
    }
};

/**
 * Triggers an auto-backup after a transaction if enabled.
 * Uses debouncing so rapid sequential operations only trigger a single clean backup.
 */
let autoBackupTxDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let isPerformingTxAutoBackup = false;
let hasQueuedTxAutoBackup = false;

export const triggerAutoBackupAfterTransaction = (): void => {
    if (autoBackupTxDebounceTimer) {
        clearTimeout(autoBackupTxDebounceTimer);
    }

    autoBackupTxDebounceTimer = setTimeout(async () => {
        autoBackupTxDebounceTimer = null;
        try {
            const config = await getAutoBackupConfig();
            if (!config.enabled || !config.backupAfterTransaction) {
                return;
            }

            if (isPerformingTxAutoBackup) {
                hasQueuedTxAutoBackup = true;
                return;
            }

            isPerformingTxAutoBackup = true;
            try {
                console.log("Auto-backup triggered after transaction...");
                await performAutoBackup(false);
            } finally {
                isPerformingTxAutoBackup = false;
                if (hasQueuedTxAutoBackup) {
                    hasQueuedTxAutoBackup = false;
                    triggerAutoBackupAfterTransaction();
                }
            }
        } catch (err) {
            console.warn("Silent triggerAutoBackupAfterTransaction error:", err);
        }
    }, 2000);
};

