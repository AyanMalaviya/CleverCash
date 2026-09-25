// src/screens/SettingsScreen.tsx
import React, { useState, useEffect } from 'react';
import { StyleSheet, Alert, ScrollView } from 'react-native';
import { List, Card, Text, Button, Divider, Dialog, Portal, TextInput as PaperInput } from 'react-native-paper';

// --- HYBRID FILE SYSTEM IMPORTS ---
// We use the new File() API for fast existence checks/deletions,
// and the legacy API exclusively for reading/writing binary data (Base64).
import * as FileSystem from 'expo-file-system';
import { documentDirectory, readAsStringAsync, writeAsStringAsync, EncodingType } from 'expo-file-system/legacy';

import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import * as SQLite from 'expo-sqlite';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';

import { encryptBackup, decryptBackup } from '../database/security';
import { factoryResetDatabase, setupDefaultCategories } from '../database/services';
import { initializeDatabase } from '../database/db'; 
import { uploadBackupToDrive, downloadBackupFromDrive, findExistingBackup, deleteBackupFromDrive } from '../services/GoogleDriveService';

// Helper to force absolute URIs for the strict new File System API
const ensureAbsoluteUri = (path: string) => {
    if (!path) return '';
    return path.startsWith('file://') || path.startsWith('content://') ? path : `file://${path}`;
};

