// src/services/AutoBackupService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';
import * as FileSystem from 'expo-file-system';
import { documentDirectory, readAsStringAsync, EncodingType } from 'expo-file-system/legacy';
import { GoogleSignin } from '@react-native-google-signin/google-signin';

import { encryptBackup } from '../database/security';
import { uploadBackupToDrive, cleanupOldBackups } from './GoogleDriveService';

export const STORAGE_KEY_ENABLED = '@auto_backup_enabled';
export const STORAGE_KEY_FREQUENCY = '@auto_backup_frequency_days';
export const STORAGE_KEY_RETENTION = '@auto_backup_retention_days';
export const STORAGE_KEY_LAST_TIMESTAMP = '@last_auto_backup_timestamp';
export const STORAGE_KEY_LAST_STATUS = '@last_auto_backup_status';
export const STORAGE_KEY_LAST_MESSAGE = '@last_auto_backup_message';
export const SECURE_STORE_PASSWORD_KEY = 'CLEVERCASH_AUTO_BACKUP_PASSWORD';

export const DEFAULT_FREQUENCY_DAYS = 1; // 1 to 7 days
export const DEFAULT_RETENTION_DAYS = 7; // Default 7 days

export interface AutoBackupConfig {
    enabled: boolean;
    frequencyDays: number; // 1 to 7
    retentionDays: number; // Days to keep backups (older deleted if > 2 backups exist)
    hasPassword: boolean;
    lastBackupTimestamp: number | null;
    lastStatus: 'SUCCESS' | 'FAILED' | 'NONE' | null;
    lastMessage: string | null;
}

