// src/services/GoogleDriveService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GoogleSignin } from '@react-native-google-signin/google-signin';

// --- NEW HYBRID FILE SYSTEM IMPORTS ---
import { readAsStringAsync, writeAsStringAsync, getInfoAsync, documentDirectory, EncodingType } from 'expo-file-system/legacy';

export const GOOGLE_DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.file'];
export const GOOGLE_WEB_CLIENT_ID = '117552214252-6j37oe0udmcin89ngr711k9s4affonok.apps.googleusercontent.com';

let isGoogleConfigured = false;

/**
 * Ensures GoogleSignin is configured before any token/API operation
 */
export const ensureGoogleConfigured = () => {
    if (!isGoogleConfigured) {
        try {
            GoogleSignin.configure({
                scopes: GOOGLE_DRIVE_SCOPES,
                webClientId: GOOGLE_WEB_CLIENT_ID,
                offlineAccess: true,
            });
            isGoogleConfigured = true;
        } catch (e) {
            console.warn("Failed to configure GoogleSignin:", e);
        }
    }
};

const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
const DRIVE_API_URL = 'https://www.googleapis.com/drive/v3/files';

// Helper to ensure absolute URI for File System compatibility
const ensureAbsoluteUri = (path: string) => {
    if (!path) return '';
    if (path.startsWith('file://') || path.startsWith('content://')) return path;
    const cleanPath = path.replace(/^[/\\]+/, '');
    return `file:///${cleanPath}`;
};

// Checks if the user is logged in
export const getAccessToken = async (): Promise<string | null> => {
    return await AsyncStorage.getItem('@google_drive_token');
};

/**
 * Obtains a fresh Google OAuth access token.
 * If forceRefresh is true, purges the expired cached token from Google Play Services
 * to obtain a fresh token.
 */
export const getValidGoogleAccessToken = async (forceRefresh: boolean = false): Promise<string | null> => {
    try {
        ensureGoogleConfigured();
        const hasPlayServices = await GoogleSignin.hasPlayServices();
        if (!hasPlayServices) return null;

        const currentCached = await AsyncStorage.getItem('@google_drive_token');

        if (forceRefresh && currentCached) {
            try {
                await GoogleSignin.clearCachedAccessToken(currentCached);
            } catch (err) {
                // Ignore clearing errors
            }
        }

        // Silent sign-in to refresh identity if needed
        try {
            await GoogleSignin.signInSilently();
        } catch (silentErr) {
            // Handled gracefully
        }

        const tokens = await GoogleSignin.getTokens();
        if (tokens?.accessToken) {
            await AsyncStorage.setItem('@google_drive_token', tokens.accessToken);
            return tokens.accessToken;
        }
    } catch (e) {
        console.warn("Failed to get fresh Google token:", e);
    }

    if (!forceRefresh) {
        const cached = await AsyncStorage.getItem('@google_drive_token');
        if (cached) return cached;
    }

    return null;
};

// 1. LIST BACKUPS (Find existing backup)
export const findExistingBackup = async (accessToken: string, fileName?: string): Promise<string | null> => {
    try {
        const query = fileName 
            ? encodeURIComponent(`name='${fileName}' and trashed=false`)
            : encodeURIComponent(`name contains 'CleverCash_Backup' and trashed=false`);
        
        let tokenToUse = accessToken;
        let response = await fetch(`${DRIVE_API_URL}?q=${query}&spaces=drive&orderBy=createdTime desc`, {
            method: 'GET',
            headers: { Authorization: `Bearer ${tokenToUse}` },
        });

        if (response.status === 401) {
            const fresh = await getValidGoogleAccessToken(true);
            if (fresh) {
                tokenToUse = fresh;
                response = await fetch(`${DRIVE_API_URL}?q=${query}&spaces=drive&orderBy=createdTime desc`, {
                    method: 'GET',
                    headers: { Authorization: `Bearer ${tokenToUse}` },
                });
            }
        }

        if (!response.ok) return null;

        const data = await response.json();
        if (data.files && data.files.length > 0) {
            return data.files[0].id;
        }
        return null;
    } catch (e) {
        console.error("findExistingBackup error:", e);
        return null;
    }
};

export interface DriveUploadResult {
    success: boolean;
    fileId?: string;
    error?: string;
    statusCode?: number;
}

