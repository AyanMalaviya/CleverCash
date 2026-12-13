// src/services/BackupPayloadService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import { readAsStringAsync, writeAsStringAsync, deleteAsync, documentDirectory, EncodingType, makeDirectoryAsync, getInfoAsync, readDirectoryAsync } from 'expo-file-system/legacy';
import { checkpointDatabaseWal, DB_NAME, resetDatabaseConnection, initializeDatabase } from '../database/db';
import { setupDefaultCategories } from '../database/defaultCategories';
import { runChunkedIdleWork } from '../utils/idleTask';

export const ensureAbsoluteUri = (path: string): string => {
    if (!path) return '';
    if (path.startsWith('file://') || path.startsWith('content://')) return path;
    const cleanPath = path.replace(/^[/\\]+/, '');
    return `file:///${cleanPath}`;
};

const EXCLUDED_STORAGE_KEYS = new Set([
    '@google_drive_token', // device session token (must not overwrite across accounts/sessions)
    '@google_drive_email',
    '@last_auto_backup_timestamp', // cloud sync metadata belongs to current Drive state, not old snapshot
    '@last_auto_backup_status',
    '@last_auto_backup_message',
    '@last_auto_backup_error_detail',
    '@clevercash_expo_push_token',
    '@clevercash_fcm_token',
    '@clevercash_push_synced_uid',
    '@clevercash_push_last_sync_timestamp',
]);

export interface BackupPackage {
    version: 2;
    timestamp: number;
    database: string; // base64 representation of SQLite database
    userSettings: Record<string, string>; // User settings from AsyncStorage
    assets: Record<string, string>; // Relative filename -> base64 file data
}

/**
 * Creates an encrypted backup package containing:
 * 1. The full SQLite database file (finance_tracker.db)
 * 2. User settings & preferences from AsyncStorage (@account_order, @user_upi_id, layouts, theme, timezone, etc.)
 * 3. All custom category icon assets (1:1 ratio images)
 */
const sanitizeDashboardLayoutJson = (jsonStr: string): string => {
    try {
        const parsed = JSON.parse(jsonStr);
        if (Array.isArray(parsed)) {
            const sanitized = parsed.filter(
                (w: any) => w && w.id !== 'CHART' && w.id !== 'PENDING' && w.id !== 'ACTIONS'
            );
            return JSON.stringify(sanitized);
        }
    } catch {
        // Fallback to original
    }
    return jsonStr;
};

export const createBackupPayload = async (): Promise<string> => {
    // 0. Force SQLite WAL checkpoint so all uncommitted frames flush into the main DB file
    await checkpointDatabaseWal();

    // 1. Read SQLite DB
    const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
    const rawDbPath = `${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${DB_NAME}`;
    const absoluteDbPath = ensureAbsoluteUri(rawDbPath);

    const fileInfo = await getInfoAsync(absoluteDbPath);
    if (!fileInfo.exists) {
        throw new Error(`Database file could not be found at ${absoluteDbPath}. Please add an account or transaction before creating a backup.`);
    }

    const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });

    // 2. Read User Settings from AsyncStorage in one batch IPC call
    const allKeys = await AsyncStorage.getAllKeys();
    const keysToBackup = allKeys.filter((key) => !EXCLUDED_STORAGE_KEYS.has(key));
    const settingsToSave: Record<string, string> = {};
    if (keysToBackup.length > 0) {
        try {
            const pairs = await AsyncStorage.multiGet(keysToBackup);
            for (const [key, val] of pairs) {
                if (val !== null) {
                    settingsToSave[key] = key === '@dashboard_layout' ? sanitizeDashboardLayoutJson(val) : val;
                }
            }
        } catch (batchErr) {
            console.warn('Batch AsyncStorage read warning, falling back per key:', batchErr);
            for (const key of keysToBackup) {
                try {
                    const val = await AsyncStorage.getItem(key);
                    if (val !== null) {
                        settingsToSave[key] = key === '@dashboard_layout' ? sanitizeDashboardLayoutJson(val) : val;
                    }
                } catch (kErr) {
                    console.warn(`Failed reading setting key ${key}:`, kErr);
                }
            }
        }
    }

    // 3. Read Category Icon Assets in parallel
    const assetsToSave: Record<string, string> = {};
    const iconsDir = ensureAbsoluteUri(`${documentDirectory}category_icons/`);
    try {
        const dirInfo = await getInfoAsync(iconsDir);
        if (dirInfo.exists && dirInfo.isDirectory) {
            const files = await readDirectoryAsync(iconsDir);
            const normalizedIconsDir = iconsDir.endsWith('/') ? iconsDir : `${iconsDir}/`;
            await runChunkedIdleWork(
                files,
                async (file) => {
                    try {
                        const filePath = ensureAbsoluteUri(`${normalizedIconsDir}${file}`);
                        const contentBase64 = await readAsStringAsync(filePath, { encoding: EncodingType.Base64 });
                        assetsToSave[file] = contentBase64;
                    } catch (readErr) {
                        console.warn(`Failed reading asset ${file}:`, readErr);
                    }
                },
                { maxItemsPerSlice: 5, timeout: 1000 }
            );
        }
    } catch {
        // no assets directory or empty
    }

    const payload: BackupPackage = {
        version: 2,
        timestamp: Date.now(),
        database: dbBase64,
        userSettings: settingsToSave,
        assets: assetsToSave,
    };

    return JSON.stringify(payload);
};

