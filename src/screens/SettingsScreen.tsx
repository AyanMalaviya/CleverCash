// src/screens/SettingsScreen.tsx
import React, { useState, useEffect } from 'react';
import { StyleSheet, Alert, ScrollView, View } from 'react-native';
import { List, Card, Text, Button, Divider, Dialog, Portal, TextInput as PaperInput, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';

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

const ensureAbsoluteUri = (path: string) => {
    if (!path) return '';
    return path.startsWith('file://') || path.startsWith('content://') ? path : `file://${path}`;
};

export default function SettingsScreen({ navigation }: any) {
    const [accessToken, setAccessToken] = useState<string | null>(null);

    useEffect(() => {
        GoogleSignin.configure({
            scopes: ['https://www.googleapis.com/auth/drive.file'], 
            webClientId: '153752179759-dor3t2q4mt9tpsh4pp75g1ndp5racmn1.apps.googleusercontent.com', 
        });
    }, []);

    // ==========================================
    // --- NEW: CUSTOM MODAL STATES ---
    // ==========================================
    const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<{ visible: boolean; title: string; message: string; type: 'SUCCESS' | 'ERROR' | 'INFO' }>({ 
        visible: false, title: '', message: '', type: 'INFO' 
    });

    const showFeedback = (title: string, message: string, type: 'SUCCESS' | 'ERROR' | 'INFO') => {
        setLoadingMessage(null); // Ensure loading hides
        setFeedback({ visible: true, title, message, type });
    };

    // ==========================================
    // UI STATES
    // ==========================================
    const [showCloudExportDialog, setShowCloudExportDialog] = useState(false);
    const [showCloudRestoreDialog, setShowCloudRestoreDialog] = useState(false);
    const [showManualExportDialog, setShowManualExportDialog] = useState(false);
    const [showManualRestoreDialog, setShowManualRestoreDialog] = useState(false);
    const [showResetDialog, setShowResetDialog] = useState(false);

    const [selectedBackupUri, setSelectedBackupUri] = useState<string | null>(null);
    const [exportPassword, setExportPassword] = useState('');
    const [restorePassword, setRestorePassword] = useState('');
    const [resetConfirmText, setResetConfirmText] = useState('');


    // ==========================================
    // ACTIONS
    // ==========================================
    const promptAsync = async () => {
        try {
            await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
            await GoogleSignin.signIn();
            const tokens = await GoogleSignin.getTokens(); 
            if (tokens.accessToken) {
                setAccessToken(tokens.accessToken);
                showFeedback("Connected", "Successfully linked to Google Drive!", "SUCCESS");
            }
        } catch (error: any) {
            if (error.code === statusCodes.SIGN_IN_CANCELLED) return;
            showFeedback("Auth Error", "Failed to connect to Google.", "ERROR");
        }
    };

    const executeManualExport = async () => {
        if (!exportPassword || exportPassword.length < 4) {
            showFeedback("Error", "Please enter a password of at least 4 characters.", "ERROR");
            return;
        }

        setShowManualExportDialog(false);
        setLoadingMessage("Encrypting & Preparing Local Backup...");
        
        try {
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);
            
            if (!(new FileSystem.File(absoluteDbPath).exists)) throw new Error("Database file not found.");

            const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });
            const encryptedData = await encryptBackup(dbBase64, exportPassword);
            
            const backupUri = ensureAbsoluteUri(`${documentDirectory}FinanceBackup_${new Date().getTime()}.enc`);
            await new FileSystem.File(backupUri).write(encryptedData);

            setLoadingMessage(null);
            if (await Sharing.isAvailableAsync()) {
                await Sharing.shareAsync(backupUri, { mimeType: 'application/octet-stream', dialogTitle: 'Export Backup' });
            } else {
                showFeedback("Error", "Sharing is not available on this device.", "ERROR");
            }
        } catch (error: any) {
            showFeedback("Backup Failed", error.message || "Could not export database.", "ERROR");
        } finally {
            setLoadingMessage(null);
            setExportPassword('');
        }
    };

    const handleSelectManualBackupFile = async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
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
            showFeedback("Error", "Password is required to restore.", "ERROR");
            return;
        }

        setShowManualRestoreDialog(false);
        setLoadingMessage("Decrypting & Restoring Local Data...");

        try {
            const backupFile = new FileSystem.File(ensureAbsoluteUri(selectedBackupUri));
            const encryptedData = await backupFile.text();
            const decryptedBase64 = await decryptBackup(encryptedData, restorePassword);

            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);

            await writeAsStringAsync(absoluteDbPath, decryptedBase64, { encoding: EncodingType.Base64 });
            
            const walFile = new FileSystem.File(`${absoluteDbPath}-wal`);
            if (walFile.exists) await walFile.delete();
            const shmFile = new FileSystem.File(`${absoluteDbPath}-shm`);
            if (shmFile.exists) await shmFile.delete();

            showFeedback("Restore Successful", "Data has been restored! Please force-close the app completely and reopen it.", "SUCCESS");
        } catch (error: any) {
            showFeedback("Restore Failed", "Incorrect password or corrupted backup file.", "ERROR");
        } finally {
            setLoadingMessage(null);
            setRestorePassword('');
            setSelectedBackupUri(null);
        }
    };

    const executeCloudExport = async () => {
        if (!exportPassword || exportPassword.length < 4) {
            showFeedback("Error", "Please enter a password of at least 4 characters.", "ERROR");
            return;
        }

        setShowCloudExportDialog(false);
        setLoadingMessage("Encrypting & Uploading to Google Drive...");
        const tempLocalPath = ensureAbsoluteUri(`${documentDirectory}Temp_Export.enc`);

        try {
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);
            
            if (!(new FileSystem.File(absoluteDbPath).exists)) throw new Error("Database file not found.");

            const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });
            const encryptedData = await encryptBackup(dbBase64, exportPassword);
            
            await new FileSystem.File(tempLocalPath).write(encryptedData);

            const existingFileId = await findExistingBackup(accessToken!);
            const success = await uploadBackupToDrive(accessToken!, tempLocalPath, existingFileId);

            if (success) {
                showFeedback("Backup Successful", "Your encrypted data is securely saved in Google Drive.", "SUCCESS");
            } else {
                showFeedback("Upload Failed", "Could not upload to Google Drive.", "ERROR");
            }
        } catch (error) {
            showFeedback("Backup Failed", "An error occurred during encryption.", "ERROR");
        } finally {
            const tempFile = new FileSystem.File(tempLocalPath);
            if (tempFile.exists) await tempFile.delete();
            setLoadingMessage(null);
            setExportPassword('');
        }
    };

    const executeCloudRestore = async () => {
        if (!restorePassword) {
            showFeedback("Error", "Password is required to decrypt your backup.", "ERROR");
            return;
        }

        setShowCloudRestoreDialog(false);
        setLoadingMessage("Downloading & Decrypting from Google Drive...");
        let absoluteDownloadUri: string | null = null;

        try {
            const fileId = await findExistingBackup(accessToken!);
            if (!fileId) {
                showFeedback("Not Found", "No backup file found in your Google Drive.", "ERROR");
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
            const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);

            await writeAsStringAsync(absoluteDbPath, decryptedBase64, { encoding: EncodingType.Base64 });

            const walFile = new FileSystem.File(`${absoluteDbPath}-wal`);
            if (walFile.exists) await walFile.delete();
            const shmFile = new FileSystem.File(`${absoluteDbPath}-shm`);
            if (shmFile.exists) await shmFile.delete();

            showFeedback("Restore Successful", "Data has been restored! Please force-close the app completely and reopen it.", "SUCCESS");
        } catch (error) {
            showFeedback("Restore Failed", "Incorrect password or corrupted backup file.", "ERROR");
        } finally {
            if (absoluteDownloadUri) {
                const tempFile = new FileSystem.File(absoluteDownloadUri);
                if (tempFile.exists) await tempFile.delete();
            }
            setLoadingMessage(null);
            setRestorePassword('');
        }
    };

    const handleCloudDelete = async () => {
        if (!accessToken) return promptAsync();
        
        // Use native alert ONLY for destructive two-button confirmations
        Alert.alert("Delete Backup", "Are you sure you want to delete your cloud backup from Google Drive?", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: async () => {
                setLoadingMessage("Deleting Backup...");
                const fileId = await findExistingBackup(accessToken!); 
                if (fileId) {
                    const success = await deleteBackupFromDrive(accessToken!, fileId);
                    if (success) showFeedback("Deleted", "Cloud backup removed successfully.", "SUCCESS");
                    else showFeedback("Error", "Failed to delete backup.", "ERROR");
                } else {
                    showFeedback("Not Found", "No backup exists on your Drive.", "INFO");
                }
            }}
        ]);
    };

    const executeHardReset = async () => {
        if (resetConfirmText.trim().toLowerCase() !== 'confirm') {
            showFeedback("Action Cancelled", "You did not type 'confirm' correctly.", "INFO");
            return;
        }

        setShowResetDialog(false);
        setLoadingMessage("Wiping Database...");
        try {
            await factoryResetDatabase();
            await initializeDatabase();
            await setupDefaultCategories();
            showFeedback("Success", "Your database has been wiped clean!", "SUCCESS");
        } catch (e) {
            showFeedback("Error", "Failed to reset database.", "ERROR");
        } finally {
            setLoadingMessage(null);
            setResetConfirmText('');
        }
    };

    return (
        <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
            
            {/* CLOUD SYNC SECTION */}
            <Text variant="titleLarge" style={styles.header}>Cloud Sync (Google Drive)</Text>
            {!accessToken && (
                <Button mode="contained" icon="google" buttonColor="#4285F4" onPress={promptAsync} style={{ marginBottom: 16 }}>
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
                    />
                    <Divider style={styles.divider} />
                    <List.Item
                        title="Restore Backup"
                        description="Load your data from Google Drive."
                        left={props => <List.Icon {...props} icon="cloud-download" color="#ff9800" />}
                        onPress={() => accessToken ? setShowCloudRestoreDialog(true) : promptAsync()}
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
                    />
                    <Divider style={styles.divider} />
                    <List.Item
                        title="Restore from Phone"
                        description="Load data from a local .enc backup file."
                        left={props => <List.Icon {...props} icon="database-import" color="#ff9800" />}
                        onPress={handleSelectManualBackupFile}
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
                mode="contained" buttonColor="#ff3b30" icon="delete-alert" 
                onPress={() => setShowResetDialog(true)} style={{ marginBottom: 40 }}
            >
                Hard Reset Database
            </Button>

            <Portal>
                {/* --- NEW: GLOBAL LOADING MODAL --- */}
                <Dialog visible={!!loadingMessage} dismissable={false} style={styles.loadingDialog}>
                    <Dialog.Content style={styles.loadingContent}>
                        <ActivityIndicator size="large" color="#6200ee" style={{ marginRight: 20 }} />
                        <Text variant="bodyLarge" style={{ flexShrink: 1, color: '#333' }}>{loadingMessage}</Text>
                    </Dialog.Content>
                </Dialog>

                {/* --- NEW: GLOBAL FEEDBACK MODAL --- */}
                <Dialog visible={feedback.visible} onDismiss={() => setFeedback({ ...feedback, visible: false })} style={{ backgroundColor: '#fff' }}>
                    <Dialog.Content style={styles.feedbackContent}>
                        <MaterialCommunityIcons 
                            name={feedback.type === 'SUCCESS' ? 'check-circle' : feedback.type === 'ERROR' ? 'alert-circle' : 'information'} 
                            size={48} 
                            color={feedback.type === 'SUCCESS' ? '#4caf50' : feedback.type === 'ERROR' ? '#f44336' : '#2196f3'} 
                            style={{ marginBottom: 12 }}
                        />
                        <Text variant="titleLarge" style={styles.feedbackTitle}>{feedback.title}</Text>
                        <Text variant="bodyMedium" style={styles.feedbackMessage}>{feedback.message}</Text>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setFeedback({ ...feedback, visible: false })} textColor="#6200ee">Okay</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* EXISTING INPUT DIALOGS */}
                <Dialog visible={showCloudExportDialog} onDismiss={() => setShowCloudExportDialog(false)}>
                    <Dialog.Title>Secure Cloud Upload</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>Enter an encryption password. You will need this exact password to restore from Google Drive later!</Text>
                        <PaperInput label="Encryption Password" value={exportPassword} onChangeText={setExportPassword} secureTextEntry mode="outlined" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowCloudExportDialog(false)}>Cancel</Button>
                        <Button mode="contained" onPress={executeCloudExport}>Encrypt & Sync</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showCloudRestoreDialog} onDismiss={() => setShowCloudRestoreDialog(false)}>
                    <Dialog.Title>Restore from Cloud</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>Enter the password you used to encrypt your Google Drive backup.</Text>
                        <PaperInput label="Decryption Password" value={restorePassword} onChangeText={setRestorePassword} secureTextEntry mode="outlined" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowCloudRestoreDialog(false)}>Cancel</Button>
                        <Button mode="contained" onPress={executeCloudRestore}>Decrypt</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showManualExportDialog} onDismiss={() => setShowManualExportDialog(false)}>
                    <Dialog.Title>Manual Export</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>Enter a password to encrypt this local file.</Text>
                        <PaperInput label="Encryption Password" value={exportPassword} onChangeText={setExportPassword} secureTextEntry mode="outlined" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowManualExportDialog(false)}>Cancel</Button>
                        <Button mode="contained" onPress={executeManualExport}>Encrypt & Save</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showManualRestoreDialog} onDismiss={() => { setShowManualRestoreDialog(false); setSelectedBackupUri(null); }}>
                    <Dialog.Title>Manual Restore</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>Enter the password you used to encrypt this backup file.</Text>
                        <PaperInput label="Decryption Password" value={restorePassword} onChangeText={setRestorePassword} secureTextEntry mode="outlined" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowManualRestoreDialog(false); setSelectedBackupUri(null); }}>Cancel</Button>
                        <Button mode="contained" onPress={executeManualRestore}>Decrypt & Restore</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showResetDialog} onDismiss={() => { setShowResetDialog(false); setResetConfirmText(''); }}>
                    <Dialog.Title style={{ color: '#ff3b30' }}>FACTORY RESET</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, fontWeight: 'bold' }}>Are you absolutely sure? This will wipe all data permanently from this device.</Text>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>To proceed, please type the word <Text style={{fontWeight: 'bold', color: '#ff3b30'}}>confirm</Text> below.</Text>
                        <PaperInput label="Type 'confirm'" value={resetConfirmText} onChangeText={setResetConfirmText} mode="outlined" autoCapitalize="none" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowResetDialog(false); setResetConfirmText(''); }}>Cancel</Button>
                        <Button mode="contained" buttonColor="#ff3b30" onPress={executeHardReset} disabled={resetConfirmText.trim().toLowerCase() !== 'confirm'}>Wipe Everything</Button>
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
    divider: { marginVertical: 0 },
    
    // --- NEW STYLES ---
    loadingDialog: { backgroundColor: '#fff', borderRadius: 8 },
    loadingContent: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
    feedbackContent: { alignItems: 'center', paddingVertical: 10 },
    feedbackTitle: { fontWeight: 'bold', marginBottom: 8, textAlign: 'center', color: '#333' },
    feedbackMessage: { textAlign: 'center', color: '#666' }
});