export default function SettingsScreen({ navigation }: any) {
    // ==========================================
    // 1. NATIVE GOOGLE AUTHENTICATION SETUP
    // ==========================================
    const [accessToken, setAccessToken] = useState<string | null>(null);

    useEffect(() => {
        GoogleSignin.configure({
            scopes: ['https://www.googleapis.com/auth/drive.file'], 
            webClientId: '153752179759-dor3t2q4mt9tpsh4pp75g1ndp5racmn1.apps.googleusercontent.com', 
        });
    }, []);

    const promptAsync = async () => {
        try {
            await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
            await GoogleSignin.signIn();
            const tokens = await GoogleSignin.getTokens(); 
            
            if (tokens.accessToken) {
                setAccessToken(tokens.accessToken);
                Alert.alert("Connected", "Successfully linked to Google Drive!");
            }
        } catch (error: any) {
            if (error.code === statusCodes.SIGN_IN_CANCELLED) return;
            Alert.alert("Auth Error", "Failed to connect to Google. Are you added as a Test User?");
            console.error("Google Auth Error:", error);
        }
    };


    // ==========================================
    // 2. UI STATE
    // ==========================================
    const [isExporting, setIsExporting] = useState(false);
    const [isRestoring, setIsRestoring] = useState(false);
    const [isResetting, setIsResetting] = useState(false);
    
    const [showCloudExportDialog, setShowCloudExportDialog] = useState(false);
    const [showCloudRestoreDialog, setShowCloudRestoreDialog] = useState(false);
    const [showManualExportDialog, setShowManualExportDialog] = useState(false);
    const [showManualRestoreDialog, setShowManualRestoreDialog] = useState(false);
    const [selectedBackupUri, setSelectedBackupUri] = useState<string | null>(null);

    const [exportPassword, setExportPassword] = useState('');
    const [restorePassword, setRestorePassword] = useState('');
    const [showResetDialog, setShowResetDialog] = useState(false);
    const [resetConfirmText, setResetConfirmText] = useState('');


    // ==========================================
    // 3. MANUAL FILE SYNC LOGIC
    // ==========================================
    const executeManualExport = async () => {
        if (!exportPassword || exportPassword.length < 4) {
            Alert.alert("Error", "Please enter a password of at least 4 characters.");
            return;
        }

        setShowManualExportDialog(false);
        setIsExporting(true);
        try {
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const cleanDbDir = dbDir.endsWith('/') ? dbDir : `${dbDir}/`;
            const absoluteDbPath = ensureAbsoluteUri(`${cleanDbDir}${dbName}`);
            
            const dbFile = new FileSystem.File(absoluteDbPath);
            if (!dbFile.exists) {
                Alert.alert("Error", "Database file not found at " + absoluteDbPath);
                setIsExporting(false);
                return;
            }

            // SAFE BINARY READ
            const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });
            const encryptedData = await encryptBackup(dbBase64, exportPassword);
            
            const backupFileName = `FinanceBackup_${new Date().getTime()}.enc`;
            const backupUri = ensureAbsoluteUri(`${documentDirectory}${backupFileName}`);
            
            const backupFile = new FileSystem.File(backupUri);
            await backupFile.write(encryptedData);

            if (await Sharing.isAvailableAsync()) {
                await Sharing.shareAsync(backupUri, {
                    mimeType: 'application/octet-stream',
                    dialogTitle: 'Export Secure Finance Backup'
                });
            } else {
                Alert.alert("Error", "Sharing is not available on this device.");
            }
        } catch (error: any) {
            console.error("Export Error: ", error);
            Alert.alert("Backup Failed", error.message || "Could not export database.");
        } finally {
            setIsExporting(false);
            setExportPassword('');
        }
    };

    const handleSelectManualBackupFile = async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                copyToCacheDirectory: true,
                type: '*/*' 
            });

            if (!result.canceled && result.assets && result.assets.length > 0) {
                setSelectedBackupUri(result.assets[0].uri);
                setShowManualRestoreDialog(true);
            }
        } catch (error) {
            console.error("Document picking failed", error);
        }
    };

    const executeManualRestore = async () => {
        if (!restorePassword || !selectedBackupUri) {
            Alert.alert("Error", "Password is required to restore.");
            return;
        }

        setShowManualRestoreDialog(false);
        setIsRestoring(true);

        try {
            const absoluteBackupUri = ensureAbsoluteUri(selectedBackupUri);
            const backupFile = new FileSystem.File(absoluteBackupUri);
            const encryptedData = await backupFile.text();
            
            const decryptedBase64 = await decryptBackup(encryptedData, restorePassword);

            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const cleanDbDir = dbDir.endsWith('/') ? dbDir : `${dbDir}/`;
            const absoluteDbPath = ensureAbsoluteUri(`${cleanDbDir}${dbName}`);

            // SAFE BINARY WRITE
            await writeAsStringAsync(absoluteDbPath, decryptedBase64, { encoding: EncodingType.Base64 });
            
            const walFile = new FileSystem.File(`${absoluteDbPath}-wal`);
            if (walFile.exists) await walFile.delete();
            
            const shmFile = new FileSystem.File(`${absoluteDbPath}-shm`);
            if (shmFile.exists) await shmFile.delete();

            Alert.alert(
                "Restore Successful", 
                "Data has been restored! Please force-close the app completely and reopen it."
            );
        } catch (error: any) {
            console.error("Restore Error: ", error);
            Alert.alert("Restore Failed", "Incorrect password or corrupted backup file.");
        } finally {
            setIsRestoring(false);
            setRestorePassword('');
            setSelectedBackupUri(null);
        }
    };


    // ==========================================
    // 4. CLOUD SYNC LOGIC (Google Drive)
    // ==========================================
    const executeCloudExport = async () => {
        if (!exportPassword || exportPassword.length < 4) {
            Alert.alert("Error", "Please enter a password of at least 4 characters.");
            return;
        }

        setShowCloudExportDialog(false);
        setIsExporting(true);
        const tempLocalPath = ensureAbsoluteUri(`${documentDirectory}Temp_Export.enc`);

        try {
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const cleanDbDir = dbDir.endsWith('/') ? dbDir : `${dbDir}/`;
            const absoluteDbPath = ensureAbsoluteUri(`${cleanDbDir}${dbName}`);
            
            const dbFile = new FileSystem.File(absoluteDbPath);
            if (!dbFile.exists) {
                Alert.alert("Error", "Database file not found at " + absoluteDbPath);
                setIsExporting(false);
                return;
            }

            // SAFE BINARY READ
            const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });
            const encryptedData = await encryptBackup(dbBase64, exportPassword);
            
            const tempFile = new FileSystem.File(tempLocalPath);
            await tempFile.write(encryptedData);

            const existingFileId = await findExistingBackup(accessToken!);
            const success = await uploadBackupToDrive(accessToken!, tempLocalPath, existingFileId);

            if (success) {
                Alert.alert("Backup Successful", "Your encrypted data is securely saved in Google Drive.");
            } else {
                Alert.alert("Upload Failed", "Could not upload to Google Drive.");
            }
        } catch (error) {
            console.error(error);
            Alert.alert("Backup Failed", "An error occurred during encryption.");
        } finally {
            const tempFile = new FileSystem.File(tempLocalPath);
            if (tempFile.exists) await tempFile.delete();
            
            setIsExporting(false);
            setExportPassword('');
        }
    };

    const executeCloudRestore = async () => {
        if (!restorePassword) {
            Alert.alert("Error", "Password is required to decrypt your backup.");
            return;
        }

        setShowCloudRestoreDialog(false);
        setIsRestoring(true);
        let absoluteDownloadUri: string | null = null;

        try {
            const fileId = await findExistingBackup(accessToken!);
            if (!fileId) {
                Alert.alert("Not Found", "No backup file found in your Google Drive.");
                return;
            }

            const rawDownloadedUri = await downloadBackupFromDrive(accessToken!, fileId);
            if (!rawDownloadedUri) throw new Error("Download failed");
            
            absoluteDownloadUri = ensureAbsoluteUri(rawDownloadedUri);

            const downloadFile = new FileSystem.File(absoluteDownloadUri);
            const encryptedData = await downloadFile.text();
            
            const decryptedBase64 = await decryptBackup(encryptedData, restorePassword);

            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const cleanDbDir = dbDir.endsWith('/') ? dbDir : `${dbDir}/`;
            const absoluteDbPath = ensureAbsoluteUri(`${cleanDbDir}${dbName}`);

            // SAFE BINARY WRITE
            await writeAsStringAsync(absoluteDbPath, decryptedBase64, { encoding: EncodingType.Base64 });

            const walFile = new FileSystem.File(`${absoluteDbPath}-wal`);
            if (walFile.exists) await walFile.delete();
            
            const shmFile = new FileSystem.File(`${absoluteDbPath}-shm`);
            if (shmFile.exists) await shmFile.delete();

            Alert.alert(
                "Restore Successful", 
                "Data has been restored! Please force-close the app completely and reopen it."
            );
        } catch (error) {
            console.error(error);
            Alert.alert("Restore Failed", "Incorrect password or corrupted backup file.");
        } finally {
            if (absoluteDownloadUri) {
                const tempFile = new FileSystem.File(absoluteDownloadUri);
                if (tempFile.exists) await tempFile.delete();
            }
            setIsRestoring(false);
            setRestorePassword('');
        }
    };

    const handleCloudDelete = async () => {
        if (!accessToken) {
            promptAsync();
            return;
        }
        Alert.alert("Delete Backup", "Are you sure you want to delete your cloud backup from Google Drive?", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: async () => {
                const fileId = await findExistingBackup(accessToken!); 
                if (fileId) {
                    const success = await deleteBackupFromDrive(accessToken!, fileId);
                    if (success) Alert.alert("Deleted", "Cloud backup removed successfully.");
                } else {
                    Alert.alert("Not Found", "No backup exists on your Drive.");
                }
            }}
        ]);
    };


    // ==========================================
    // 5. SECURE RESET LOGIC
    // ==========================================
    const executeHardReset = async () => {
        if (resetConfirmText.trim().toLowerCase() !== 'confirm') {
            Alert.alert("Action Cancelled", "You did not type 'confirm' correctly.");
            return;
        }

        setIsResetting(true);
        try {
            await factoryResetDatabase();
            await initializeDatabase();
            await setupDefaultCategories();
            
            setShowResetDialog(false);
            setResetConfirmText('');
            Alert.alert("Success", "Your database has been wiped clean!");
        } catch (e) {
            Alert.alert("Error", "Failed to reset database.");
        } finally {
            setIsResetting(false);
        }
    };

    return (
        <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
            
            {/* CLOUD SYNC SECTION */}
            <Text variant="titleLarge" style={styles.header}>Cloud Sync (Google Drive)</Text>
            {!accessToken && (
                <Button 
                    mode="contained" 
                    icon="google" 
                    buttonColor="#4285F4" 
                    onPress={promptAsync} 
                    style={{ marginBottom: 16 }}
                >
                    Link Google Drive
                </Button>
            )}

            <Card style={[styles.card, { opacity: accessToken ? 1 : 0.6 }]}>
                <Card.Content>
                    <List.Item
                        title="Export Secure Backup"
                        description="Save or update your encrypted data in the cloud."
                        left={props => <List.Icon {...props} icon="cloud-upload" color="#6200ee" />}
                        onPress={() => accessToken ? setShowCloudExportDialog(true) : promptAsync()}
                        disabled={isExporting}
                    />
                    <Divider style={styles.divider} />
                    <List.Item
                        title="Restore Backup"
                        description="Load your data from Google Drive."
                        left={props => <List.Icon {...props} icon="cloud-download" color="#ff9800" />}
                        onPress={() => accessToken ? setShowCloudRestoreDialog(true) : promptAsync()}
                        disabled={isRestoring}
                    />
                     <Divider style={styles.divider} />
                    <List.Item
                        title="Delete Cloud Backup"
                        description="Remove your remote backup file."
                        left={props => <List.Icon {...props} icon="cloud-off-outline" color="#ff3b30" />}
                        onPress={handleCloudDelete}
                    />
                </Card.Content>
            </Card>

            {/* MANUAL FILE SYNC SECTION */}
            <Text variant="titleLarge" style={[styles.header, { marginTop: 8 }]}>Manual Backup</Text>
            <Card style={styles.card}>
                <Card.Content>
                    <List.Item
                        title="Export to Phone"
                        description="Save an encrypted .enc file locally."
                        left={props => <List.Icon {...props} icon="database-export" color="#6200ee" />}
                        onPress={() => setShowManualExportDialog(true)}
                        disabled={isExporting}
                    />
                    <Divider style={styles.divider} />
                    <List.Item
                        title="Restore from Phone"
                        description="Load data from a local .enc backup file."
                        left={props => <List.Icon {...props} icon="database-import" color="#ff9800" />}
                        onPress={handleSelectManualBackupFile}
                        disabled={isRestoring}
                    />
                </Card.Content>
            </Card>

            <Text variant="titleLarge" style={[styles.header, { marginTop: 24 }]}>Customization</Text>
            <Card style={styles.card}>
                <Card.Content>
                    <List.Item
                        title="Manage Accounts"
                        description="Edit account names or manually adjust balances."
                        left={props => <List.Icon {...props} icon="wallet-outline" color="#4caf50" />}
                        right={props => <List.Icon {...props} icon="chevron-right" />}
                        onPress={() => navigation.navigate('ManageAccounts')}
                    />
                    <Divider style={{ marginVertical: 8 }} />
                    <List.Item
                        title="Manage Categories"
                        description="View, add, or edit your transaction categories."
                        left={props => <List.Icon {...props} icon="shape-outline" color="#2196f3" />}
                        right={props => <List.Icon {...props} icon="chevron-right" />}
                        onPress={() => navigation.navigate('ManageCategories')}
                    />
                </Card.Content>
            </Card>

            <Text variant="titleLarge" style={[styles.header, { marginTop: 24 }]}>Automations</Text>
            <Card style={styles.card}>
                <Card.Content>
                    <List.Item
                        title="Scheduled Payments"
                        description="Set up automated recurring transactions."
                        left={props => <List.Icon {...props} icon="calendar-clock" color="#ff9800" />}
                        right={props => <List.Icon {...props} icon="chevron-right" />}
                        onPress={() => navigation.navigate('ManageSchedules')}
                    />
                </Card.Content>
            </Card>

            <Text variant="titleLarge" style={[styles.header, { marginTop: 24, color: '#ff3b30' }]}>Danger Zone</Text>
            <Button 
                mode="contained" 
                buttonColor="#ff3b30"
                icon="delete-alert" 
                onPress={() => setShowResetDialog(true)}
                style={{ marginBottom: 40 }}
            >
                Hard Reset Database
            </Button>

            <Portal>
                {/* CLOUD EXPORT DIALOG */}
                <Dialog visible={showCloudExportDialog} onDismiss={() => setShowCloudExportDialog(false)}>
                    <Dialog.Title>Secure Cloud Upload</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
                            Enter an encryption password. You will need this exact password to restore from Google Drive later!
                        </Text>
                        <PaperInput label="Encryption Password" value={exportPassword} onChangeText={setExportPassword} secureTextEntry mode="outlined" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowCloudExportDialog(false)}>Cancel</Button>
                        <Button mode="contained" onPress={executeCloudExport} loading={isExporting}>Encrypt & Sync</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* CLOUD RESTORE DIALOG */}
                <Dialog visible={showCloudRestoreDialog} onDismiss={() => setShowCloudRestoreDialog(false)}>
                    <Dialog.Title>Restore from Cloud</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
                            Enter the password you used to encrypt your Google Drive backup.
                        </Text>
                        <PaperInput label="Decryption Password" value={restorePassword} onChangeText={setRestorePassword} secureTextEntry mode="outlined" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowCloudRestoreDialog(false)}>Cancel</Button>
                        <Button mode="contained" onPress={executeCloudRestore} loading={isRestoring}>Decrypt</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* MANUAL EXPORT DIALOG */}
                <Dialog visible={showManualExportDialog} onDismiss={() => setShowManualExportDialog(false)}>
                    <Dialog.Title>Manual Export</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
                            Enter a password to encrypt this local file.
                        </Text>
                        <PaperInput label="Encryption Password" value={exportPassword} onChangeText={setExportPassword} secureTextEntry mode="outlined" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowManualExportDialog(false)}>Cancel</Button>
                        <Button mode="contained" onPress={executeManualExport} loading={isExporting}>Encrypt & Save</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* MANUAL RESTORE DIALOG */}
                <Dialog visible={showManualRestoreDialog} onDismiss={() => { setShowManualRestoreDialog(false); setSelectedBackupUri(null); }}>
                    <Dialog.Title>Manual Restore</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
                            Enter the password you used to encrypt this backup file.
                        </Text>
                        <PaperInput label="Decryption Password" value={restorePassword} onChangeText={setRestorePassword} secureTextEntry mode="outlined" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowManualRestoreDialog(false); setSelectedBackupUri(null); }}>Cancel</Button>
                        <Button mode="contained" onPress={executeManualRestore} loading={isRestoring}>Decrypt & Restore</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* SECURE WIPE DIALOG */}
                <Dialog visible={showResetDialog} onDismiss={() => { setShowResetDialog(false); setResetConfirmText(''); }}>
                    <Dialog.Title style={{ color: '#ff3b30' }}>FACTORY RESET</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, fontWeight: 'bold' }}>
                            Are you absolutely sure? This will wipe all data permanently from this device.
                        </Text>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
                            To proceed, please type the word <Text style={{fontWeight: 'bold', color: '#ff3b30'}}>confirm</Text> below.
                        </Text>
                        <PaperInput label="Type 'confirm'" value={resetConfirmText} onChangeText={setResetConfirmText} mode="outlined" autoCapitalize="none" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowResetDialog(false); setResetConfirmText(''); }}>Cancel</Button>
                        <Button mode="contained" buttonColor="#ff3b30" onPress={executeHardReset} loading={isResetting} disabled={resetConfirmText.trim().toLowerCase() !== 'confirm'}>
                            Wipe Everything
                        </Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f5f5f5', padding: 16 },
    header: { marginBottom: 16, fontWeight: 'bold' },
    card: { marginBottom: 16, backgroundColor: '#fff' },
    divider: { marginVertical: 0 }
});