/**
 * Restores a decrypted backup payload:
 * 1. Restores the SQLite database file
 * 2. Restores user settings into AsyncStorage
 * 3. Extracts and saves custom category icon assets to documentDirectory/category_icons/
 *
 * Backwards compatible with legacy single-DB string backups!
 */
export const restoreBackupPayload = async (
    decryptedContent: string
): Promise<{ settingsCount: number; assetsCount: number }> => {
    let dbBase64: string;
    let settingsToRestore: Record<string, string> | null = null;
    let assetsToRestore: Record<string, string> | null = null;

    try {
        const parsed = JSON.parse(decryptedContent);
        if (parsed && typeof parsed.database === 'string') {
            // New package format
            dbBase64 = parsed.database;
            settingsToRestore = parsed.userSettings || null;
            assetsToRestore = parsed.assets || null;
        } else {
            // Decrypted string happened to be JSON but not our package format
            dbBase64 = decryptedContent;
        }
    } catch {
        // Legacy format: raw SQLite DB base64 string
        dbBase64 = decryptedContent;
    }

    // 1. Restore Database cleanly with stale WAL/SHM cleanup
    const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
    const rawDbPath = `${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${DB_NAME}`;
    const absoluteDbPath = ensureAbsoluteUri(rawDbPath);

    await resetDatabaseConnection();
    try {
        await Promise.all([
            deleteAsync(ensureAbsoluteUri(`${rawDbPath}-wal`), { idempotent: true }),
            deleteAsync(ensureAbsoluteUri(`${rawDbPath}-shm`), { idempotent: true }),
        ]);
    } catch {
        // Safe to ignore if non-existent
    }
    await writeAsStringAsync(absoluteDbPath, dbBase64, { encoding: EncodingType.Base64 });

    await initializeDatabase();
    await setupDefaultCategories();

    // 2. Restore User Settings into AsyncStorage via batch multiSet
    let settingsCount = 0;
    if (settingsToRestore) {
        const pairs: [string, string][] = [];
        for (const [key, value] of Object.entries(settingsToRestore)) {
            if (!EXCLUDED_STORAGE_KEYS.has(key) && typeof value === 'string') {
                const finalVal = key === '@dashboard_layout' ? sanitizeDashboardLayoutJson(value) : value;
                pairs.push([key, finalVal]);
            }
        }
        if (pairs.length > 0) {
            try {
                await AsyncStorage.multiSet(pairs);
                settingsCount = pairs.length;
            } catch (batchErr) {
                console.warn('Batch AsyncStorage restore warning, falling back per key:', batchErr);
                for (const [key, finalVal] of pairs) {
                    try {
                        await AsyncStorage.setItem(key, finalVal);
                        settingsCount++;
                    } catch (sErr) {
                        console.warn(`Failed restoring setting ${key}:`, sErr);
                    }
                }
            }
        }
    }

    // 3. Restore Category Icon Assets in parallel (guarding against path traversal)
    let assetsCount = 0;
    if (assetsToRestore) {
        const iconsDir = ensureAbsoluteUri(`${documentDirectory}category_icons/`);
        try {
            await makeDirectoryAsync(iconsDir, { intermediates: true });
        } catch {
            // directory already exists
        }
        const normalizedIconsDir = iconsDir.endsWith('/') ? iconsDir : `${iconsDir}/`;
        await runChunkedIdleWork(
            Object.entries(assetsToRestore),
            async ([fileName, base64Content]) => {
                if (!fileName || fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
                    return;
                }
                try {
                    const targetPath = ensureAbsoluteUri(`${normalizedIconsDir}${fileName}`);
                    await writeAsStringAsync(targetPath, base64Content, { encoding: EncodingType.Base64 });
                    assetsCount++;
                } catch (aErr) {
                    console.warn(`Failed restoring asset ${fileName}:`, aErr);
                }
            },
            { maxItemsPerSlice: 5, timeout: 1000 }
        );
    }

    return { settingsCount, assetsCount };
};