const ensureAbsoluteUri = (path: string) => {
    if (!path) return '';
    return path.startsWith('file://') || path.startsWith('content://') ? path : `file://${path}`;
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
            savedPassword,
        ] = await Promise.all([
            AsyncStorage.getItem(STORAGE_KEY_ENABLED),
            AsyncStorage.getItem(STORAGE_KEY_FREQUENCY),
            AsyncStorage.getItem(STORAGE_KEY_RETENTION),
            AsyncStorage.getItem(STORAGE_KEY_LAST_TIMESTAMP),
            AsyncStorage.getItem(STORAGE_KEY_LAST_STATUS),
            AsyncStorage.getItem(STORAGE_KEY_LAST_MESSAGE),
            SecureStore.getItemAsync(SECURE_STORE_PASSWORD_KEY),
        ]);

        const rawFreq = freqStr ? parseInt(freqStr, 10) : DEFAULT_FREQUENCY_DAYS;
        // Frequency clamped between 1 and 7 days
        const frequencyDays = isNaN(rawFreq) ? DEFAULT_FREQUENCY_DAYS : Math.max(1, Math.min(7, rawFreq));

        const rawRetention = retentionStr ? parseInt(retentionStr, 10) : DEFAULT_RETENTION_DAYS;
        const retentionDays = isNaN(rawRetention) || rawRetention < 1 ? DEFAULT_RETENTION_DAYS : rawRetention;

        const lastBackupTimestamp = lastTsStr ? parseInt(lastTsStr, 10) : null;

        return {
            enabled: enabledStr === 'true',
            frequencyDays,
            retentionDays,
            hasPassword: !!savedPassword && savedPassword.length >= 4,
            lastBackupTimestamp: isNaN(lastBackupTimestamp as number) ? null : lastBackupTimestamp,
            lastStatus: (lastStatus as any) || null,
            lastMessage: lastMessage || null,
        };
    } catch (e) {
        console.error("Failed to load auto-backup config:", e);
        return {
            enabled: false,
            frequencyDays: DEFAULT_FREQUENCY_DAYS,
            retentionDays: DEFAULT_RETENTION_DAYS,
            hasPassword: false,
            lastBackupTimestamp: null,
            lastStatus: null,
            lastMessage: null,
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
    password?: string
): Promise<void> => {
    // Clamp frequency between 1 and 7 days
    const safeFrequency = Math.max(1, Math.min(7, Math.round(frequencyDays)));
    const safeRetention = Math.max(1, Math.round(retentionDays));

    await Promise.all([
        AsyncStorage.setItem(STORAGE_KEY_ENABLED, enabled ? 'true' : 'false'),
        AsyncStorage.setItem(STORAGE_KEY_FREQUENCY, safeFrequency.toString()),
        AsyncStorage.setItem(STORAGE_KEY_RETENTION, safeRetention.toString()),
    ]);

    if (password && password.trim().length >= 4) {
        await SecureStore.setItemAsync(SECURE_STORE_PASSWORD_KEY, password.trim());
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
 * Obtains a fresh Google OAuth access token silently
 */
export const getValidGoogleAccessToken = async (): Promise<string | null> => {
    try {
        const hasPlayServices = await GoogleSignin.hasPlayServices();
        if (hasPlayServices) {
            await GoogleSignin.signInSilently();
            const tokens = await GoogleSignin.getTokens();
            if (tokens.accessToken) {
                await AsyncStorage.setItem('@google_drive_token', tokens.accessToken);
                return tokens.accessToken;
            }
        }
    } catch (e) {
        // Fallback to cached token if silent signin fails
        const cached = await AsyncStorage.getItem('@google_drive_token');
        if (cached) return cached;
    }
    return null;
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
    manual: boolean = false
): Promise<{ success: boolean; message: string; timestamp?: number }> => {
    const config = await getAutoBackupConfig();

    if (!manual && !config.enabled) {
        return { success: false, message: 'Auto-backup is disabled.' };
    }

    const token = await getValidGoogleAccessToken();
    if (!token) {
        const msg = 'Google Drive account is not connected or token expired.';
        await AsyncStorage.setItem(STORAGE_KEY_LAST_STATUS, 'FAILED');
        await AsyncStorage.setItem(STORAGE_KEY_LAST_MESSAGE, msg);
        return { success: false, message: msg };
    }

    const password = await getAutoBackupPassword();
    if (!password) {
        const msg = 'No encryption password set for automatic backups.';
        await AsyncStorage.setItem(STORAGE_KEY_LAST_STATUS, 'FAILED');
        await AsyncStorage.setItem(STORAGE_KEY_LAST_MESSAGE, msg);
        return { success: false, message: msg };
    }

    const now = new Date();
    const pad = (n: number) => (n < 10 ? '0' + n : n.toString());
    const dateFormatted = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const fileName = `CleverCash_Backup_${dateFormatted}.enc`;
    const tempLocalPath = ensureAbsoluteUri(`${documentDirectory}Temp_AutoBackup_${now.getTime()}.enc`);

    try {
        const dbName = 'finance_tracker.db';
        const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
        const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);

        const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });
        const encryptedData = await encryptBackup(dbBase64, password);

        await new FileSystem.File(tempLocalPath).write(encryptedData);

        // Upload timestamped file
        const uploaded = await uploadBackupToDrive(token, tempLocalPath, null, fileName);
        if (!uploaded) {
            throw new Error('Google Drive upload request failed.');
        }

        // Apply retention cleanup (safeguards 2 newest backups, deletes older than retentionDays)
        const cleanupResult = await cleanupOldBackups(token, config.retentionDays);

        const currentTs = Date.now();
        const successMsg = `Backup saved (${cleanupResult.keptCount} active, ${cleanupResult.deletedCount} pruned)`;

        await AsyncStorage.setItem(STORAGE_KEY_LAST_TIMESTAMP, currentTs.toString());
        await AsyncStorage.setItem(STORAGE_KEY_LAST_STATUS, 'SUCCESS');
        await AsyncStorage.setItem(STORAGE_KEY_LAST_MESSAGE, successMsg);

        return { success: true, message: successMsg, timestamp: currentTs };
    } catch (error: any) {
        const errMsg = error?.message || 'Automatic backup encountered an error.';
        console.error("Auto-backup failed:", error);
        await AsyncStorage.setItem(STORAGE_KEY_LAST_STATUS, 'FAILED');
        await AsyncStorage.setItem(STORAGE_KEY_LAST_MESSAGE, errMsg);
        return { success: false, message: errMsg };
    } finally {
        try {
            const tempFile = new FileSystem.File(tempLocalPath);
            if (tempFile.exists) await tempFile.delete();
        } catch (e) {
            // ignore
        }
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

        const now = Date.now();
        const lastTime = config.lastBackupTimestamp || 0;
        const intervalMs = config.frequencyDays * 24 * 60 * 60 * 1000;

        if (now - lastTime >= intervalMs) {
            console.log(`Auto-backup is due (Frequency: ${config.frequencyDays}d). Running in background...`);
            await performAutoBackup(false);
        }
    } catch (e) {
        console.warn("Silent checkAndRunAutoBackup warning:", e);
    } finally {
        isCheckingAutoBackup = false;
    }
};

