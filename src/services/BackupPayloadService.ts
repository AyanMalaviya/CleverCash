// src/services/BackupPayloadService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import { readAsStringAsync, writeAsStringAsync, documentDirectory, EncodingType, makeDirectoryAsync, getInfoAsync, readDirectoryAsync } from 'expo-file-system/legacy';
import * as FileSystem from 'expo-file-system';
import { resetDatabaseConnection, initializeDatabase } from '../database/db';
import { setupDefaultCategories } from '../database/services';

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
export const createBackupPayload = async (): Promise<string> => {
    // 1. Read SQLite DB
    const dbName = 'finance_tracker.db';
    const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
    const absoluteDbPath = `${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`;
    const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });

    // 2. Read User Settings from AsyncStorage
    const allKeys = await AsyncStorage.getAllKeys();
    const settingsToSave: Record<string, string> = {};
    for (const key of allKeys) {
        if (!EXCLUDED_STORAGE_KEYS.has(key)) {
            try {
                const val = await AsyncStorage.getItem(key);
                if (val !== null) {
                    settingsToSave[key] = val;
                }
            } catch (kErr) {
                console.warn(`Failed reading setting key ${key}:`, kErr);
            }
        }
    }

    // 3. Read Category Icon Assets (1:1 ratio custom user icons)
    const assetsToSave: Record<string, string> = {};
    const iconsDir = `${documentDirectory}category_icons/`;
    try {
        const dirInfo = await getInfoAsync(iconsDir);
        if (dirInfo.exists && dirInfo.isDirectory) {
            const files = await readDirectoryAsync(iconsDir);
            for (const file of files) {
                try {
                    const filePath = `${iconsDir}${file}`;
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
    const absoluteDbPath = `${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`;
    await resetDatabaseConnection();
    await writeAsStringAsync(absoluteDbPath, dbBase64, { encoding: EncodingType.Base64 });

    const walFile = new FileSystem.File(`${absoluteDbPath}-wal`);
    if (walFile.exists) await walFile.delete();
    const shmFile = new FileSystem.File(`${absoluteDbPath}-shm`);
    if (shmFile.exists) await shmFile.delete();

    await initializeDatabase();
    await setupDefaultCategories();

    // 2. Restore User Settings into AsyncStorage
    let settingsCount = 0;
    if (settingsToRestore) {
        for (const [key, value] of Object.entries(settingsToRestore)) {
            if (!EXCLUDED_STORAGE_KEYS.has(key)) {
                try {
                    await AsyncStorage.setItem(key, value);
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
        const iconsDir = `${documentDirectory}category_icons/`;
        try {
            await makeDirectoryAsync(iconsDir, { intermediates: true });
        } catch {
            // directory already exists
        }
        for (const [fileName, base64Content] of Object.entries(assetsToRestore)) {
            try {
                const targetPath = `${iconsDir}${fileName}`;
                await writeAsStringAsync(targetPath, base64Content, { encoding: EncodingType.Base64 });
                assetsCount++;
            } catch (aErr) {
                console.warn(`Failed restoring asset ${fileName}:`, aErr);
            }
        }
    }

    return { settingsCount, assetsCount };
};
