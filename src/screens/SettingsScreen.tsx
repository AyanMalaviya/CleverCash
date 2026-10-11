// src/screens/SettingsScreen.tsx
import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Alert, ScrollView, View, TouchableOpacity, Linking } from 'react-native'; // --- ADDED: Linking ---
import { List, Card, Text, Button, Divider, Dialog, Portal, TextInput as PaperInput, ActivityIndicator, Switch, RadioButton } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';

import * as FileSystem from 'expo-file-system';
import { documentDirectory, readAsStringAsync, writeAsStringAsync, EncodingType } from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import * as SQLite from 'expo-sqlite';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';

import { encryptBackup, decryptBackup } from '../database/security';
import { factoryResetDatabase, setupDefaultCategories } from '../database/services';
import { initializeDatabase, resetDatabaseConnection } from '../database/db'; 
import { uploadBackupToDrive, downloadBackupFromDrive, findExistingBackup, deleteBackupFromDrive } from '../services/GoogleDriveService';

import { isAppLockEnabled, enableAppLock, disableAppLock, triggerBiometricAuth, verifyPin } from '../services/SecurityLockService';

const ensureAbsoluteUri = (path: string) => {
    if (!path) return '';
    return path.startsWith('file://') || path.startsWith('content://') ? path : `file://${path}`;
};