// 2. CREATE / UPLOAD (Export to Drive with detailed status & auto 401 recovery)
export const uploadBackupToDriveDetailed = async (
    accessToken: string, 
    fileUri: string, 
    existingFileId?: string | null,
    fileName: string = 'CleverCash_Backup.enc'
): Promise<DriveUploadResult> => {
    try {
        const absoluteUri = ensureAbsoluteUri(fileUri);
        const fileInfo = await getInfoAsync(absoluteUri);
        if (!fileInfo.exists) {
            return {
                success: false,
                error: `Backup payload file does not exist at ${absoluteUri}`,
            };
        }

        // Safely read base64 for upload
        const fileContentBase64 = await readAsStringAsync(absoluteUri, { encoding: EncodingType.Base64 });
        
        // Metadata for Google Drive
        const metadata = {
            name: fileName,
            mimeType: 'application/octet-stream',
        };

        const boundary = 'foo_bar_baz';
        let body = `--${boundary}\r\n`;
        body += 'Content-Type: application/json; charset=UTF-8\r\n\r\n';
        body += JSON.stringify(metadata) + '\r\n';
        body += `--${boundary}\r\n`;
        body += 'Content-Transfer-Encoding: base64\r\n';
        body += 'Content-Type: application/octet-stream\r\n\r\n';
        body += fileContentBase64 + '\r\n';
        body += `--${boundary}--`;

        const url = existingFileId 
            ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=multipart`
            : DRIVE_UPLOAD_URL;
            
        const method = existingFileId ? 'PATCH' : 'POST';

        let tokenToUse = accessToken;
        let response = await fetch(url, {
            method: method,
            headers: {
                Authorization: `Bearer ${tokenToUse}`,
                'Content-Type': `multipart/related; boundary=${boundary}`,
            },
            body: body,
        });

        // If 401 Unauthorized, token has expired -> Force refresh and retry once
        if (response.status === 401) {
            console.log("Drive upload returned 401 (token expired). Refreshing token and retrying...");
            const freshToken = await getValidGoogleAccessToken(true);
            if (freshToken) {
                tokenToUse = freshToken;
                response = await fetch(url, {
                    method: method,
                    headers: {
                        Authorization: `Bearer ${tokenToUse}`,
                        'Content-Type': `multipart/related; boundary=${boundary}`,
                    },
                    body: body,
                });
            }
        }

        if (response.ok) {
            const data = await response.json();
            return { success: true, fileId: data?.id };
        } else {
            let errorDetails = '';
            try {
                const errJson = await response.json();
                errorDetails = errJson?.error?.message || JSON.stringify(errJson);
            } catch {
                errorDetails = await response.text();
            }
            console.error(`Google Drive upload HTTP error ${response.status}:`, errorDetails);
            return {
                success: false,
                statusCode: response.status,
                error: `Google Drive error (${response.status}): ${errorDetails || response.statusText || 'Upload failed'}`,
            };
        }
    } catch (error: any) {
        console.error("Upload Error:", error);
        return {
            success: false,
            error: error?.message || 'Network error during Google Drive upload.',
        };
    }
};

export const uploadBackupToDrive = async (
    accessToken: string, 
    fileUri: string, 
    existingFileId?: string | null,
    fileName: string = 'CleverCash_Backup.enc'
): Promise<boolean> => {
    const res = await uploadBackupToDriveDetailed(accessToken, fileUri, existingFileId, fileName);
    return res.success;
};

// 3. DOWNLOAD (Restore from Drive)
export const downloadBackupFromDrive = async (accessToken: string, fileId: string): Promise<string | null> => {
    try {
        const downloadUrl = `${DRIVE_API_URL}/${fileId}?alt=media`;
        const localUri = ensureAbsoluteUri(`${documentDirectory}Downloaded_Backup.enc`);

        let tokenToUse = accessToken;
        let response = await fetch(downloadUrl, {
            method: 'GET',
            headers: { Authorization: `Bearer ${tokenToUse}` },
        });

        if (response.status === 401) {
            const fresh = await getValidGoogleAccessToken(true);
            if (fresh) {
                tokenToUse = fresh;
                response = await fetch(downloadUrl, {
                    method: 'GET',
                    headers: { Authorization: `Bearer ${tokenToUse}` },
                });
            }
        }

        if (!response.ok) {
            console.error(`Google Drive download error (${response.status})`);
            return null;
        }

        // Drive returns raw binary string, we need to save it locally to decrypt it
        const textData = await response.text(); 
        
        // Save the downloaded text
        await writeAsStringAsync(localUri, textData, { encoding: EncodingType.UTF8 });
        
        return localUri;
    } catch (error) {
        console.error("Download Error:", error);
        return null;
    }
};

// 4. DELETE (Remove Backup)
export const deleteBackupFromDrive = async (accessToken: string, fileId: string): Promise<boolean> => {
    try {
        let tokenToUse = accessToken;
        let response = await fetch(`${DRIVE_API_URL}/${fileId}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${tokenToUse}` },
        });

        if (response.status === 401) {
            const fresh = await getValidGoogleAccessToken(true);
            if (fresh) {
                tokenToUse = fresh;
                response = await fetch(`${DRIVE_API_URL}/${fileId}`, {
                    method: 'DELETE',
                    headers: { Authorization: `Bearer ${tokenToUse}` },
                });
            }
        }

        return response.ok;
    } catch (error) {
        console.error("Delete Error:", error);
        return false;
    }
};

export interface DriveBackupFile {
    id: string;
    name: string;
    createdTime: string;
    modifiedTime?: string;
    size?: string;
}

/**
 * Returns the effective latest timestamp (ms) of a Google Drive backup file,
 * preferring the newer of modifiedTime and createdTime so overwritten backups
 * or older file creations still reflect their true latest upload time.
 */
export const getDriveBackupEffectiveTimestamp = (file: Pick<DriveBackupFile, 'createdTime' | 'modifiedTime'>): number => {
    const createdMs = file.createdTime ? new Date(file.createdTime).getTime() : 0;
    const modifiedMs = file.modifiedTime ? new Date(file.modifiedTime).getTime() : 0;
    const validCreated = Number.isFinite(createdMs) ? createdMs : 0;
    const validModified = Number.isFinite(modifiedMs) ? modifiedMs : 0;
    return Math.max(validCreated, validModified);
};

// 5. LIST ALL BACKUPS (Sorted newest first, with API success status)
export const listDriveBackupsDetailed = async (
    accessToken: string
): Promise<{ ok: boolean; files: DriveBackupFile[] }> => {
    try {
        const query = encodeURIComponent(`name contains 'CleverCash_Backup' and trashed=false`);
        const url = `${DRIVE_API_URL}?q=${query}&spaces=drive&fields=files(id,name,createdTime,modifiedTime,size)&orderBy=modifiedTime desc,createdTime desc`;

        let tokenToUse = accessToken;
        let response = await fetch(url, {
            method: 'GET',
            headers: { Authorization: `Bearer ${tokenToUse}` },
        });

        if (response.status === 401) {
            const fresh = await getValidGoogleAccessToken(true);
            if (fresh) {
                tokenToUse = fresh;
                response = await fetch(url, {
                    method: 'GET',
                    headers: { Authorization: `Bearer ${tokenToUse}` },
                });
            }
        }

        if (!response.ok) return { ok: false, files: [] };
        const data = await response.json();
        const files: DriveBackupFile[] = (data.files || []).map((f: any) => ({
            id: f.id,
            name: f.name,
            createdTime: f.modifiedTime || f.createdTime || new Date().toISOString(),
            modifiedTime: f.modifiedTime || f.createdTime,
            size: f.size,
        }));

        files.sort((a, b) => getDriveBackupEffectiveTimestamp(b) - getDriveBackupEffectiveTimestamp(a));
        return { ok: true, files };
    } catch (e) {
        console.warn("Failed to list backups from Drive:", e);
        return { ok: false, files: [] };
    }
};

export const listDriveBackups = async (accessToken: string): Promise<DriveBackupFile[]> => {
    const { files } = await listDriveBackupsDetailed(accessToken);
    return files;
};

// 6. CLEANUP OLD BACKUPS (Retention Policy)
// Permanently deletes backups older than retentionDays ONLY IF more than 2 backups exist.
// At least 2 newest backups are always kept safely.
export const cleanupOldBackups = async (
    accessToken: string,
    retentionDays: number = 7
): Promise<{ deletedCount: number; keptCount: number }> => {
    try {
        const files = await listDriveBackups(accessToken);
        // Requirement: "older than 7 days would be deleted permanently if more than 2 backups exists"
        if (files.length <= 2) {
            return { deletedCount: 0, keptCount: files.length };
        }

        const now = Date.now();
        const msPerDay = 24 * 60 * 60 * 1000;
        let deletedCount = 0;

        // The first 2 files (index 0 and 1) are the newest backups -> NEVER delete them
        for (let i = 2; i < files.length; i++) {
            const file = files[i];
            const fileTime = getDriveBackupEffectiveTimestamp(file);
            const ageInDays = (now - fileTime) / msPerDay;

            if (ageInDays > retentionDays) {
                const deleted = await deleteBackupFromDrive(accessToken, file.id);
                if (deleted) deletedCount++;
            }
        }

        return { deletedCount, keptCount: files.length - deletedCount };
    } catch (error) {
        console.error("Cleanup old backups error:", error);
        return { deletedCount: 0, keptCount: 0 };
    }
};