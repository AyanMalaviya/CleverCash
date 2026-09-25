// src/services/GoogleDriveService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';

// --- NEW HYBRID FILE SYSTEM IMPORTS ---
import { readAsStringAsync, writeAsStringAsync, documentDirectory, EncodingType } from 'expo-file-system/legacy';

const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
const DRIVE_API_URL = 'https://www.googleapis.com/drive/v3/files';

// Helper to ensure absolute URI for File System compatibility
const ensureAbsoluteUri = (path: string) => {
    if (!path) return '';
    return path.startsWith('file://') || path.startsWith('content://') ? path : `file://${path}`;
};

// Checks if the user is logged in
export const getAccessToken = async (): Promise<string | null> => {
    return await AsyncStorage.getItem('@google_drive_token');
};

// 1. LIST BACKUPS (Find existing backup)
export const findExistingBackup = async (accessToken: string, fileName: string = 'CleverCash_Backup.enc'): Promise<string | null> => {
    const query = encodeURIComponent(`name='${fileName}' and trashed=false`);
    const response = await fetch(`${DRIVE_API_URL}?q=${query}&spaces=drive`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
    });

    const data = await response.json();
    if (data.files && data.files.length > 0) {
        return data.files[0].id; // Return the file ID to edit/delete it later
    }
    return null;
};

// 2. CREATE / UPLOAD (Export to Drive)
export const uploadBackupToDrive = async (accessToken: string, fileUri: string, existingFileId?: string | null): Promise<boolean> => {
    try {
        const absoluteUri = ensureAbsoluteUri(fileUri);

        // FIX: Using legacy API to safely read base64/UTF8 for upload
        const fileContentBase64 = await readAsStringAsync(absoluteUri, { encoding: EncodingType.Base64 });
        
        // Metadata for Google Drive
        const metadata = {
            name: 'CleverCash_Backup.enc',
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

        // If a backup already exists, update it. Otherwise, create a new one.
        const url = existingFileId 
            ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=multipart`
            : DRIVE_UPLOAD_URL;
            
        const method = existingFileId ? 'PATCH' : 'POST';

        const response = await fetch(url, {
            method: method,
            headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': `multipart/related; boundary=${boundary}`,
                'Content-Length': body.length.toString(),
            },
            body: body,
        });

        return response.ok;
    } catch (error) {
        console.error("Upload Error:", error);
        return false;
    }
};

// 3. DOWNLOAD (Restore from Drive)
export const downloadBackupFromDrive = async (accessToken: string, fileId: string): Promise<string | null> => {
    try {
        const downloadUrl = `${DRIVE_API_URL}/${fileId}?alt=media`;
        const localUri = ensureAbsoluteUri(`${documentDirectory}Downloaded_Backup.enc`);

        const response = await fetch(downloadUrl, {
            method: 'GET',
            headers: { Authorization: `Bearer ${accessToken}` },
        });

        if (!response.ok) return null;

        // Drive returns raw binary string, we need to save it locally to decrypt it
        const textData = await response.text(); 
        
        // FIX: Using legacy API to save the downloaded text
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
        const response = await fetch(`${DRIVE_API_URL}/${fileId}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        return response.ok;
    } catch (error) {
        console.error("Delete Error:", error);
        return false;
    }
};