export default function SettingsScreen({ navigation }: any) {
    const isMounted = useRef(true);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    const [accessToken, setAccessToken] = useState<string | null>(null);
    const [appLockEnabled, setAppLockEnabled] = useState(false);
    const [userEmail, setUserEmail] = useState<string | null>(null);

    useEffect(() => {
        const loadSavedCredentials = async () => {
            const savedEmail = await AsyncStorage.getItem('@google_drive_email');
            const savedToken = await AsyncStorage.getItem('@google_drive_token');
            if (isMounted.current) {
                if (savedEmail) setUserEmail(savedEmail);
                if (savedToken) setAccessToken(savedToken);
            }
        };
        loadSavedCredentials();
    }, []);

    const [themeMode, setThemeMode] = useState<'LIGHT' | 'DARK' | 'SYSTEM'>('LIGHT');
    const [showThemeDialog, setShowThemeDialog] = useState(false);
    const [balanceMode, setBalanceMode] = useState<'ACCOUNT' | 'TOTAL' | 'TYPE_TOTAL'>('ACCOUNT');
    const [showBalanceModeDialog, setShowBalanceModeDialog] = useState(false);

    useEffect(() => {
        const loadPreferences = async () => {
            try {
                const [savedTheme, savedBalanceMode] = await Promise.all([
                    AsyncStorage.getItem('@app_theme'),
                    AsyncStorage.getItem('@transaction_balance_mode')
                ]);
                if (isMounted.current) {
                    if (savedTheme === 'LIGHT' || savedTheme === 'DARK' || savedTheme === 'SYSTEM') {
                        setThemeMode(savedTheme);
                    }
                    if (savedBalanceMode === 'ACCOUNT' || savedBalanceMode === 'TOTAL' || savedBalanceMode === 'TYPE_TOTAL') {
                        setBalanceMode(savedBalanceMode);
                    }
                }
            } catch (e) {
                // ignore
            }
        };
        loadPreferences();
    }, []);

    useEffect(() => {
        const checkLockStatus = async () => {
            const enabled = await isAppLockEnabled();
            if (isMounted.current) setAppLockEnabled(enabled);
        };
        checkLockStatus();
    }, []);

    useEffect(() => {
        GoogleSignin.configure({
            scopes: ['https://www.googleapis.com/auth/drive.file'], 
            webClientId: '153752179759-10t3pb2dpujmk4098lbj5k76dicl7k1v.apps.googleusercontent.com', 
            offlineAccess: true, 
        });

        const restoreDriveSession = async () => {
            try {
                const hasPlayServices = await GoogleSignin.hasPlayServices();
                if (!hasPlayServices) return;

                const userInfo = await GoogleSignin.signInSilently();
                const tokens = await GoogleSignin.getTokens();
                
                if (tokens.accessToken && isMounted.current) {
                    setAccessToken(tokens.accessToken);
                    const email = (userInfo as any)?.user?.email || (userInfo as any)?.data?.user?.email || 'Google Drive';
                    setUserEmail(email);
                    
                    await AsyncStorage.setItem('@google_drive_token', tokens.accessToken);
                    await AsyncStorage.setItem('@google_drive_email', email);
                }
            } catch (error) {
                console.log("No previous Google session found.");
            }
        };

        restoreDriveSession();
    }, []);

    const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
    
    // --- FIX: Allow ReactNode so we can pass formatted Text components to the dialog ---
    const [feedback, setFeedback] = useState<{ visible: boolean; title: string; message: string | React.ReactNode; type: 'SUCCESS' | 'ERROR' | 'INFO' }>({ visible: false, title: '', message: '', type: 'INFO' });

    const showFeedback = (title: string, message: string | React.ReactNode, type: 'SUCCESS' | 'ERROR' | 'INFO') => {
        if (!isMounted.current) return;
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
    const [confirmExportPassword, setConfirmExportPassword] = useState('');
    const [restorePassword, setRestorePassword] = useState('');
    const [resetConfirmText, setResetConfirmText] = useState('');

    const [showPinSetupDialog, setShowPinSetupDialog] = useState(false);
    const [setupPin, setSetupPin] = useState('');
    const [confirmSetupPin, setConfirmSetupPin] = useState('');

    const [showChangePinDialog, setShowChangePinDialog] = useState(false);
    const [oldPinEntry, setOldPinEntry] = useState('');
    const [newPinEntry, setNewPinEntry] = useState('');
    const [confirmNewPinEntry, setConfirmNewPinEntry] = useState('');

    const handleAppLockToggle = async () => {
        if (appLockEnabled) {
            const success = await triggerBiometricAuth();
            if (success && isMounted.current) {
                await disableAppLock();
                if (!isMounted.current) return;
                setAppLockEnabled(false);
                showFeedback("Security", "App Lock has been disabled.", "INFO");
            }
        } else {
            setShowPinSetupDialog(true);
        }
    };

    const confirmPinSetup = async () => {
        if (setupPin.length !== 6 || setupPin !== confirmSetupPin) {
            showFeedback("Error", "PINs must match and be exactly 6 digits.", "ERROR");
            return;
        }
        await enableAppLock(setupPin);
        if (!isMounted.current) return;
        setAppLockEnabled(true);
        setShowPinSetupDialog(false);
        setSetupPin('');
        setConfirmSetupPin('');
        showFeedback("Security", "App Lock activated successfully!", "SUCCESS");
    };

    const executePinChange = async () => {
        if (newPinEntry.length !== 6 || newPinEntry !== confirmNewPinEntry) {
            showFeedback("Error", "New PINs must match and be exactly 6 digits.", "ERROR");
            return;
        }
        const isOldPinValid = await verifyPin(oldPinEntry);
        if (!isOldPinValid) {
            showFeedback("Error", "Incorrect current PIN.", "ERROR");
            if (isMounted.current) setOldPinEntry('');
            return;
        }
        await enableAppLock(newPinEntry);
        if (!isMounted.current) return;
        setShowChangePinDialog(false);
        setOldPinEntry('');
        setNewPinEntry('');
        setConfirmNewPinEntry('');
        showFeedback("Success", "Your App Lock PIN has been updated!", "SUCCESS");
    };

    const handleThemeChange = async (newTheme: 'LIGHT' | 'DARK' | 'SYSTEM') => {
        setThemeMode(newTheme);
        setShowThemeDialog(false);
        try {
            await AsyncStorage.setItem('@app_theme', newTheme);
            if (newTheme === 'DARK') {
                showFeedback("Theme Selected", "Dark theme preference saved. The full dark theme engine across the entire app will activate in the next update!", "INFO");
            } else if (newTheme === 'SYSTEM') {
                showFeedback("Theme Selected", "System theme preference saved.", "INFO");
            } else {
                showFeedback("Theme Selected", "Light theme is active.", "SUCCESS");
            }
        } catch (e) {
            // ignore
        }
    };

    const handleBalanceModeSettingChange = async (newMode: 'ACCOUNT' | 'TOTAL' | 'TYPE_TOTAL') => {
        setBalanceMode(newMode);
        setShowBalanceModeDialog(false);
        try {
            await AsyncStorage.setItem('@transaction_balance_mode', newMode);
        } catch (e) {
            // ignore
        }
    };

    const connectGoogleDrive = async () => {
        try {
            await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
            const userInfo = await GoogleSignin.signIn();
            const tokens = await GoogleSignin.getTokens(); 
            
            if (tokens.accessToken && isMounted.current) {
                setAccessToken(tokens.accessToken);
                const email = (userInfo as any)?.user?.email || (userInfo as any)?.data?.user?.email || 'Google Drive';
                setUserEmail(email);
                
                await AsyncStorage.setItem('@google_drive_token', tokens.accessToken);
                await AsyncStorage.setItem('@google_drive_email', email);
                
                showFeedback("Connected", "Successfully linked to Google Drive!", "SUCCESS");
            }
        } catch (error: any) {
            console.error("Google Auth Error:", error);
            if (error.code === statusCodes.SIGN_IN_CANCELLED) return;
            
            // --- FIX: Interactive clickable email prompt ---
            showFeedback(
                "Access Denied", 
                <Text>
                    Currently the app is in Testing Mode.{'\n\n'}Please email{' '}
                    <Text 
                        style={{ color: '#4285F4', fontWeight: 'bold', textDecorationLine: 'underline' }} 
                        onPress={() => Linking.openURL('mailto:ayanmalaviya111@gmail.com?subject=CleverCash%20Tester%20Request&body=Hi!%20Please%20add%20my%20email%20address%20to%20the%20CleverCash%20testing%20whitelist.%0A%0AMy%20Google%20account%20email%20is:%20')}
                    >
                        ayanmalaviya111@gmail.com
                    </Text>
                    {' '}with your Gmail address to be added as a tester.
                </Text>, 
                "ERROR"
            );
        }
    };

    const disconnectGoogleDrive = async () => {
        Alert.alert(
            "Change Account",
            "This will disconnect your current Google Drive account. You can sign in with a different account immediately after.",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Disconnect",
                    style: "destructive",
                    onPress: async () => {
                        try {
                            await GoogleSignin.revokeAccess();
                            await GoogleSignin.signOut();
                            
                            await AsyncStorage.removeItem('@google_drive_token');
                            await AsyncStorage.removeItem('@google_drive_email');
                            
                            if (isMounted.current) {
                                setAccessToken(null);
                                setUserEmail(null);
                                showFeedback("Disconnected", "Your Google Drive account has been removed.", "INFO");
                            }
                        } catch (error) {
                            console.error("Disconnect Error", error);
                        }
                    }
                }
            ]
        );
    };

    const executeManualExport = async () => { 
        if (!exportPassword || exportPassword.length < 4 || exportPassword !== confirmExportPassword) { 
            showFeedback("Error", "Passwords must match and be at least 4 characters.", "ERROR"); 
            return; 
        }
        setShowManualExportDialog(false); 
        setLoadingMessage("Encrypting & Preparing Local Backup...");
        try {
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);
            const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });
            const encryptedData = await encryptBackup(dbBase64, exportPassword);
            const backupUri = ensureAbsoluteUri(`${documentDirectory}FinanceBackup_${new Date().getTime()}.enc`);
            await new FileSystem.File(backupUri).write(encryptedData);
            
            if (!isMounted.current) return;
            setLoadingMessage(null);
            
            if (await Sharing.isAvailableAsync()) {
                await Sharing.shareAsync(backupUri, { mimeType: 'application/octet-stream', dialogTitle: 'Export Backup' });
            } else {
                showFeedback("Error", "Sharing is not available on this device.", "ERROR");
            }
        } catch (error: any) { 
            showFeedback("Backup Failed", error.message || "Could not export database.", "ERROR");
        } finally { 
            if (isMounted.current) {
                setLoadingMessage(null); 
                setExportPassword(''); 
                setConfirmExportPassword(''); 
            }
        }
    };

    const handleSelectManualBackupFile = async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
            if (!result.canceled && result.assets && result.assets.length > 0 && isMounted.current) {
                setSelectedBackupUri(result.assets[0].uri); 
                setShowManualRestoreDialog(true);
            }
        } catch (error) { 
            if (isMounted.current) console.error("Document picking failed", error); 
        }
    };

    const executeManualRestore = async () => { 
        if (!restorePassword || !selectedBackupUri) { showFeedback("Error", "Password is required to restore.", "ERROR"); return; }
        setShowManualRestoreDialog(false); 
        setLoadingMessage("Decrypting & Restoring Local Data...");
        try {
            const backupFile = new FileSystem.File(ensureAbsoluteUri(selectedBackupUri));
            const encryptedData = await backupFile.text();
            const decryptedBase64 = await decryptBackup(encryptedData, restorePassword);
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);
            await resetDatabaseConnection();
            await writeAsStringAsync(absoluteDbPath, decryptedBase64, { encoding: EncodingType.Base64 });
            const walFile = new FileSystem.File(`${absoluteDbPath}-wal`); if (walFile.exists) await walFile.delete();
            const shmFile = new FileSystem.File(`${absoluteDbPath}-shm`); if (shmFile.exists) await shmFile.delete();
            await initializeDatabase();
            await setupDefaultCategories();
            showFeedback("Restore Successful", "Your data has been restored and loaded successfully!", "SUCCESS");
        } catch (error: any) { 
            showFeedback("Restore Failed", "Incorrect password or corrupted backup file.", "ERROR");
        } finally { 
            if (isMounted.current) {
                setLoadingMessage(null); 
                setRestorePassword(''); 
                setSelectedBackupUri(null); 
            }
        }
    };

    const executeCloudExport = async () => { 
        if (!exportPassword || exportPassword.length < 4 || exportPassword !== confirmExportPassword) { 
            showFeedback("Error", "Passwords must match and be at least 4 characters.", "ERROR"); 
            return; 
        }
        setShowCloudExportDialog(false); 
        setLoadingMessage("Encrypting & Uploading to Google Drive...");
        const tempLocalPath = ensureAbsoluteUri(`${documentDirectory}Temp_Export.enc`);
        try {
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);
            const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });
            const encryptedData = await encryptBackup(dbBase64, exportPassword);
            await new FileSystem.File(tempLocalPath).write(encryptedData);
            
            const freshTokens = await GoogleSignin.getTokens();
            const validToken = freshTokens.accessToken || accessToken!;
            
            const existingFileId = await findExistingBackup(validToken);
            const success = await uploadBackupToDrive(validToken, tempLocalPath, existingFileId);
            
            if (!isMounted.current) return;
            if (success) showFeedback("Backup Successful", "Your encrypted data is securely saved in Google Drive.", "SUCCESS");
            else showFeedback("Upload Failed", "Could not upload to Google Drive.", "ERROR");
        } catch (error) { 
            showFeedback("Backup Failed", "An error occurred during encryption.", "ERROR");
        } finally { 
            const tempFile = new FileSystem.File(tempLocalPath); 
            if (tempFile.exists) await tempFile.delete(); 
            if (isMounted.current) {
                setLoadingMessage(null); 
                setExportPassword(''); 
                setConfirmExportPassword(''); 
            }
        }
    };

    const executeCloudRestore = async () => { 
        if (!restorePassword) { showFeedback("Error", "Password is required to decrypt your backup.", "ERROR"); return; }
        setShowCloudRestoreDialog(false); 
        setLoadingMessage("Downloading & Decrypting from Google Drive...");
        let absoluteDownloadUri: string | null = null;
        try {
            const freshTokens = await GoogleSignin.getTokens();
            const validToken = freshTokens.accessToken || accessToken!;

            const fileId = await findExistingBackup(validToken);
            if (!fileId) { showFeedback("Not Found", "No backup file found in your Google Drive.", "ERROR"); return; }
            
            const rawDownloadedUri = await downloadBackupFromDrive(validToken, fileId);
            if (!rawDownloadedUri) throw new Error("Download failed");
            
            absoluteDownloadUri = ensureAbsoluteUri(rawDownloadedUri);
            const downloadFile = new FileSystem.File(absoluteDownloadUri);
            const encryptedData = await downloadFile.text();
            
            const decryptedBase64 = await decryptBackup(encryptedData, restorePassword);
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);
            
            await resetDatabaseConnection();
            await writeAsStringAsync(absoluteDbPath, decryptedBase64, { encoding: EncodingType.Base64 });
            const walFile = new FileSystem.File(`${absoluteDbPath}-wal`); if (walFile.exists) await walFile.delete();
            const shmFile = new FileSystem.File(`${absoluteDbPath}-shm`); if (shmFile.exists) await shmFile.delete();
            await initializeDatabase();
            await setupDefaultCategories();
            showFeedback("Restore Successful", "Your cloud data has been restored and loaded successfully!", "SUCCESS");
        } catch (error) { 
            showFeedback("Restore Failed", "Incorrect password or corrupted backup file.", "ERROR");
        } finally { 
            if (absoluteDownloadUri) { 
                const tempFile = new FileSystem.File(absoluteDownloadUri); 
                if (tempFile.exists) await tempFile.delete(); 
            } 
            if (isMounted.current) {
                setLoadingMessage(null); 
                setRestorePassword(''); 
            }
        }
    };

    const handleCloudDelete = async () => {
        if (!accessToken) return connectGoogleDrive();
        Alert.alert("Delete Backup", "Are you sure you want to delete your cloud backup from Google Drive?", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: async () => {
                setLoadingMessage("Deleting Backup...");
                
                const freshTokens = await GoogleSignin.getTokens();
                const validToken = freshTokens.accessToken || accessToken!;

                const fileId = await findExistingBackup(validToken); 
                if (fileId) {
                    const success = await deleteBackupFromDrive(validToken, fileId);
                    if (!isMounted.current) return;
                    if (success) showFeedback("Deleted", "Cloud backup removed successfully.", "SUCCESS");
                    else showFeedback("Error", "Failed to delete backup.", "ERROR");
                } else {
                    showFeedback("Not Found", "No backup exists on your Drive.", "INFO");
                }
            }}
        ]);
    };

    const executeHardReset = async () => {
        if (resetConfirmText.trim().toLowerCase() !== 'confirm') { showFeedback("Action Cancelled", "You did not type 'confirm' correctly.", "INFO"); return; }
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
            if (isMounted.current) {
                setLoadingMessage(null); 
                setResetConfirmText(''); 
            }
        }
    };

    return (
        <ScrollView style={styles.container} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            
            <View style={styles.subHeaderArea}>
                <Text style={styles.subHeaderText}>App Preferences</Text>
            </View>

            <Card style={styles.card}>
                <List.Item
                    title="App Theme"
                    description={themeMode === 'LIGHT' ? 'Light Theme (Active)' : themeMode === 'DARK' ? 'Dark Theme (Selected)' : 'System Default'}
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: '#f0e6ff' }]}>
                                <MaterialCommunityIcons name="palette-outline" size={24} color="#6200ee" />
                            </View>
                        </View>
                    )}
                    right={props => (
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <View style={[styles.themePill, themeMode === 'LIGHT' && { backgroundColor: '#e8f5e9' }]}>
                                <Text style={[styles.themePillText, themeMode === 'LIGHT' && { color: '#2e7d32' }]}>
                                    {themeMode === 'LIGHT' ? 'Light' : themeMode === 'DARK' ? 'Dark' : 'System'}
                                </Text>
                            </View>
                            <List.Icon {...props} icon="chevron-right" color="#ccc" />
                        </View>
                    )}
                    onPress={() => setShowThemeDialog(true)}
                />
                <Divider style={styles.divider} />
                <List.Item
                    title="Transaction Balance Subtext"
                    description={
                        balanceMode === 'ACCOUNT' 
                            ? 'Affected Account (e.g. HDFC: ₹12,500)' 
                            : balanceMode === 'TOTAL' 
                            ? 'Liquid Net Worth (e.g. Total: ₹45,200)' 
                            : 'Type Total (e.g. Bank / Cash)'
                    }
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: '#e8eaf6' }]}>
                                <MaterialCommunityIcons name="scale-balance" size={24} color="#3f51b5" />
                            </View>
                        </View>
                    )}
                    right={props => <List.Icon {...props} icon="chevron-right" color="#ccc" />}
                    onPress={() => setShowBalanceModeDialog(true)}
                />
            </Card>


            <View style={styles.subHeaderArea}>
                <Text style={styles.subHeaderText}>Data & Security</Text>
            </View>

            <Card style={styles.card}>
                <List.Item
                    title="Biometric & PIN Lock"
                    description="Lock CleverCash when app is closed"
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: '#f0e6ff' }]}>
                                <MaterialCommunityIcons name="face-recognition" size={24} color="#6200ee" />
                            </View>
                        </View>
                    )}
                    right={() => <Switch value={appLockEnabled} onValueChange={handleAppLockToggle} color="#6200ee" style={{ alignSelf: 'center' }} />}
                />
                
                {appLockEnabled && <Divider style={styles.divider} />}
                {appLockEnabled && (
                    <List.Item
                        title="Change App PIN"
                        description="Update your 6-digit fallback code"
                        titleStyle={styles.listTitle}
                        left={props => (
                            <View style={props.style}>
                                <View style={[styles.iconBox, { backgroundColor: '#f5f5f5' }]}>
                                    <MaterialCommunityIcons name="dialpad" size={24} color="#555" />
                                </View>
                            </View>
                        )}
                        right={props => <List.Icon {...props} icon="chevron-right" color="#ccc" />}
                        onPress={() => setShowChangePinDialog(true)}
                    />
                )}
                
                <Divider style={{ height: 4, backgroundColor: '#f8f9fa' }} />
                
                <View style={styles.authRow}>
                    <View style={styles.authLeftPropsStyle}>
                        <View style={[styles.iconBox, { backgroundColor: accessToken ? '#e8f5e9' : '#f5f5f5' }]}>
                            <MaterialCommunityIcons name="google-drive" size={24} color={accessToken ? '#4caf50' : '#888'} />
                        </View>
                    </View>
                    <View style={{ flex: 1, paddingLeft: 8 }}>
                        <Text style={styles.listTitle}>Google Drive Sync</Text>
                        <Text style={{ fontSize: 13, color: '#888', marginTop: 2 }}>
                            {accessToken ? `Linked to ${userEmail || 'Google Drive'}` : "Not linked"}
                        </Text>
                    </View>
                    
                    {accessToken ? (
                        <Button mode="text" compact onPress={disconnectGoogleDrive} textColor="#ff3b30">Change</Button>
                    ) : (
                        <Button mode="contained" buttonColor="#4285F4" compact onPress={connectGoogleDrive} style={{ borderRadius: 8, marginRight: 8 }}>Connect</Button>
                    )}
                </View>
                
                <Divider style={{ height: 4, backgroundColor: '#f8f9fa' }} />

                <List.Accordion
                    title="Backup & Restore Options"
                    titleStyle={{ fontWeight: '600', color: '#555', fontSize: 14 }}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: '#e3f2fd' }]}>
                                <MaterialCommunityIcons name="cloud-sync" size={24} color="#2196f3" />
                            </View>
                        </View>
                    )}
                    style={{ backgroundColor: '#fff', borderRadius: 20 }}
                >
                    <List.Item 
                        title="Export to Google Drive" 
                        titleStyle={styles.dropdownTitle}
                        left={props => <List.Icon {...props} icon="cloud-upload" color="#4285F4" />}
                        onPress={() => { if(!accessToken) connectGoogleDrive(); else setShowCloudExportDialog(true); }} 
                    />
                    <List.Item 
                        title="Restore from Google Drive" 
                        titleStyle={styles.dropdownTitle}
                        left={props => <List.Icon {...props} icon="cloud-download" color="#ff9800" />}
                        onPress={() => { if(!accessToken) connectGoogleDrive(); else setShowCloudRestoreDialog(true); }} 
                    />
                    <Divider style={{ marginLeft: 64 }} />
                    <List.Item 
                        title="Export Local File (.enc)" 
                        titleStyle={styles.dropdownTitle}
                        left={props => <List.Icon {...props} icon="database-export" color="#6200ee" />}
                        onPress={() => setShowManualExportDialog(true)} 
                    />
                    <List.Item 
                        title="Restore Local File" 
                        titleStyle={styles.dropdownTitle}
                        left={props => <List.Icon {...props} icon="database-import" color="#4caf50" />}
                        onPress={handleSelectManualBackupFile} 
                    />
                    
                    {accessToken && <Divider style={{ marginLeft: 64 }} />}
                    {accessToken && (
                        <List.Item 
                            title="Delete Cloud Backup" 
                            titleStyle={[styles.dropdownTitle, { color: '#ff3b30' }]}
                            left={props => <List.Icon {...props} icon="cloud-off-outline" color="#ff3b30" />}
                            onPress={handleCloudDelete} 
                        />
                    )}
                </List.Accordion>
            </Card>


            <View style={styles.subHeaderArea}>
                <Text style={[styles.subHeaderText, { color: '#ff3b30' }]}>Danger Zone</Text>
            </View>
            
            <Card style={[styles.card, { borderColor: '#ffebee', borderWidth: 1 }]}>
                <List.Item
                    title="Hard Reset Database"
                    description="Permanently delete all accounts & transactions."
                    titleStyle={[styles.listTitle, { color: '#ff3b30' }]}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: '#ffebee' }]}>
                                <MaterialCommunityIcons name="delete-alert" size={24} color="#ff3b30" />
                            </View>
                        </View>
                    )}
                    right={props => <List.Icon {...props} icon="chevron-right" color="#ccc" />}
                    onPress={() => setShowResetDialog(true)}
                />
            </Card>

            <View style={{ height: 60 }} />

            <Portal>
                <Dialog visible={!!loadingMessage} dismissable={false} style={styles.loadingDialog}>
                    <Dialog.Content style={styles.loadingContent}>
                        <ActivityIndicator size="large" color="#6200ee" style={{ marginRight: 20 }} />
                        <Text variant="bodyLarge" style={{ flexShrink: 1, color: '#333' }}>{loadingMessage}</Text>
                    </Dialog.Content>
                </Dialog>

                <Dialog visible={feedback.visible} onDismiss={() => setFeedback({ ...feedback, visible: false })} style={{ backgroundColor: '#fff', borderRadius: 20 }}>
                    <Dialog.Content style={styles.feedbackContent}>
                        <MaterialCommunityIcons 
                            name={feedback.type === 'SUCCESS' ? 'check-circle' : feedback.type === 'ERROR' ? 'alert-circle' : 'information'} 
                            size={48} 
                            color={feedback.type === 'SUCCESS' ? '#4caf50' : feedback.type === 'ERROR' ? '#ff3b30' : '#2196f3'} 
                            style={{ marginBottom: 16 }}
                        />
                        <Text variant="titleMedium" style={styles.feedbackTitle}>{feedback.title}</Text>
                        <Text variant="bodyMedium" style={styles.feedbackMessage}>{feedback.message}</Text>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setFeedback({ ...feedback, visible: false })} textColor="#333">Close</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* EXPORT / RESTORE DIALOGS */}
                <Dialog visible={showCloudExportDialog} onDismiss={() => { setShowCloudExportDialog(false); setExportPassword(''); setConfirmExportPassword(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Secure Cloud Upload</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: '#555' }}>Create an encryption password to secure your backup in the cloud.</Text>
                        <PaperInput label="Encryption Password" value={exportPassword} onChangeText={setExportPassword} secureTextEntry mode="outlined" activeOutlineColor="#6200ee" style={{ marginBottom: 12 }} />
                        <PaperInput label="Confirm Password" value={confirmExportPassword} onChangeText={setConfirmExportPassword} secureTextEntry mode="outlined" activeOutlineColor="#6200ee" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowCloudExportDialog(false); setExportPassword(''); setConfirmExportPassword(''); }} textColor="#888">Cancel</Button>
                        <Button mode="contained" buttonColor="#333" style={{ borderRadius: 8 }} onPress={executeCloudExport} disabled={!exportPassword || exportPassword !== confirmExportPassword}>Encrypt & Sync</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showCloudRestoreDialog} onDismiss={() => { setShowCloudRestoreDialog(false); setRestorePassword(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Restore from Cloud</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: '#555' }}>Enter the password you used to encrypt your Google Drive backup.</Text>
                        <PaperInput label="Decryption Password" value={restorePassword} onChangeText={setRestorePassword} secureTextEntry mode="outlined" activeOutlineColor="#6200ee" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowCloudRestoreDialog(false); setRestorePassword(''); }} textColor="#888">Cancel</Button>
                        <Button mode="contained" buttonColor="#333" style={{ borderRadius: 8 }} onPress={executeCloudRestore}>Decrypt</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showManualExportDialog} onDismiss={() => { setShowManualExportDialog(false); setExportPassword(''); setConfirmExportPassword(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Manual Export</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: '#555' }}>Create a password to encrypt this local file securely.</Text>
                        <PaperInput label="Encryption Password" value={exportPassword} onChangeText={setExportPassword} secureTextEntry mode="outlined" activeOutlineColor="#6200ee" style={{ marginBottom: 12 }} />
                        <PaperInput label="Confirm Password" value={confirmExportPassword} onChangeText={setConfirmExportPassword} secureTextEntry mode="outlined" activeOutlineColor="#6200ee" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowManualExportDialog(false); setExportPassword(''); setConfirmExportPassword(''); }} textColor="#888">Cancel</Button>
                        <Button mode="contained" buttonColor="#333" style={{ borderRadius: 8 }} onPress={executeManualExport} disabled={!exportPassword || exportPassword !== confirmExportPassword}>Encrypt & Save</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showManualRestoreDialog} onDismiss={() => { setShowManualRestoreDialog(false); setSelectedBackupUri(null); setRestorePassword(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Manual Restore</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: '#555' }}>Enter the password you used to encrypt this backup file.</Text>
                        <PaperInput label="Decryption Password" value={restorePassword} onChangeText={setRestorePassword} secureTextEntry mode="outlined" activeOutlineColor="#6200ee" />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowManualRestoreDialog(false); setSelectedBackupUri(null); setRestorePassword(''); }} textColor="#888">Cancel</Button>
                        <Button mode="contained" buttonColor="#333" style={{ borderRadius: 8 }} onPress={executeManualRestore}>Decrypt & Restore</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showResetDialog} onDismiss={() => { setShowResetDialog(false); setResetConfirmText(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={{ color: '#ff3b30', fontWeight: 'bold' }}>Factory Reset</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, fontWeight: 'bold', color: '#111' }}>Are you absolutely sure? This will wipe all data permanently.</Text>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: '#555' }}>Type <Text style={{fontWeight: 'bold', color: '#ff3b30'}}>confirm</Text> below to proceed.</Text>
                        <PaperInput label="Type 'confirm'" value={resetConfirmText} onChangeText={setResetConfirmText} mode="outlined" autoCapitalize="none" activeOutlineColor="#ff3b30" />
                    </Dialog.Content>
                    <Dialog.Actions><Button onPress={() => { setShowResetDialog(false); setResetConfirmText(''); }} textColor="#888">Cancel</Button><Button mode="contained" buttonColor="#ff3b30" style={{ borderRadius: 8 }} onPress={executeHardReset} disabled={resetConfirmText.trim().toLowerCase() !== 'confirm'}>Wipe Everything</Button></Dialog.Actions>
                </Dialog>
                
                {/* PIN DIALOGS */}
                <Dialog visible={showPinSetupDialog} onDismiss={() => { setShowPinSetupDialog(false); setSetupPin(''); setConfirmSetupPin(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Set App Lock PIN</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: '#555' }}>Set a 6-digit fallback PIN. This will be used if your fingerprint or face scan fails.</Text>
                        <PaperInput 
                            label="6-Digit PIN" value={setupPin} onChangeText={(text) => setSetupPin(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad" secureTextEntry mode="outlined" activeOutlineColor="#6200ee" style={{ marginBottom: 12 }}
                        />
                        <PaperInput 
                            label="Confirm 6-Digit PIN" value={confirmSetupPin} onChangeText={(text) => setConfirmSetupPin(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad" secureTextEntry mode="outlined" activeOutlineColor="#6200ee"
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowPinSetupDialog(false); setSetupPin(''); setConfirmSetupPin(''); }} textColor="#888">Cancel</Button>
                        <Button mode="contained" buttonColor="#333" style={{ borderRadius: 8 }} onPress={confirmPinSetup} disabled={setupPin.length !== 6 || setupPin !== confirmSetupPin}>Enable Lock</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showChangePinDialog} onDismiss={() => { setShowChangePinDialog(false); setOldPinEntry(''); setNewPinEntry(''); setConfirmNewPinEntry(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Change App PIN</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, color: '#555' }}>Enter your current PIN to verify your identity.</Text>
                        <PaperInput 
                            label="Current PIN" value={oldPinEntry} onChangeText={(text) => setOldPinEntry(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad" secureTextEntry mode="outlined" style={{ marginBottom: 16 }} activeOutlineColor="#6200ee"
                        />
                        <Text variant="bodyMedium" style={{ marginBottom: 12, color: '#555' }}>Enter your new 6-digit PIN.</Text>
                        <PaperInput 
                            label="New 6-Digit PIN" value={newPinEntry} onChangeText={(text) => setNewPinEntry(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad" secureTextEntry mode="outlined" activeOutlineColor="#6200ee" style={{ marginBottom: 12 }}
                        />
                        <PaperInput 
                            label="Confirm New 6-Digit PIN" value={confirmNewPinEntry} onChangeText={(text) => setConfirmNewPinEntry(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad" secureTextEntry mode="outlined" activeOutlineColor="#6200ee"
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowChangePinDialog(false); setOldPinEntry(''); setNewPinEntry(''); setConfirmNewPinEntry(''); }} textColor="#888">Cancel</Button>
                        <Button mode="contained" buttonColor="#333" style={{ borderRadius: 8 }} onPress={executePinChange} disabled={oldPinEntry.length !== 6 || newPinEntry.length !== 6 || newPinEntry !== confirmNewPinEntry}>Update PIN</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* THEME PREFERENCE DIALOG */}
                <Dialog visible={showThemeDialog} onDismiss={() => setShowThemeDialog(false)} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Select App Theme</Dialog.Title>
                    <Dialog.Content>
                        <RadioButton.Group onValueChange={(val) => handleThemeChange(val as any)} value={themeMode}>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleThemeChange('LIGHT')} style={styles.radioRow}>
                                <RadioButton.Item label="Light Theme" value="LIGHT" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color="#6200ee" />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleThemeChange('DARK')} style={styles.radioRow}>
                                <RadioButton.Item label="Dark Theme (Coming Soon)" value="DARK" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color="#6200ee" />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleThemeChange('SYSTEM')} style={styles.radioRow}>
                                <RadioButton.Item label="System Default" value="SYSTEM" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color="#6200ee" />
                            </TouchableOpacity>
                        </RadioButton.Group>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowThemeDialog(false)} textColor="#888">Cancel</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* TRANSACTION BALANCE SUBTEXT DIALOG */}
                <Dialog visible={showBalanceModeDialog} onDismiss={() => setShowBalanceModeDialog(false)} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Transaction Balance Subtext</Dialog.Title>
                    <Dialog.Content>
                        <RadioButton.Group onValueChange={(val) => handleBalanceModeSettingChange(val as any)} value={balanceMode}>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleBalanceModeSettingChange('ACCOUNT')} style={styles.radioRow}>
                                <RadioButton.Item label="Affected Account (e.g. HDFC: ₹12,500)" value="ACCOUNT" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color="#6200ee" />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleBalanceModeSettingChange('TOTAL')} style={styles.radioRow}>
                                <RadioButton.Item label="Liquid Total (e.g. Total: ₹45,200)" value="TOTAL" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color="#6200ee" />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleBalanceModeSettingChange('TYPE_TOTAL')} style={styles.radioRow}>
                                <RadioButton.Item label="Bank / Cash Total (e.g. Bank: ₹38,000)" value="TYPE_TOTAL" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color="#6200ee" />
                            </TouchableOpacity>
                        </RadioButton.Group>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowBalanceModeDialog(false)} textColor="#888">Cancel</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f8f9fa' },
    card: { marginHorizontal: 16, marginBottom: 8, backgroundColor: '#fff', borderRadius: 20, elevation: 1 },
    
    subHeaderArea: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 },
    subHeaderText: { color: '#888', fontWeight: 'bold', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1 },
    
    iconBox: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    
    listTitle: { fontSize: 15, fontWeight: '700', color: '#333' },
    divider: { marginLeft: 72, backgroundColor: '#f0f0f0' },
    
    authRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 8 },
    authLeftPropsStyle: { margin: 8, marginRight: 0, justifyContent: 'center' },

    dropdownTitle: { fontSize: 14, fontWeight: '600', color: '#555' },

    loadingDialog: { backgroundColor: '#fff', borderRadius: 20 },
    loadingContent: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
    
    feedbackContent: { alignItems: 'center', paddingVertical: 12 },
    feedbackTitle: { fontWeight: '900', marginBottom: 8, textAlign: 'center', color: '#111' },
    feedbackMessage: { textAlign: 'center', color: '#666', lineHeight: 20 },

    inputDialog: { backgroundColor: '#fff', borderRadius: 24 },
    dialogTitleText: { fontWeight: 'bold', color: '#111' },

    themePill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: '#f0f0f0', marginRight: 4 },
    themePillText: { fontSize: 12, fontWeight: '700', color: '#666' },
    radioRow: { marginVertical: 2 },
    radioLabel: { fontSize: 14, color: '#333', fontWeight: '500', textAlign: 'left' },
});