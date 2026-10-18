// src/services/BackupPayloadService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import { readAsStringAsync, writeAsStringAsync, deleteAsync, documentDirectory, EncodingType, makeDirectoryAsync, getInfoAsync, readDirectoryAsync } from 'expo-file-system/legacy';
import { resetDatabaseConnection, initializeDatabase, openDatabase } from '../database/db';
import { setupDefaultCategories } from '../database/defaultCategories';

export const ensureAbsoluteUri = (path: string): string => {
    if (!path) return '';
    if (path.startsWith('file://') || path.startsWith('content://')) return path;
    const cleanPath = path.replace(/^[/\\]+/, '');
    return `file:///${cleanPath}`;
};

const EXCLUDED_STORAGE_KEYS = new Set([
    '@google_drive_token', // device session token (must not overwrite across accounts/sessions)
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
    // 0. Force SQLite WAL checkpoint so that all uncommitted/in-memory writes are synced to disk
    try {
        const db = await openDatabase();
        await db.execAsync('PRAGMA wal_checkpoint(FULL);');
    } catch (chkErr) {
        console.warn('SQLite checkpoint before backup warning:', chkErr);
    }

    // 1. Read SQLite DB
    const dbName = 'finance_tracker.db';
    const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
    const rawDbPath = `${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`;
    const absoluteDbPath = ensureAbsoluteUri(rawDbPath);

    const fileInfo = await getInfoAsync(absoluteDbPath);
    if (!fileInfo.exists) {
        throw new Error(`Database file could not be found at ${absoluteDbPath}. Please add an account or transaction before creating a backup.`);
    }

    const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });

    // 2. Read User Settings from AsyncStorage
    const allKeys = await AsyncStorage.getAllKeys();
    const settingsToSave: Record<string, string> = {};
    for (const key of allKeys) {
        if (!EXCLUDED_STORAGE_KEYS.has(key)) {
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

    // 3. Read Category Icon Assets (1:1 ratio custom user icons)
    const assetsToSave: Record<string, string> = {};
    const iconsDir = ensureAbsoluteUri(`${documentDirectory}category_icons/`);
    try {
        const dirInfo = await getInfoAsync(iconsDir);
        if (dirInfo.exists && dirInfo.isDirectory) {
            const files = await readDirectoryAsync(iconsDir);
            for (const file of files) {
                try {
                    const filePath = ensureAbsoluteUri(`${iconsDir.endsWith('/') ? iconsDir : `${iconsDir}/`}${file}`);
                    const contentBase64 = await readAsStringAsync(filePath, { encoding: EncodingType.Base64 });
                    assetsToSave[file] = contentBase64;
                } catch (readErr) {
                    console.warn(`Failed reading asset ${file}:`, readErr);
                }
            }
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

    // 1. Restore Database
    const dbName = 'finance_tracker.db';
    const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
    const rawDbPath = `${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`;
    const absoluteDbPath = ensureAbsoluteUri(rawDbPath);

    await resetDatabaseConnection();
    await writeAsStringAsync(absoluteDbPath, dbBase64, { encoding: EncodingType.Base64 });

    try {
        await deleteAsync(ensureAbsoluteUri(`${rawDbPath}-wal`), { idempotent: true });
        await deleteAsync(ensureAbsoluteUri(`${rawDbPath}-shm`), { idempotent: true });
    } catch {
        // Safe to ignore if non-existent
    }

    await initializeDatabase();
    await setupDefaultCategories();

    // 2. Restore User Settings into AsyncStorage
    let settingsCount = 0;
    if (settingsToRestore) {
        for (const [key, value] of Object.entries(settingsToRestore)) {
            if (!EXCLUDED_STORAGE_KEYS.has(key)) {
                try {
                    const finalVal = key === '@dashboard_layout' ? sanitizeDashboardLayoutJson(value) : value;
                    await AsyncStorage.setItem(key, finalVal);
                    settingsCount++;
                } catch (sErr) {
                    console.warn(`Failed restoring setting ${key}:`, sErr);
                }
            }
        }
    }

    // 3. Restore Category Icon Assets
    let assetsCount = 0;
    if (assetsToRestore) {
        const iconsDir = ensureAbsoluteUri(`${documentDirectory}category_icons/`);
        try {
            await makeDirectoryAsync(iconsDir, { intermediates: true });
        } catch {
            // directory already exists
        }
        for (const [fileName, base64Content] of Object.entries(assetsToRestore)) {
            try {
                const targetPath = ensureAbsoluteUri(`${iconsDir.endsWith('/') ? iconsDir : `${iconsDir}/`}${fileName}`);
                await writeAsStringAsync(targetPath, base64Content, { encoding: EncodingType.Base64 });
                assetsCount++;
            } catch (aErr) {
                console.warn(`Failed restoring asset ${fileName}:`, aErr);
            }
        }
    }

    return { settingsCount, assetsCount };
};
