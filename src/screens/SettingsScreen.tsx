// src/screens/SettingsScreen.tsx
import React, { useState, useEffect } from 'react';
import { StyleSheet, Alert, ScrollView, View } from 'react-native';
import { List, Card, Text, Button, Divider, Dialog, Portal, TextInput as PaperInput, ActivityIndicator, TouchableRipple, Surface, Switch } from 'react-native-paper';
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

import { isAppLockEnabled, enableAppLock, disableAppLock, triggerBiometricAuth, verifyPin } from '../services/SecurityLockService';

const ensureAbsoluteUri = (path: string) => {
    if (!path) return '';
    return path.startsWith('file://') || path.startsWith('content://') ? path : `file://${path}`;
};

const ActionSquare = ({ icon, label, color, onPress, disabled = false }: any) => (
    <TouchableRipple 
        onPress={onPress} 
        disabled={disabled} 
        style={[styles.squareWrapper, disabled && { opacity: 0.4 }]}
        borderless
    >
        <Surface style={styles.squareSurface} elevation={1}>
            <MaterialCommunityIcons name={icon} size={28} color={color} style={{ marginBottom: 6 }} />
            <Text variant="labelMedium" style={styles.squareText}>{label}</Text>
        </Surface>
    </TouchableRipple>
);


export default function SettingsScreen({ navigation }: any) {
    const [accessToken, setAccessToken] = useState<string | null>(null);

    useEffect(() => {
        const checkLockStatus = async () => {
            const enabled = await isAppLockEnabled();
            setAppLockEnabled(enabled);
        };
        checkLockStatus();
    }, []);

    useEffect(() => {
        GoogleSignin.configure({
            scopes: ['https://www.googleapis.com/auth/drive.file'], 
            webClientId: '153752179759-10t3pb2dpujmk4098lbj5k76dicl7k1v.apps.googleusercontent.com', 
        });
    }, []);

    const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
    const [feedback, setFeedback] = useState<{ visible: boolean; title: string; message: string; type: 'SUCCESS' | 'ERROR' | 'INFO' }>({ visible: false, title: '', message: '', type: 'INFO' });

    const showFeedback = (title: string, message: string, type: 'SUCCESS' | 'ERROR' | 'INFO') => {
        setLoadingMessage(null); 
        setFeedback({ visible: true, title, message, type });
    };

    const [showCloudExportDialog, setShowCloudExportDialog] = useState(false);
    const [showCloudRestoreDialog, setShowCloudRestoreDialog] = useState(false);
    const [showManualExportDialog, setShowManualExportDialog] = useState(false);
    const [showManualRestoreDialog, setShowManualRestoreDialog] = useState(false);
    const [showResetDialog, setShowResetDialog] = useState(false);

    const [selectedBackupUri, setSelectedBackupUri] = useState<string | null>(null);
    const [exportPassword, setExportPassword] = useState('');
    const [restorePassword, setRestorePassword] = useState('');
    const [resetConfirmText, setResetConfirmText] = useState('');

    const [appLockEnabled, setAppLockEnabled] = useState(false);
    const [showPinSetupDialog, setShowPinSetupDialog] = useState(false);
    const [setupPin, setSetupPin] = useState('');

    const [showChangePinDialog, setShowChangePinDialog] = useState(false);
    const [oldPinEntry, setOldPinEntry] = useState('');
    const [newPinEntry, setNewPinEntry] = useState('');

    const handleAppLockToggle = async () => {
        if (appLockEnabled) {
            // Require Face ID/Fingerprint before letting them turn it OFF
            const success = await triggerBiometricAuth();
            if (success) {
                await disableAppLock();
                setAppLockEnabled(false);
                showFeedback("Security", "App Lock has been disabled.", "INFO");
            }
        } else {
            // Show the modal to set a new 6-digit PIN to turn it ON
            setShowPinSetupDialog(true);
        }
    };

    const confirmPinSetup = async () => {
        if (setupPin.length !== 6) {
            showFeedback("Error", "PIN must be exactly 6 digits.", "ERROR");
            return;
        }
        await enableAppLock(setupPin);
        setAppLockEnabled(true);
        setShowPinSetupDialog(false);
        setSetupPin('');
        showFeedback("Security", "App Lock activated successfully!", "SUCCESS");
    };

    const executePinChange = async () => {
        if (newPinEntry.length !== 6) {
            showFeedback("Error", "New PIN must be exactly 6 digits.", "ERROR");
            return;
        }

        // Verify they know the old PIN first!
        const isOldPinValid = await verifyPin(oldPinEntry);
        if (!isOldPinValid) {
            showFeedback("Error", "Incorrect current PIN.", "ERROR");
            setOldPinEntry('');
            return;
        }

        // If old PIN is correct, overwrite it with the new PIN
        await enableAppLock(newPinEntry);
        
        setShowChangePinDialog(false);
        setOldPinEntry('');
        setNewPinEntry('');
        showFeedback("Success", "Your App Lock PIN has been updated!", "SUCCESS");
    };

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

    const executeManualExport = async () => { /* ... existing logic ... */
        if (!exportPassword || exportPassword.length < 4) { showFeedback("Error", "Please enter a password of at least 4 characters.", "ERROR"); return; }
        setShowManualExportDialog(false); setLoadingMessage("Encrypting & Preparing Local Backup...");
        try {
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);
            const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });
            const encryptedData = await encryptBackup(dbBase64, exportPassword);
            const backupUri = ensureAbsoluteUri(`${documentDirectory}FinanceBackup_${new Date().getTime()}.enc`);
            await new FileSystem.File(backupUri).write(encryptedData);
            setLoadingMessage(null);
            if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(backupUri, { mimeType: 'application/octet-stream', dialogTitle: 'Export Backup' });
            else showFeedback("Error", "Sharing is not available on this device.", "ERROR");
        } catch (error: any) { showFeedback("Backup Failed", error.message || "Could not export database.", "ERROR");
        } finally { setLoadingMessage(null); setExportPassword(''); }
    };

    const handleSelectManualBackupFile = async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
            if (!result.canceled && result.assets && result.assets.length > 0) {
                setSelectedBackupUri(result.assets[0].uri); setShowManualRestoreDialog(true);
            }
        } catch (error) { console.error("Document picking failed", error); }
    };

    const executeManualRestore = async () => { /* ... existing logic ... */
        if (!restorePassword || !selectedBackupUri) { showFeedback("Error", "Password is required to restore.", "ERROR"); return; }
        setShowManualRestoreDialog(false); setLoadingMessage("Decrypting & Restoring Local Data...");
        try {
            const backupFile = new FileSystem.File(ensureAbsoluteUri(selectedBackupUri));
            const encryptedData = await backupFile.text();
            const decryptedBase64 = await decryptBackup(encryptedData, restorePassword);
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);
            await writeAsStringAsync(absoluteDbPath, decryptedBase64, { encoding: EncodingType.Base64 });
            const walFile = new FileSystem.File(`${absoluteDbPath}-wal`); if (walFile.exists) await walFile.delete();
            const shmFile = new FileSystem.File(`${absoluteDbPath}-shm`); if (shmFile.exists) await shmFile.delete();
            showFeedback("Restore Successful", "Data has been restored! Please force-close the app completely and reopen it.", "SUCCESS");
        } catch (error: any) { showFeedback("Restore Failed", "Incorrect password or corrupted backup file.", "ERROR");
        } finally { setLoadingMessage(null); setRestorePassword(''); setSelectedBackupUri(null); }
    };

    const executeCloudExport = async () => { /* ... existing logic ... */
        if (!exportPassword || exportPassword.length < 4) { showFeedback("Error", "Please enter a password of at least 4 characters.", "ERROR"); return; }
        setShowCloudExportDialog(false); setLoadingMessage("Encrypting & Uploading to Google Drive...");
        const tempLocalPath = ensureAbsoluteUri(`${documentDirectory}Temp_Export.enc`);
        try {
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);
            const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });
            const encryptedData = await encryptBackup(dbBase64, exportPassword);
            await new FileSystem.File(tempLocalPath).write(encryptedData);
            const existingFileId = await findExistingBackup(accessToken!);
            const success = await uploadBackupToDrive(accessToken!, tempLocalPath, existingFileId);
            if (success) showFeedback("Backup Successful", "Your encrypted data is securely saved in Google Drive.", "SUCCESS");
            else showFeedback("Upload Failed", "Could not upload to Google Drive.", "ERROR");
        } catch (error) { showFeedback("Backup Failed", "An error occurred during encryption.", "ERROR");
        } finally { const tempFile = new FileSystem.File(tempLocalPath); if (tempFile.exists) await tempFile.delete(); setLoadingMessage(null); setExportPassword(''); }
    };

    const executeCloudRestore = async () => { /* ... existing logic ... */
        if (!restorePassword) { showFeedback("Error", "Password is required to decrypt your backup.", "ERROR"); return; }
        setShowCloudRestoreDialog(false); setLoadingMessage("Downloading & Decrypting from Google Drive...");
        let absoluteDownloadUri: string | null = null;
        try {
            const fileId = await findExistingBackup(accessToken!);
            if (!fileId) { showFeedback("Not Found", "No backup file found in your Google Drive.", "ERROR"); return; }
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
            const walFile = new FileSystem.File(`${absoluteDbPath}-wal`); if (walFile.exists) await walFile.delete();
            const shmFile = new FileSystem.File(`${absoluteDbPath}-shm`); if (shmFile.exists) await shmFile.delete();
            showFeedback("Restore Successful", "Data has been restored! Please force-close the app completely and reopen it.", "SUCCESS");
        } catch (error) { showFeedback("Restore Failed", "Incorrect password or corrupted backup file.", "ERROR");
        } finally { if (absoluteDownloadUri) { const tempFile = new FileSystem.File(absoluteDownloadUri); if (tempFile.exists) await tempFile.delete(); } setLoadingMessage(null); setRestorePassword(''); }
    };

    const handleCloudDelete = async () => {
        if (!accessToken) return promptAsync();
        Alert.alert("Delete Backup", "Are you sure you want to delete your cloud backup from Google Drive?", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: async () => {
                setLoadingMessage("Deleting Backup...");
                const fileId = await findExistingBackup(accessToken!); 
                if (fileId) {
                    const success = await deleteBackupFromDrive(accessToken!, fileId);
                    if (success) showFeedback("Deleted", "Cloud backup removed successfully.", "SUCCESS");
                    else showFeedback("Error", "Failed to delete backup.", "ERROR");
                } else showFeedback("Not Found", "No backup exists on your Drive.", "INFO");
            }}
        ]);
    };

    const executeHardReset = async () => {
        if (resetConfirmText.trim().toLowerCase() !== 'confirm') { showFeedback("Action Cancelled", "You did not type 'confirm' correctly.", "INFO"); return; }
        setShowResetDialog(false); setLoadingMessage("Wiping Database...");
        try {
            await factoryResetDatabase();
            await initializeDatabase();
            await setupDefaultCategories();
            showFeedback("Success", "Your database has been wiped clean!", "SUCCESS");
        } catch (e) { showFeedback("Error", "Failed to reset database.", "ERROR");
        } finally { setLoadingMessage(null); setResetConfirmText(''); }
    };

    return (
        <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
            
            {/* --- REDESIGNED: SECURITY & BACKUP SECTION --- */}
            <View style={styles.sectionHeaderBox}>
                <MaterialCommunityIcons name="shield-lock-outline" size={22} color="#6200ee" style={styles.sectionIcon} />
                <Text variant="titleMedium" style={styles.sectionTitle}>Data & Security</Text>
            </View>
            
            <Card style={styles.card}>
                <Card.Content style={{ paddingBottom: 8 }}>
                    <List.Item
                        title="Require Face ID / PIN"
                        description="Lock CleverCash when closed"
                        left={props => <List.Icon {...props} icon="face-recognition" color="#6200ee" />}
                        right={() => <Switch value={appLockEnabled} onValueChange={handleAppLockToggle} color="#6200ee" />}
                    />
                
                    {/* --- NEW: Change PIN Button --- */}
                    {appLockEnabled && (
                        <List.Item
                            title="Change App PIN"
                            description="Update your 6-digit fallback code"
                            left={props => <List.Icon {...props} icon="dialpad" color="#888" />}
                            onPress={() => setShowChangePinDialog(true)}
                        />
                    )}
                    
                    <Divider style={{ marginVertical: 4 }} />
                    
                    <View style={styles.authRow}>
                        <MaterialCommunityIcons name="google-drive" size={24} color={accessToken ? '#4caf50' : '#888'} />
                        <Text style={styles.authText}>{accessToken ? "Google Drive Connected" : "Google Drive Not Linked"}</Text>
                        {!accessToken && (
                            <Button mode="text" compact onPress={promptAsync} textColor="#4285F4">Connect</Button>
                        )}
                    </View>
                    
                    <Divider style={{ marginVertical: 12 }} />

                    {/* 2x2 ACTION GRID (Side-by-Side) */}
                    <View style={styles.gridRow}>
                        <ActionSquare icon="cloud-upload" label="Cloud Export" color="#4285F4" onPress={() => setShowCloudExportDialog(true)} disabled={!accessToken} />
                        <ActionSquare icon="database-export" label="Local Export" color="#6200ee" onPress={() => setShowManualExportDialog(true)} />
                    </View>
                    <View style={styles.gridRow}>
                        <ActionSquare icon="cloud-download" label="Cloud Restore" color="#ff9800" onPress={() => setShowCloudRestoreDialog(true)} disabled={!accessToken} />
                        <ActionSquare icon="database-import" label="Local Restore" color="#4caf50" onPress={handleSelectManualBackupFile} />
                    </View>

                    {accessToken && (
                        <Button mode="text" textColor="#ff3b30" icon="cloud-off-outline" onPress={handleCloudDelete} style={{ marginTop: 8 }}>
                            Delete Cloud Backup
                        </Button>
                    )}
                </Card.Content>
            </Card>


            {/* --- REDESIGNED: APP CUSTOMIZATION SECTION --- */}
            <View style={[styles.sectionHeaderBox, { marginTop: 12 }]}>
                <MaterialCommunityIcons name="tune-variant" size={22} color="#6200ee" style={styles.sectionIcon} />
                <Text variant="titleMedium" style={styles.sectionTitle}>Customization</Text>
            </View>

            <Card style={styles.card}>
                <List.Item
                    title="Manage Accounts"
                    description="Edit account names or adjust balances."
                    left={props => <List.Icon {...props} icon="wallet-outline" color="#4caf50" />}
                    right={props => <List.Icon {...props} icon="chevron-right" />}
                    onPress={() => navigation.navigate('ManageAccounts')}
                />
                <Divider />
                <List.Item
                    title="Manage Categories"
                    description="View, add, or edit transaction categories."
                    left={props => <List.Icon {...props} icon="shape-outline" color="#2196f3" />}
                    right={props => <List.Icon {...props} icon="chevron-right" />}
                    onPress={() => navigation.navigate('ManageCategories')}
                />
            </Card>


            {/* --- REDESIGNED: AUTOMATIONS SECTION --- */}
            <View style={[styles.sectionHeaderBox, { marginTop: 12 }]}>
                <MaterialCommunityIcons name="robot-outline" size={22} color="#6200ee" style={styles.sectionIcon} />
                <Text variant="titleMedium" style={styles.sectionTitle}>Automations</Text>
            </View>

            <Card style={styles.card}>
                <List.Item
                    title="Scheduled Payments"
                    description="Set up automated recurring transactions."
                    left={props => <List.Icon {...props} icon="calendar-clock" color="#ff9800" />}
                    right={props => <List.Icon {...props} icon="chevron-right" />}
                    onPress={() => navigation.navigate('ManageSchedules')}
                />
            </Card>


            {/* --- REDESIGNED: DANGER ZONE --- */}
            <View style={[styles.sectionHeaderBox, { marginTop: 12 }]}>
                <MaterialCommunityIcons name="alert-outline" size={22} color="#ff3b30" style={styles.sectionIcon} />
                <Text variant="titleMedium" style={[styles.sectionTitle, { color: '#ff3b30' }]}>Danger Zone</Text>
            </View>
            
            <Button 
                mode="contained" buttonColor="#ff3b30" icon="delete-alert" 
                onPress={() => setShowResetDialog(true)} style={{ marginBottom: 40, marginHorizontal: 16 }}
            >
                Hard Reset Database
            </Button>

            {/* --- MODALS / PORTALS --- */}
            <Portal>
                <Dialog visible={!!loadingMessage} dismissable={false} style={styles.loadingDialog}>
                    <Dialog.Content style={styles.loadingContent}>
                        <ActivityIndicator size="large" color="#6200ee" style={{ marginRight: 20 }} />
                        <Text variant="bodyLarge" style={{ flexShrink: 1, color: '#333' }}>{loadingMessage}</Text>
                    </Dialog.Content>
                </Dialog>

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

                <Dialog visible={showCloudExportDialog} onDismiss={() => setShowCloudExportDialog(false)}>
                    <Dialog.Title>Secure Cloud Upload</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>Enter an encryption password. You will need this exact password to restore from Google Drive later!</Text>
                        <PaperInput label="Encryption Password" value={exportPassword} onChangeText={setExportPassword} secureTextEntry mode="outlined" />
                    </Dialog.Content>
                    <Dialog.Actions><Button onPress={() => setShowCloudExportDialog(false)}>Cancel</Button><Button mode="contained" onPress={executeCloudExport}>Encrypt & Sync</Button></Dialog.Actions>
                </Dialog>

                <Dialog visible={showCloudRestoreDialog} onDismiss={() => setShowCloudRestoreDialog(false)}>
                    <Dialog.Title>Restore from Cloud</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>Enter the password you used to encrypt your Google Drive backup.</Text>
                        <PaperInput label="Decryption Password" value={restorePassword} onChangeText={setRestorePassword} secureTextEntry mode="outlined" />
                    </Dialog.Content>
                    <Dialog.Actions><Button onPress={() => setShowCloudRestoreDialog(false)}>Cancel</Button><Button mode="contained" onPress={executeCloudRestore}>Decrypt</Button></Dialog.Actions>
                </Dialog>

                <Dialog visible={showManualExportDialog} onDismiss={() => setShowManualExportDialog(false)}>
                    <Dialog.Title>Manual Export</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>Enter a password to encrypt this local file.</Text>
                        <PaperInput label="Encryption Password" value={exportPassword} onChangeText={setExportPassword} secureTextEntry mode="outlined" />
                    </Dialog.Content>
                    <Dialog.Actions><Button onPress={() => setShowManualExportDialog(false)}>Cancel</Button><Button mode="contained" onPress={executeManualExport}>Encrypt & Save</Button></Dialog.Actions>
                </Dialog>

                <Dialog visible={showManualRestoreDialog} onDismiss={() => { setShowManualRestoreDialog(false); setSelectedBackupUri(null); }}>
                    <Dialog.Title>Manual Restore</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>Enter the password you used to encrypt this backup file.</Text>
                        <PaperInput label="Decryption Password" value={restorePassword} onChangeText={setRestorePassword} secureTextEntry mode="outlined" />
                    </Dialog.Content>
                    <Dialog.Actions><Button onPress={() => { setShowManualRestoreDialog(false); setSelectedBackupUri(null); }}>Cancel</Button><Button mode="contained" onPress={executeManualRestore}>Decrypt & Restore</Button></Dialog.Actions>
                </Dialog>

                <Dialog visible={showResetDialog} onDismiss={() => { setShowResetDialog(false); setResetConfirmText(''); }}>
                    <Dialog.Title style={{ color: '#ff3b30' }}>FACTORY RESET</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, fontWeight: 'bold' }}>Are you absolutely sure? This will wipe all data permanently.</Text>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>Type <Text style={{fontWeight: 'bold', color: '#ff3b30'}}>confirm</Text> below.</Text>
                        <PaperInput label="Type 'confirm'" value={resetConfirmText} onChangeText={setResetConfirmText} mode="outlined" autoCapitalize="none" />
                    </Dialog.Content>
                    <Dialog.Actions><Button onPress={() => { setShowResetDialog(false); setResetConfirmText(''); }}>Cancel</Button><Button mode="contained" buttonColor="#ff3b30" onPress={executeHardReset} disabled={resetConfirmText.trim().toLowerCase() !== 'confirm'}>Wipe Everything</Button></Dialog.Actions>
                </Dialog>
                
                <Dialog visible={showPinSetupDialog} onDismiss={() => setShowPinSetupDialog(false)}>
                    <Dialog.Title>Set App Lock PIN</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>Enter a 6-digit fallback PIN. This will be used if your fingerprint or face scan fails.</Text>
                        <PaperInput 
                            label="6-Digit PIN" 
                            value={setupPin} 
                            onChangeText={(text) => setSetupPin(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad"
                            secureTextEntry 
                            mode="outlined" 
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowPinSetupDialog(false); setSetupPin(''); }}>Cancel</Button>
                        <Button mode="contained" onPress={confirmPinSetup} disabled={setupPin.length !== 6}>Enable Lock</Button>
                    </Dialog.Actions>
                </Dialog>
                {/* --- NEW: Change PIN Dialog --- */}
                <Dialog visible={showChangePinDialog} onDismiss={() => { setShowChangePinDialog(false); setOldPinEntry(''); setNewPinEntry(''); }}>
                    <Dialog.Title>Change App PIN</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>Enter your current PIN to verify your identity.</Text>
                        <PaperInput 
                            label="Current PIN" 
                            value={oldPinEntry} 
                            onChangeText={(text) => setOldPinEntry(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad"
                            secureTextEntry 
                            mode="outlined"
                            style={{ marginBottom: 16 }}
                        />
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>Enter your new 6-digit PIN.</Text>
                        <PaperInput 
                            label="New 6-Digit PIN" 
                            value={newPinEntry} 
                            onChangeText={(text) => setNewPinEntry(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad"
                            secureTextEntry 
                            mode="outlined" 
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowChangePinDialog(false); setOldPinEntry(''); setNewPinEntry(''); }}>Cancel</Button>
                        <Button mode="contained" onPress={executePinChange} disabled={oldPinEntry.length !== 6 || newPinEntry.length !== 6}>Update PIN</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f5f5f5' },
    card: { marginHorizontal: 16, marginBottom: 16, backgroundColor: '#fff', borderRadius: 12 },
    
    // Header Styles
    sectionHeaderBox: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 20, marginBottom: 8, marginTop: 8 },
    sectionIcon: { marginRight: 8 },
    sectionTitle: { fontWeight: 'bold', color: '#555' },
    
    // Auth Styles
    authRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
    authText: { flex: 1, marginLeft: 12, color: '#333', fontWeight: '500' },

    // Grid Styles
    gridRow: { flexDirection: 'row', gap: 12, marginBottom: 12 },
    squareWrapper: { flex: 1, borderRadius: 12 },
    squareSurface: { paddingVertical: 20, alignItems: 'center', backgroundColor: '#f9f9f9', borderRadius: 12 },
    squareText: { color: '#444', fontWeight: '600' },

    // Modals
    loadingDialog: { backgroundColor: '#fff', borderRadius: 8 },
    loadingContent: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
    feedbackContent: { alignItems: 'center', paddingVertical: 10 },
    feedbackTitle: { fontWeight: 'bold', marginBottom: 8, textAlign: 'center', color: '#333' },
    feedbackMessage: { textAlign: 'center', color: '#666' }
});