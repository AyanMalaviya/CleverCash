// src/screens/SettingsScreen.tsx
import React, { useState, useEffect, useRef, useMemo } from 'react';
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
import { 
    factoryResetDatabase, setupDefaultCategories, 
    getAccountsByTypeSummary, purgeAccountsByType, AccountsByTypeSummary 
} from '../database/services';
import { initializeDatabase, resetDatabaseConnection } from '../database/db'; 
import { 
    uploadBackupToDriveDetailed, downloadBackupFromDrive, findExistingBackup, 
    deleteBackupFromDrive, listDriveBackups, cleanupOldBackups, DriveBackupFile,
    ensureGoogleConfigured, getValidGoogleAccessToken 
} from '../services/GoogleDriveService';
import { 
    getAutoBackupConfig, saveAutoBackupConfig, performAutoBackup, 
    AutoBackupConfig, DEFAULT_FREQUENCY_DAYS, DEFAULT_RETENTION_DAYS 
} from '../services/AutoBackupService';

import { isAppLockEnabled, enableAppLock, disableAppLock, triggerBiometricAuth, verifyPin } from '../services/SecurityLockService';
import { TIMEZONE_OPTIONS, loadStoredTimezone, saveAppTimezone, DEFAULT_TIMEZONE } from '../utils/dateUtils';
import { useAppTheme, AppColors } from '../context/ThemeContext';

const ensureAbsoluteUri = (path: string) => {
    if (!path) return '';
    return path.startsWith('file://') || path.startsWith('content://') ? path : `file://${path}`;
};

const formatLastBackup = (timestamp: number | null): string => {
    if (!timestamp) return 'Never';
    const date = new Date(timestamp);
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (isToday) return `Today at ${timeStr}`;
    return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${timeStr}`;
};

const formatBytes = (bytesStr?: string): string => {
    if (!bytesStr) return '';
    const bytes = parseInt(bytesStr, 10);
    if (isNaN(bytes)) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function SettingsScreen({ navigation }: any) {
    const isMounted = useRef(true);
    const { themeMode, setThemeMode, colors, isDark } = useAppTheme();
    const styles = useMemo(() => createSettingsStyles(colors, isDark), [colors, isDark]);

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

    const [showThemeDialog, setShowThemeDialog] = useState(false);
    const [balanceMode, setBalanceMode] = useState<'ACCOUNT' | 'TOTAL' | 'TYPE_TOTAL'>('ACCOUNT');
    const [showBalanceModeDialog, setShowBalanceModeDialog] = useState(false);
    const [selectedTimezone, setSelectedTimezone] = useState<string>(DEFAULT_TIMEZONE);
    const [showTimezoneDialog, setShowTimezoneDialog] = useState(false);

    useEffect(() => {
        const loadPreferences = async () => {
            try {
                const [savedBalanceMode, savedTz] = await Promise.all([
                    AsyncStorage.getItem('@transaction_balance_mode'),
                    loadStoredTimezone(),
                ]);
                if (isMounted.current) {
                    if (savedBalanceMode === 'ACCOUNT' || savedBalanceMode === 'TOTAL' || savedBalanceMode === 'TYPE_TOTAL') {
                        setBalanceMode(savedBalanceMode);
                    }
                    if (savedTz) {
                        setSelectedTimezone(savedTz);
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
        ensureGoogleConfigured();

        const restoreDriveSession = async () => {
            try {
                const token = await getValidGoogleAccessToken();
                if (token && isMounted.current) {
                    setAccessToken(token);
                    const userInfo = await GoogleSignin.getCurrentUser();
                    const email = userInfo?.user?.email || (await AsyncStorage.getItem('@google_drive_email')) || 'Google Drive';
                    setUserEmail(email);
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

    const [showPurgeCashDialog, setShowPurgeCashDialog] = useState(false);
    const [purgeCashSummary, setPurgeCashSummary] = useState<AccountsByTypeSummary | null>(null);
    const [isLoadingCashSummary, setIsLoadingCashSummary] = useState(false);
    const [purgeCashDeleteAccounts, setPurgeCashDeleteAccounts] = useState(false);
    const [purgeCashRollbackOthers, setPurgeCashRollbackOthers] = useState(true);
    const [isPurgingCash, setIsPurgingCash] = useState(false);

    // --- AUTO-BACKUP & RETENTION STATES ---
    const [autoBackupConfig, setAutoBackupConfig] = useState<AutoBackupConfig>({
        enabled: false,
        frequencyDays: DEFAULT_FREQUENCY_DAYS,
        retentionDays: DEFAULT_RETENTION_DAYS,
        hasPassword: false,
        lastBackupTimestamp: null,
        lastStatus: null,
        lastMessage: null,
    });
    const [isUpdatingAutoBackup, setIsUpdatingAutoBackup] = useState(false);
    const [showAutoBackupFreqDialog, setShowAutoBackupFreqDialog] = useState(false);
    const [showAutoBackupRetentionDialog, setShowAutoBackupRetentionDialog] = useState(false);
    const [customRetentionInput, setCustomRetentionInput] = useState('7');
    const [showAutoBackupPasswordDialog, setShowAutoBackupPasswordDialog] = useState(false);
    const [autoBackupPasswordInput, setAutoBackupPasswordInput] = useState('');
    const [autoBackupConfirmPasswordInput, setAutoBackupConfirmPasswordInput] = useState('');
    const [isPerformingManualAutoBackup, setIsPerformingManualAutoBackup] = useState(false);

    // Multi-backup restore states
    const [availableCloudBackups, setAvailableCloudBackups] = useState<DriveBackupFile[]>([]);
    const [showSelectCloudBackupDialog, setShowSelectCloudBackupDialog] = useState(false);
    const [selectedCloudBackupFileId, setSelectedCloudBackupFileId] = useState<string | null>(null);

    const reloadAutoBackupSettings = async () => {
        try {
            const config = await getAutoBackupConfig();
            if (isMounted.current) {
                setAutoBackupConfig(config);
            }
        } catch (e) {
            console.error("Failed to load auto backup settings", e);
        }
    };

    useEffect(() => {
        const fetchAutoBackupConfig = async () => {
            try {
                const config = await getAutoBackupConfig();
                if (isMounted.current) {
                    setAutoBackupConfig(config);
                }
            } catch (e) {
                console.error("Failed to load auto backup settings", e);
            }
        };
        fetchAutoBackupConfig();
    }, []);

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
        setShowThemeDialog(false);
        try {
            await setThemeMode(newTheme);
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

    const handleTimezoneChange = async (newTz: string) => {
        setSelectedTimezone(newTz);
        setShowTimezoneDialog(false);
        try {
            await saveAppTimezone(newTz);
        } catch (e) {
            // ignore
        }
    };

    const connectGoogleDrive = async () => {
        ensureGoogleConfigured();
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

    const handleToggleAutoBackup = async (newVal: boolean) => {
        if (!accessToken) {
            Alert.alert("Connect Google Drive", "Please connect your Google Drive account first.");
            return;
        }
        if (newVal && !autoBackupConfig.hasPassword) {
            setAutoBackupPasswordInput('');
            setAutoBackupConfirmPasswordInput('');
            setShowAutoBackupPasswordDialog(true);
            return;
        }
        setIsUpdatingAutoBackup(true);
        try {
            await saveAutoBackupConfig(newVal, autoBackupConfig.frequencyDays, autoBackupConfig.retentionDays);
            await reloadAutoBackupSettings();
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to update auto-backup status");
        } finally {
            if (isMounted.current) setIsUpdatingAutoBackup(false);
        }
    };

    const handleSaveAutoBackupPassword = async () => {
        if (!autoBackupPasswordInput || autoBackupPasswordInput.length < 4) {
            Alert.alert("Error", "Password must be at least 4 characters long.");
            return;
        }
        if (autoBackupPasswordInput !== autoBackupConfirmPasswordInput) {
            Alert.alert("Error", "Passwords do not match.");
            return;
        }
        setIsUpdatingAutoBackup(true);
        try {
            await saveAutoBackupConfig(
                true,
                autoBackupConfig.frequencyDays,
                autoBackupConfig.retentionDays,
                autoBackupPasswordInput
            );
            setShowAutoBackupPasswordDialog(false);
            setAutoBackupPasswordInput('');
            setAutoBackupConfirmPasswordInput('');
            await reloadAutoBackupSettings();
            showFeedback("Auto-Backup Enabled", "Automatic Google Drive backup is now active with your secure encryption key.", "SUCCESS");
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to save password");
        } finally {
            if (isMounted.current) setIsUpdatingAutoBackup(false);
        }
    };

    const handleSaveFrequency = async (days: number) => {
        setShowAutoBackupFreqDialog(false);
        setIsUpdatingAutoBackup(true);
        try {
            await saveAutoBackupConfig(autoBackupConfig.enabled, days, autoBackupConfig.retentionDays);
            await reloadAutoBackupSettings();
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to update frequency");
        } finally {
            if (isMounted.current) setIsUpdatingAutoBackup(false);
        }
    };

    const handleSaveRetention = async (days: number) => {
        if (days < 1) {
            Alert.alert("Error", "Retention period must be at least 1 day.");
            return;
        }
        setShowAutoBackupRetentionDialog(false);
        setIsUpdatingAutoBackup(true);
        try {
            await saveAutoBackupConfig(autoBackupConfig.enabled, autoBackupConfig.frequencyDays, days);
            await reloadAutoBackupSettings();
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to update retention days");
        } finally {
            if (isMounted.current) setIsUpdatingAutoBackup(false);
        }
    };

    const handleRunAutoBackupNow = async () => {
        setIsPerformingManualAutoBackup(true);
        try {
            const result = await performAutoBackup(true);
            await reloadAutoBackupSettings();
            if (result.success) {
                showFeedback("Backup Succeeded", result.message, "SUCCESS");
            } else {
                showFeedback("Backup Failed", result.message, "ERROR");
            }
        } catch (e: any) {
            showFeedback("Backup Error", e.message || "An unexpected error occurred.", "ERROR");
        } finally {
            if (isMounted.current) setIsPerformingManualAutoBackup(false);
        }
    };

    const handleOpenCloudRestore = async () => {
        if (!accessToken) {
            connectGoogleDrive();
            return;
        }
        setLoadingMessage("Fetching Cloud Backups...");
        try {
            const validToken = (await getValidGoogleAccessToken()) || accessToken;
            if (!validToken) {
                showFeedback("Session Expired", "Please re-connect your Google Drive account.", "ERROR");
                return;
            }
            const backups = await listDriveBackups(validToken);
            if (!isMounted.current) return;
            setLoadingMessage(null);
            if (backups.length === 0) {
                showFeedback("No Backups Found", "No CleverCash backups were found in your Google Drive.", "INFO");
                return;
            }
            if (backups.length === 1) {
                setSelectedCloudBackupFileId(backups[0].id);
                setRestorePassword('');
                setShowCloudRestoreDialog(true);
            } else {
                setAvailableCloudBackups(backups);
                setShowSelectCloudBackupDialog(true);
            }
        } catch (e: any) {
            setLoadingMessage(null);
            showFeedback("Error", "Failed to retrieve backup list from Google Drive.", "ERROR");
        }
    };

    const executeCloudExport = async () => { 
        if (!exportPassword || exportPassword.length < 4 || exportPassword !== confirmExportPassword) { 
            showFeedback("Error", "Passwords must match and be at least 4 characters.", "ERROR"); 
            return; 
        }
        setShowCloudExportDialog(false); 
        setLoadingMessage("Encrypting & Uploading to Google Drive...");
        const now = new Date();
        const pad = (n: number) => (n < 10 ? '0' + n : n.toString());
        const dateFormatted = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
        const fileName = `CleverCash_Backup_${dateFormatted}.enc`;
        const tempLocalPath = ensureAbsoluteUri(`${documentDirectory}Temp_Export_${now.getTime()}.enc`);
        try {
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${documentDirectory}SQLite/`;
            const absoluteDbPath = ensureAbsoluteUri(`${dbDir.endsWith('/') ? dbDir : `${dbDir}/`}${dbName}`);
            const dbBase64 = await readAsStringAsync(absoluteDbPath, { encoding: EncodingType.Base64 });
            const encryptedData = await encryptBackup(dbBase64, exportPassword);
            await new FileSystem.File(tempLocalPath).write(encryptedData);
            
            const validToken = (await getValidGoogleAccessToken()) || accessToken;
            if (!validToken) {
                showFeedback("Session Expired", "Please re-connect your Google Drive account.", "ERROR");
                return;
            }
            
            const uploadRes = await uploadBackupToDriveDetailed(validToken, tempLocalPath, null, fileName);
            if (uploadRes.success) {
                // Apply retention policy cleanup
                await cleanupOldBackups(validToken, autoBackupConfig.retentionDays);
                await reloadAutoBackupSettings();
            }
            
            if (!isMounted.current) return;
            if (uploadRes.success) showFeedback("Backup Successful", "Your encrypted data is securely saved in Google Drive.", "SUCCESS");
            else showFeedback("Upload Failed", uploadRes.error || "Could not upload to Google Drive.", "ERROR");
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
            const validToken = (await getValidGoogleAccessToken()) || accessToken;
            if (!validToken) {
                showFeedback("Session Expired", "Please re-connect your Google Drive account.", "ERROR");
                return;
            }

            const fileId = selectedCloudBackupFileId || (await findExistingBackup(validToken));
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
                setSelectedCloudBackupFileId(null);
            }
        }
    };

    const handleCloudDelete = async () => {
        if (!accessToken) return connectGoogleDrive();
        Alert.alert("Delete Backup", "Are you sure you want to delete your cloud backup from Google Drive?", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: async () => {
                setLoadingMessage("Deleting Backup...");
                
                const validToken = (await getValidGoogleAccessToken()) || accessToken;
                if (!validToken) {
                    showFeedback("Session Expired", "Please re-connect your Google Drive account.", "ERROR");
                    return;
                }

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

    const openPurgeCashDialog = async () => {
        setShowPurgeCashDialog(true);
        setIsLoadingCashSummary(true);
        setPurgeCashRollbackOthers(true);
        setPurgeCashDeleteAccounts(false);
        try {
            const summary = await getAccountsByTypeSummary('CASH');
            if (isMounted.current) {
                setPurgeCashSummary(summary);
                setIsLoadingCashSummary(false);
            }
        } catch (e) {
            if (isMounted.current) setIsLoadingCashSummary(false);
        }
    };

    const executePurgeCash = async () => {
        setIsPurgingCash(true);
        try {
            const res = await purgeAccountsByType('CASH', purgeCashDeleteAccounts, purgeCashRollbackOthers);
            if (purgeCashDeleteAccounts && purgeCashSummary) {
                const savedOrder = await AsyncStorage.getItem('@account_order');
                if (savedOrder) {
                    const deletedIds = purgeCashSummary.accounts.map(a => a.id);
                    const orderedIds: number[] = JSON.parse(savedOrder);
                    const newOrder = orderedIds.filter(id => !deletedIds.includes(id));
                    await AsyncStorage.setItem('@account_order', JSON.stringify(newOrder));
                }
            }
            setShowPurgeCashDialog(false);
            showFeedback("Success", `Purged ${res.deletedTransactionsCount} cash transaction(s) across ${res.affectedAccountsCount} cash account(s).${purgeCashRollbackOthers ? ' Connected account balances were rolled back.' : ''}`, "SUCCESS");
        } catch (e: any) {
            showFeedback("Error", e.message || "Failed to purge cash accounts.", "ERROR");
        } finally {
            if (isMounted.current) setIsPurgingCash(false);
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
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff' }]}>
                                <MaterialCommunityIcons name="palette-outline" size={24} color={colors.primary} />
                            </View>
                        </View>
                    )}
                    right={props => (
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <View style={[styles.themePill, themeMode === 'LIGHT' && { backgroundColor: isDark ? colors.surfaceVariant : '#e8f5e9' }]}>
                                <Text style={[styles.themePillText, themeMode === 'LIGHT' && { color: colors.success }]}>
                                    {themeMode === 'LIGHT' ? 'Light' : themeMode === 'DARK' ? 'Dark' : 'System'}
                                </Text>
                            </View>
                            <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />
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
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#e8eaf6' }]}>
                                <MaterialCommunityIcons name="scale-balance" size={24} color={colors.primary} />
                            </View>
                        </View>
                    )}
                    right={props => <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />}
                    onPress={() => setShowBalanceModeDialog(true)}
                />
                <Divider style={styles.divider} />
                <List.Item
                    title="Timezone"
                    description={
                        TIMEZONE_OPTIONS.find(t => t.value === selectedTimezone)?.label || 'India Standard Time (IST)'
                    }
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#e0f2fe' }]}>
                                <MaterialCommunityIcons name="clock-outline" size={24} color={isDark ? '#38bdf8' : '#0284c7'} />
                            </View>
                        </View>
                    )}
                    right={props => (
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <View style={[styles.themePill, { backgroundColor: isDark ? colors.surfaceVariant : '#e0f2fe' }]}>
                                <Text style={[styles.themePillText, { color: isDark ? '#38bdf8' : '#0369a1' }]}>
                                    {TIMEZONE_OPTIONS.find(t => t.value === selectedTimezone)?.offset || 'UTC+05:30'}
                                </Text>
                            </View>
                            <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />
                        </View>
                    )}
                    onPress={() => setShowTimezoneDialog(true)}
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
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff' }]}>
                                <MaterialCommunityIcons name="face-recognition" size={24} color={colors.primary} />
                            </View>
                        </View>
                    )}
                    right={() => <Switch value={appLockEnabled} onValueChange={handleAppLockToggle} color={colors.primary} style={{ alignSelf: 'center' }} />}
                />
                
                {appLockEnabled && <Divider style={styles.divider} />}
                {appLockEnabled && (
                    <List.Item
                        title="Change App PIN"
                        description="Update your 6-digit fallback code"
                        titleStyle={styles.listTitle}
                        left={props => (
                            <View style={props.style}>
                                <View style={[styles.iconBox, { backgroundColor: colors.surfaceVariant }]}>
                                    <MaterialCommunityIcons name="dialpad" size={24} color={colors.textSecondary} />
                                </View>
                            </View>
                        )}
                        right={props => <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />}
                        onPress={() => setShowChangePinDialog(true)}
                    />
                )}
                
                <Divider style={{ height: 4, backgroundColor: isDark ? colors.surfaceVariant : '#f8f9fa' }} />
                
                <View style={styles.authRow}>
                    <View style={styles.authLeftPropsStyle}>
                        <View style={[styles.iconBox, { backgroundColor: accessToken ? (isDark ? colors.successLight : '#e8f5e9') : colors.surfaceVariant }]}>
                            <MaterialCommunityIcons name="google-drive" size={24} color={accessToken ? colors.success : colors.textMuted} />
                        </View>
                    </View>
                    <View style={{ flex: 1, paddingLeft: 8 }}>
                        <Text style={styles.listTitle}>Google Drive Sync</Text>
                        <Text style={{ fontSize: 13, color: colors.textSecondary, marginTop: 2 }}>
                            {accessToken ? `Linked to ${userEmail || 'Google Drive'}` : "Not linked"}
                        </Text>
                    </View>
                    
                    {accessToken ? (
                        <Button mode="text" compact onPress={disconnectGoogleDrive} textColor={colors.error}>Change</Button>
                    ) : (
                        <Button mode="contained" buttonColor={colors.primary} compact onPress={connectGoogleDrive} style={{ borderRadius: 8, marginRight: 8 }}>Connect</Button>
                    )}
                </View>
                
                {accessToken && (
                    <View>
                        <Divider style={styles.divider} />
                        <List.Item
                            title="Automatic Cloud Backup"
                            description={
                                autoBackupConfig.enabled 
                                    ? `Every ${autoBackupConfig.frequencyDays}d • Retain ${autoBackupConfig.retentionDays}d`
                                    : 'Automate encrypted backups to Drive'
                            }
                            titleStyle={styles.listTitle}
                            left={props => (
                                <View style={props.style}>
                                    <View style={[styles.iconBox, { backgroundColor: autoBackupConfig.enabled ? (isDark ? colors.successLight : '#e8f5e9') : colors.surfaceVariant }]}>
                                        <MaterialCommunityIcons 
                                            name="cloud-sync-outline" 
                                            size={24} 
                                            color={autoBackupConfig.enabled ? colors.success : colors.textMuted} 
                                        />
                                    </View>
                                </View>
                            )}
                            right={() => (
                                <Switch 
                                    value={autoBackupConfig.enabled} 
                                    onValueChange={handleToggleAutoBackup} 
                                    color={colors.success} 
                                    disabled={isUpdatingAutoBackup}
                                    style={{ alignSelf: 'center' }} 
                                />
                            )}
                        />

                        {autoBackupConfig.enabled && (
                            <View style={styles.autoBackupSubContainer}>
                                <TouchableOpacity 
                                    style={styles.autoBackupSubRow} 
                                    onPress={() => setShowAutoBackupFreqDialog(true)}
                                    activeOpacity={0.7}
                                >
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.subRowTitle}>Backup Frequency</Text>
                                        <Text style={styles.subRowSubtitle}>
                                            {autoBackupConfig.frequencyDays === 1 ? 'Every day (Daily)' : `Every ${autoBackupConfig.frequencyDays} days`}
                                        </Text>
                                    </View>
                                    <View style={styles.badgePill}>
                                        <Text style={styles.badgePillText}>{autoBackupConfig.frequencyDays}d</Text>
                                        <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textMuted} />
                                    </View>
                                </TouchableOpacity>

                                <Divider style={{ marginVertical: 6, backgroundColor: colors.divider }} />

                                <TouchableOpacity 
                                    style={styles.autoBackupSubRow} 
                                    onPress={() => {
                                        setCustomRetentionInput(String(autoBackupConfig.retentionDays));
                                        setShowAutoBackupRetentionDialog(true);
                                    }}
                                    activeOpacity={0.7}
                                >
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.subRowTitle}>Backup Retention</Text>
                                        <Text style={styles.subRowSubtitle}>
                                            Delete older than {autoBackupConfig.retentionDays} days (keeps min. 2)
                                        </Text>
                                    </View>
                                    <View style={styles.badgePill}>
                                        <Text style={styles.badgePillText}>{autoBackupConfig.retentionDays}d</Text>
                                        <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textMuted} />
                                    </View>
                                </TouchableOpacity>

                                <Divider style={{ marginVertical: 6, backgroundColor: colors.divider }} />

                                <TouchableOpacity 
                                    style={styles.autoBackupSubRow} 
                                    onPress={() => {
                                        setAutoBackupPasswordInput('');
                                        setAutoBackupConfirmPasswordInput('');
                                        setShowAutoBackupPasswordDialog(true);
                                    }}
                                    activeOpacity={0.7}
                                >
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.subRowTitle}>Auto-Backup Password</Text>
                                        <Text style={styles.subRowSubtitle}>
                                            {autoBackupConfig.hasPassword ? 'Encryption key configured securely' : 'Tap to set encryption password'}
                                        </Text>
                                    </View>
                                    <View style={styles.badgePill}>
                                        <MaterialCommunityIcons 
                                            name={autoBackupConfig.hasPassword ? "shield-check" : "shield-alert"} 
                                            size={16} 
                                            color={autoBackupConfig.hasPassword ? colors.success : "#f57c00"} 
                                            style={{ marginRight: 4 }} 
                                        />
                                        <Text style={[styles.badgePillText, { color: autoBackupConfig.hasPassword ? colors.success : "#f57c00" }]}>
                                            {autoBackupConfig.hasPassword ? 'Set' : 'Missing'}
                                        </Text>
                                        <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textMuted} />
                                    </View>
                                </TouchableOpacity>

                                <Divider style={{ marginVertical: 6, backgroundColor: colors.divider }} />

                                <View style={styles.backupStatusCard}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                        <View style={{ flex: 1, paddingRight: 8 }}>
                                            <Text style={styles.statusLabel}>Last Auto-Backup:</Text>
                                            <Text style={styles.statusValue}>{formatLastBackup(autoBackupConfig.lastBackupTimestamp)}</Text>
                                            {autoBackupConfig.lastStatus === 'FAILED' && autoBackupConfig.lastMessage && (
                                                <Text style={styles.statusErrorText} numberOfLines={2}>
                                                    ⚠️ {autoBackupConfig.lastMessage}
                                                </Text>
                                            )}
                                        </View>
                                        <Button
                                            mode="outlined"
                                            compact
                                            onPress={handleRunAutoBackupNow}
                                            loading={isPerformingManualAutoBackup}
                                            disabled={isPerformingManualAutoBackup}
                                            style={{ borderRadius: 8, borderColor: colors.success }}
                                            textColor={colors.success}
                                        >
                                            Back Up Now
                                        </Button>
                                    </View>
                                </View>
                            </View>
                        )}
                    </View>
                )}
                
                <Divider style={{ height: 4, backgroundColor: isDark ? colors.surfaceVariant : '#f8f9fa' }} />

                <List.Accordion
                    title="Backup & Restore Options"
                    titleStyle={{ fontWeight: '600', color: colors.text, fontSize: 14 }}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#e3f2fd' }]}>
                                <MaterialCommunityIcons name="cloud-sync" size={24} color={colors.primary} />
                            </View>
                        </View>
                    )}
                    style={{ backgroundColor: colors.card, borderRadius: 20 }}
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
                        onPress={handleOpenCloudRestore} 
                    />
                    <Divider style={{ marginLeft: 64, backgroundColor: colors.divider }} />
                    <List.Item 
                        title="Export Local File (.enc)" 
                        titleStyle={styles.dropdownTitle}
                        left={props => <List.Icon {...props} icon="database-export" color={colors.primary} />}
                        onPress={() => setShowManualExportDialog(true)} 
                    />
                    <List.Item 
                        title="Restore Local File" 
                        titleStyle={styles.dropdownTitle}
                        left={props => <List.Icon {...props} icon="database-import" color={colors.success} />}
                        onPress={handleSelectManualBackupFile} 
                    />
                    
                    {accessToken && <Divider style={{ marginLeft: 64, backgroundColor: colors.divider }} />}
                    {accessToken && (
                        <List.Item 
                            title="Delete Cloud Backup" 
                            titleStyle={[styles.dropdownTitle, { color: colors.error }]}
                            left={props => <List.Icon {...props} icon="cloud-off-outline" color={colors.error} />}
                            onPress={handleCloudDelete} 
                        />
                    )}
                </List.Accordion>
            </Card>


            <View style={styles.subHeaderArea}>
                <Text style={[styles.subHeaderText, { color: colors.error }]}>Danger Zone</Text>
            </View>
            
            <Card style={[styles.card, { borderColor: isDark ? '#7f1d1d' : '#ffebee', borderWidth: 1 }]}>
                <List.Item
                    title="Purge Cash Accounts Data"
                    description="Delete all cash transactions and data with rollback options."
                    descriptionStyle={{ color: colors.textSecondary }}
                    titleStyle={[styles.listTitle, { color: isDark ? '#fb923c' : '#e65100' }]}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? 'rgba(230, 81, 0, 0.15)' : '#fff3e0' }]}>
                                <MaterialCommunityIcons name="cash-remove" size={24} color={isDark ? '#fb923c' : '#e65100'} />
                            </View>
                        </View>
                    )}
                    right={props => <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />}
                    onPress={openPurgeCashDialog}
                />
                <Divider style={{ marginLeft: 64, backgroundColor: colors.divider }} />
                <List.Item
                    title="Hard Reset Database"
                    description="Permanently delete all accounts & transactions."
                    descriptionStyle={{ color: colors.textSecondary }}
                    titleStyle={[styles.listTitle, { color: colors.error }]}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? 'rgba(255, 59, 48, 0.15)' : '#ffebee' }]}>
                                <MaterialCommunityIcons name="delete-alert" size={24} color={colors.error} />
                            </View>
                        </View>
                    )}
                    right={props => <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />}
                    onPress={() => setShowResetDialog(true)}
                />
            </Card>

            <View style={{ height: 60 }} />

            <Portal>
                <Dialog visible={!!loadingMessage} dismissable={false} style={styles.loadingDialog}>
                    <Dialog.Content style={styles.loadingContent}>
                        <ActivityIndicator size="large" color={colors.primary} style={{ marginRight: 20 }} />
                        <Text variant="bodyLarge" style={{ flexShrink: 1, color: colors.text }}>{loadingMessage}</Text>
                    </Dialog.Content>
                </Dialog>

                <Dialog visible={feedback.visible} onDismiss={() => setFeedback({ ...feedback, visible: false })} style={{ backgroundColor: colors.surface, borderRadius: 20 }}>
                    <Dialog.Content style={styles.feedbackContent}>
                        <MaterialCommunityIcons 
                            name={feedback.type === 'SUCCESS' ? 'check-circle' : feedback.type === 'ERROR' ? 'alert-circle' : 'information'} 
                            size={48} 
                            color={feedback.type === 'SUCCESS' ? colors.success : feedback.type === 'ERROR' ? colors.error : colors.primary} 
                            style={{ marginBottom: 16 }}
                        />
                        <Text variant="titleMedium" style={styles.feedbackTitle}>{feedback.title}</Text>
                        <Text variant="bodyMedium" style={styles.feedbackMessage}>{feedback.message}</Text>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setFeedback({ ...feedback, visible: false })} textColor={colors.primary}>Close</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* EXPORT / RESTORE DIALOGS */}
                <Dialog visible={showCloudExportDialog} onDismiss={() => { setShowCloudExportDialog(false); setExportPassword(''); setConfirmExportPassword(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Secure Cloud Upload</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: colors.textSecondary }}>Create an encryption password to secure your backup in the cloud.</Text>
                        <PaperInput 
                            label="Encryption Password" 
                            value={exportPassword} 
                            onChangeText={setExportPassword} 
                            secureTextEntry 
                            mode="outlined" 
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary} 
                            style={{ marginBottom: 12, backgroundColor: colors.surfaceVariant }} 
                        />
                        <PaperInput 
                            label="Confirm Password" 
                            value={confirmExportPassword} 
                            onChangeText={setConfirmExportPassword} 
                            secureTextEntry 
                            mode="outlined" 
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary} 
                            style={{ backgroundColor: colors.surfaceVariant }} 
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowCloudExportDialog(false); setExportPassword(''); setConfirmExportPassword(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} style={{ borderRadius: 8 }} onPress={executeCloudExport} disabled={!exportPassword || exportPassword !== confirmExportPassword}>Encrypt & Sync</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showCloudRestoreDialog} onDismiss={() => { setShowCloudRestoreDialog(false); setRestorePassword(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Restore from Cloud</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: colors.textSecondary }}>Enter the password you used to encrypt your Google Drive backup.</Text>
                        <PaperInput 
                            label="Decryption Password" 
                            value={restorePassword} 
                            onChangeText={setRestorePassword} 
                            secureTextEntry 
                            mode="outlined" 
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary} 
                            style={{ backgroundColor: colors.surfaceVariant }} 
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowCloudRestoreDialog(false); setRestorePassword(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} style={{ borderRadius: 8 }} onPress={executeCloudRestore}>Decrypt</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showManualExportDialog} onDismiss={() => { setShowManualExportDialog(false); setExportPassword(''); setConfirmExportPassword(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Manual Export</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: colors.textSecondary }}>Create a password to encrypt this local file securely.</Text>
                        <PaperInput 
                            label="Encryption Password" 
                            value={exportPassword} 
                            onChangeText={setExportPassword} 
                            secureTextEntry 
                            mode="outlined" 
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary} 
                            style={{ marginBottom: 12, backgroundColor: colors.surfaceVariant }} 
                        />
                        <PaperInput 
                            label="Confirm Password" 
                            value={confirmExportPassword} 
                            onChangeText={setConfirmExportPassword} 
                            secureTextEntry 
                            mode="outlined" 
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary} 
                            style={{ backgroundColor: colors.surfaceVariant }} 
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowManualExportDialog(false); setExportPassword(''); setConfirmExportPassword(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} style={{ borderRadius: 8 }} onPress={executeManualExport} disabled={!exportPassword || exportPassword !== confirmExportPassword}>Encrypt & Save</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showManualRestoreDialog} onDismiss={() => { setShowManualRestoreDialog(false); setSelectedBackupUri(null); setRestorePassword(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Manual Restore</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: colors.textSecondary }}>Enter the password you used to encrypt this backup file.</Text>
                        <PaperInput 
                            label="Decryption Password" 
                            value={restorePassword} 
                            onChangeText={setRestorePassword} 
                            secureTextEntry 
                            mode="outlined" 
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary} 
                            style={{ backgroundColor: colors.surfaceVariant }} 
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowManualRestoreDialog(false); setSelectedBackupUri(null); setRestorePassword(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} style={{ borderRadius: 8 }} onPress={executeManualRestore}>Decrypt & Restore</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showResetDialog} onDismiss={() => { setShowResetDialog(false); setResetConfirmText(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={{ color: colors.error, fontWeight: 'bold' }}>Factory Reset</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, fontWeight: 'bold', color: colors.text }}>Are you absolutely sure? This will wipe all data permanently.</Text>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: colors.textSecondary }}>Type <Text style={{fontWeight: 'bold', color: colors.error}}>confirm</Text> below to proceed.</Text>
                        <PaperInput 
                            label="Type 'confirm'" 
                            value={resetConfirmText} 
                            onChangeText={setResetConfirmText} 
                            mode="outlined" 
                            autoCapitalize="none" 
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.error} 
                            style={{ backgroundColor: colors.surfaceVariant }} 
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowResetDialog(false); setResetConfirmText(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.error} textColor="#fff" style={{ borderRadius: 8 }} onPress={executeHardReset} disabled={resetConfirmText.trim().toLowerCase() !== 'confirm'}>Wipe Everything</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* PURGE CASH DIALOG */}
                <Dialog visible={showPurgeCashDialog} onDismiss={() => !isPurgingCash && setShowPurgeCashDialog(false)} style={styles.inputDialog}>
                    <Dialog.Title style={[styles.dialogTitleText, { color: isDark ? '#fb923c' : '#e65100' }]}>Purge All Cash Data</Dialog.Title>
                    <Dialog.Content>
                        {isLoadingCashSummary ? (
                            <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                                <ActivityIndicator size="small" color={isDark ? '#fb923c' : '#e65100'} />
                                <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 8 }}>Scanning cash accounts...</Text>
                            </View>
                        ) : purgeCashSummary && purgeCashSummary.accounts.length === 0 ? (
                            <View style={{ paddingVertical: 12, alignItems: 'center' }}>
                                <MaterialCommunityIcons name="information-outline" size={32} color={colors.textMuted} style={{ marginBottom: 8 }} />
                                <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>No Cash accounts found in your database.</Text>
                            </View>
                        ) : (
                            <View>
                                <View style={{ backgroundColor: colors.surfaceVariant, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, marginBottom: 12 }}>
                                    <Text style={{ fontSize: 13, color: colors.textSecondary, marginBottom: 4 }}>
                                        <Text style={{ fontWeight: '700', color: colors.text }}>{purgeCashSummary?.accounts.length}</Text> Cash account(s): {purgeCashSummary?.accounts.map(a => a.name).join(', ')}
                                    </Text>
                                    <Text style={{ fontSize: 13, color: colors.textSecondary, marginBottom: 4 }}>
                                        <Text style={{ fontWeight: '700', color: colors.text }}>{purgeCashSummary?.totalTransactions}</Text> cash transaction(s) to be permanently deleted
                                    </Text>
                                    {(purgeCashSummary?.externalTransferCount ?? 0) > 0 && (
                                        <Text style={{ fontSize: 13, color: isDark ? '#818cf8' : '#6366f1' }}>
                                            <Text style={{ fontWeight: '700' }}>{purgeCashSummary?.externalTransferCount}</Text> transfer(s) connected with {purgeCashSummary?.externalAccountNames.join(', ')}
                                        </Text>
                                    )}
                                </View>

                                {(purgeCashSummary?.externalTransferCount ?? 0) > 0 && (
                                    <View style={{ backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#f0f4ff', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: isDark ? 'rgba(99, 102, 241, 0.3)' : '#d0dcff', marginBottom: 12 }}>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <View style={{ flex: 1, paddingRight: 8 }}>
                                                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 2 }}>Rollback Connected Accounts</Text>
                                                <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                                    {purgeCashRollbackOthers ? 'Restores transferred funds to Bank/other accounts.' : 'Leaves other accounts unchanged.'}
                                                </Text>
                                            </View>
                                            <Switch value={purgeCashRollbackOthers} onValueChange={setPurgeCashRollbackOthers} color={colors.primary} disabled={isPurgingCash} />
                                        </View>
                                    </View>
                                )}

                                <View style={{ backgroundColor: isDark ? 'rgba(230, 81, 0, 0.15)' : '#fff3e0', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: isDark ? 'rgba(230, 81, 0, 0.3)' : '#ffe0b2' }}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <View style={{ flex: 1, paddingRight: 8 }}>
                                            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 2 }}>Delete Cash Accounts</Text>
                                            <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                                {purgeCashDeleteAccounts ? 'Completely deletes cash accounts from app.' : 'Keeps cash accounts, sets balance to ₹0, clears transactions.'}
                                            </Text>
                                        </View>
                                        <Switch value={purgeCashDeleteAccounts} onValueChange={setPurgeCashDeleteAccounts} color={isDark ? '#fb923c' : '#e65100'} disabled={isPurgingCash} />
                                    </View>
                                </View>
                            </View>
                        )}
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowPurgeCashDialog(false)} disabled={isPurgingCash} textColor={colors.textSecondary}>Cancel</Button>
                        {purgeCashSummary && purgeCashSummary.accounts.length > 0 && (
                            <Button mode="contained" buttonColor={isDark ? '#ea580c' : '#e65100'} textColor="#fff" style={{ borderRadius: 8 }} onPress={executePurgeCash} loading={isPurgingCash} disabled={isPurgingCash || isLoadingCashSummary}>Purge Cash Data</Button>
                        )}
                    </Dialog.Actions>
                </Dialog>
                
                {/* PIN DIALOGS */}
                <Dialog visible={showPinSetupDialog} onDismiss={() => { setShowPinSetupDialog(false); setSetupPin(''); setConfirmSetupPin(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Set App Lock PIN</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: colors.textSecondary }}>Set a 6-digit fallback PIN. This will be used if your fingerprint or face scan fails.</Text>
                        <PaperInput 
                            label="6-Digit PIN" 
                            value={setupPin} 
                            onChangeText={(text) => setSetupPin(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad" 
                            secureTextEntry 
                            mode="outlined" 
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary} 
                            style={{ marginBottom: 12, backgroundColor: colors.surfaceVariant }}
                        />
                        <PaperInput 
                            label="Confirm 6-Digit PIN" 
                            value={confirmSetupPin} 
                            onChangeText={(text) => setConfirmSetupPin(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad" 
                            secureTextEntry 
                            mode="outlined" 
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary}
                            style={{ backgroundColor: colors.surfaceVariant }}
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowPinSetupDialog(false); setSetupPin(''); setConfirmSetupPin(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} style={{ borderRadius: 8 }} onPress={confirmPinSetup} disabled={setupPin.length !== 6 || setupPin !== confirmSetupPin}>Enable Lock</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showChangePinDialog} onDismiss={() => { setShowChangePinDialog(false); setOldPinEntry(''); setNewPinEntry(''); setConfirmNewPinEntry(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Change App PIN</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, color: colors.textSecondary }}>Enter your current PIN to verify your identity.</Text>
                        <PaperInput 
                            label="Current PIN" 
                            value={oldPinEntry} 
                            onChangeText={(text) => setOldPinEntry(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad" 
                            secureTextEntry 
                            mode="outlined" 
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary}
                            style={{ marginBottom: 16, backgroundColor: colors.surfaceVariant }} 
                        />
                        <Text variant="bodyMedium" style={{ marginBottom: 12, color: colors.textSecondary }}>Enter your new 6-digit PIN.</Text>
                        <PaperInput 
                            label="New 6-Digit PIN" 
                            value={newPinEntry} 
                            onChangeText={(text) => setNewPinEntry(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad" 
                            secureTextEntry 
                            mode="outlined" 
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary} 
                            style={{ marginBottom: 12, backgroundColor: colors.surfaceVariant }}
                        />
                        <PaperInput 
                            label="Confirm New 6-Digit PIN" 
                            value={confirmNewPinEntry} 
                            onChangeText={(text) => setConfirmNewPinEntry(text.replace(/[^0-9]/g, '').slice(0, 6))} 
                            keyboardType="number-pad" 
                            secureTextEntry 
                            mode="outlined" 
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary}
                            style={{ backgroundColor: colors.surfaceVariant }}
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowChangePinDialog(false); setOldPinEntry(''); setNewPinEntry(''); setConfirmNewPinEntry(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} style={{ borderRadius: 8 }} onPress={executePinChange} disabled={oldPinEntry.length !== 6 || newPinEntry.length !== 6 || newPinEntry !== confirmNewPinEntry}>Update PIN</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* THEME PREFERENCE DIALOG */}
                <Dialog visible={showThemeDialog} onDismiss={() => setShowThemeDialog(false)} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Select App Theme</Dialog.Title>
                    <Dialog.Content>
                        <RadioButton.Group onValueChange={(val) => handleThemeChange(val as any)} value={themeMode}>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleThemeChange('LIGHT')} style={styles.radioRow}>
                                <RadioButton.Item label="Light Theme" value="LIGHT" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color={colors.primary} />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleThemeChange('DARK')} style={styles.radioRow}>
                                <RadioButton.Item label="Dark Theme" value="DARK" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color={colors.primary} />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleThemeChange('SYSTEM')} style={styles.radioRow}>
                                <RadioButton.Item label="System Default" value="SYSTEM" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color={colors.primary} />
                            </TouchableOpacity>
                        </RadioButton.Group>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowThemeDialog(false)} textColor={colors.textSecondary}>Cancel</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* TRANSACTION BALANCE SUBTEXT DIALOG */}
                <Dialog visible={showBalanceModeDialog} onDismiss={() => setShowBalanceModeDialog(false)} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Transaction Balance Subtext</Dialog.Title>
                    <Dialog.Content>
                        <RadioButton.Group onValueChange={(val) => handleBalanceModeSettingChange(val as any)} value={balanceMode}>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleBalanceModeSettingChange('ACCOUNT')} style={styles.radioRow}>
                                <RadioButton.Item label="Affected Account (e.g. HDFC: ₹12,500)" value="ACCOUNT" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color={colors.primary} />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleBalanceModeSettingChange('TOTAL')} style={styles.radioRow}>
                                <RadioButton.Item label="Liquid Total (e.g. Total: ₹45,200)" value="TOTAL" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color={colors.primary} />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleBalanceModeSettingChange('TYPE_TOTAL')} style={styles.radioRow}>
                                <RadioButton.Item label="Bank / Cash Total (e.g. Bank: ₹38,000)" value="TYPE_TOTAL" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color={colors.primary} />
                            </TouchableOpacity>
                        </RadioButton.Group>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowBalanceModeDialog(false)} textColor={colors.textSecondary}>Cancel</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* TIMEZONE SELECTION DIALOG */}
                <Dialog visible={showTimezoneDialog} onDismiss={() => setShowTimezoneDialog(false)} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Select Timezone</Dialog.Title>
                    <Dialog.ScrollArea style={{ maxHeight: 350, paddingHorizontal: 0 }}>
                        <ScrollView>
                            <RadioButton.Group onValueChange={(val) => handleTimezoneChange(val)} value={selectedTimezone}>
                                {TIMEZONE_OPTIONS.map((opt) => (
                                    <TouchableOpacity key={opt.value} activeOpacity={0.7} onPress={() => handleTimezoneChange(opt.value)} style={styles.radioRow}>
                                        <RadioButton.Item 
                                            label={`${opt.label} (${opt.offset})`} 
                                            value={opt.value} 
                                            mode="android" 
                                            position="leading" 
                                            labelStyle={styles.radioLabel} 
                                            style={{ paddingVertical: 4 }} 
                                            color={colors.primary} 
                                        />
                                    </TouchableOpacity>
                                ))}
                            </RadioButton.Group>
                        </ScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setShowTimezoneDialog(false)} textColor={colors.textSecondary}>Cancel</Button>
                    </Dialog.Actions>
                </Dialog>
                {/* AUTO-BACKUP FREQUENCY DIALOG (1 - 7 Days) */}
                <Dialog visible={showAutoBackupFreqDialog} onDismiss={() => setShowAutoBackupFreqDialog(false)} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Auto-Backup Frequency</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, color: colors.textSecondary }}>
                            Choose how often CleverCash should automatically back up your data to Google Drive (1 to 7 days):
                        </Text>
                        <RadioButton.Group
                            onValueChange={(val) => handleSaveFrequency(parseInt(val, 10))}
                            value={String(autoBackupConfig.frequencyDays)}
                        >
                            {[
                                { days: 1, label: 'Every 1 Day (Daily - Recommended)' },
                                { days: 2, label: 'Every 2 Days' },
                                { days: 3, label: 'Every 3 Days' },
                                { days: 4, label: 'Every 4 Days' },
                                { days: 5, label: 'Every 5 Days' },
                                { days: 6, label: 'Every 6 Days' },
                                { days: 7, label: 'Every 7 Days (Weekly)' },
                            ].map(opt => (
                                <TouchableOpacity
                                    key={opt.days}
                                    activeOpacity={0.7}
                                    onPress={() => handleSaveFrequency(opt.days)}
                                    style={styles.radioRow}
                                >
                                    <RadioButton.Item
                                        label={opt.label}
                                        value={String(opt.days)}
                                        mode="android"
                                        position="leading"
                                        labelStyle={styles.radioLabel}
                                        style={{ paddingVertical: 4 }}
                                        color={colors.success}
                                    />
                                </TouchableOpacity>
                            ))}
                        </RadioButton.Group>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowAutoBackupFreqDialog(false)} textColor={colors.textSecondary}>Cancel</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* AUTO-BACKUP RETENTION DIALOG */}
                <Dialog visible={showAutoBackupRetentionDialog} onDismiss={() => setShowAutoBackupRetentionDialog(false)} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Backup Retention Policy</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 10, color: colors.textSecondary }}>
                            Choose how many days of backups to keep. Backups older than this period are deleted permanently.
                        </Text>
                        <View style={{ backgroundColor: isDark ? colors.successLight : '#e8f5e9', padding: 10, borderRadius: 8, marginBottom: 14 }}>
                            <Text style={{ fontSize: 12, color: colors.success, fontWeight: '600', lineHeight: 16 }}>
                                🛡️ Safeguard: At least 2 newest backups are always kept in your Google Drive, even if they are older than the retention period.
                            </Text>
                        </View>
                        <Text variant="labelLarge" style={{ marginBottom: 8, color: colors.text }}>Presets:</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
                            {[3, 7, 14, 30].map(d => (
                                <TouchableOpacity
                                    key={d}
                                    style={[
                                        styles.retentionPresetPill,
                                        customRetentionInput === String(d) && styles.retentionPresetPillActive
                                    ]}
                                    onPress={() => setCustomRetentionInput(String(d))}
                                >
                                    <Text style={[
                                        styles.retentionPresetText,
                                        customRetentionInput === String(d) && styles.retentionPresetTextActive
                                    ]}>
                                        {d} Days{d === 7 ? ' (Default)' : ''}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                        <PaperInput
                            label="Custom Retention (Days)"
                            value={customRetentionInput}
                            onChangeText={text => setCustomRetentionInput(text.replace(/[^0-9]/g, ''))}
                            keyboardType="number-pad"
                            mode="outlined"
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.success}
                            style={{ backgroundColor: colors.surfaceVariant }}
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowAutoBackupRetentionDialog(false)} textColor={colors.textSecondary}>Cancel</Button>
                        <Button
                            mode="contained"
                            buttonColor={colors.success}
                            textColor={colors.onPrimary}
                            style={{ borderRadius: 8 }}
                            onPress={() => {
                                const days = parseInt(customRetentionInput, 10);
                                if (isNaN(days) || days < 1) {
                                    Alert.alert("Invalid Input", "Please enter a valid number of days (at least 1).");
                                    return;
                                }
                                handleSaveRetention(days);
                            }}
                        >
                            Save
                        </Button>
                    </Dialog.Actions>
                </Dialog>

                {/* AUTO-BACKUP PASSWORD DIALOG */}
                <Dialog visible={showAutoBackupPasswordDialog} onDismiss={() => { setShowAutoBackupPasswordDialog(false); setAutoBackupPasswordInput(''); setAutoBackupConfirmPasswordInput(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Auto-Backup Password</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, color: colors.textSecondary }}>
                            {"Set a master password to encrypt your automated Google Drive backups. This key is stored securely in your device's hardware keychain."}
                        </Text>
                        <PaperInput
                            label="Encryption Password (min 4 chars)"
                            value={autoBackupPasswordInput}
                            onChangeText={setAutoBackupPasswordInput}
                            secureTextEntry
                            mode="outlined"
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.success}
                            style={{ marginBottom: 12, backgroundColor: colors.surfaceVariant }}
                        />
                        <PaperInput
                            label="Confirm Password"
                            value={autoBackupConfirmPasswordInput}
                            onChangeText={setAutoBackupConfirmPasswordInput}
                            secureTextEntry
                            mode="outlined"
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.success}
                            style={{ backgroundColor: colors.surfaceVariant }}
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowAutoBackupPasswordDialog(false); setAutoBackupPasswordInput(''); setAutoBackupConfirmPasswordInput(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button
                            mode="contained"
                            buttonColor={colors.success}
                            textColor={colors.onPrimary}
                            style={{ borderRadius: 8 }}
                            onPress={handleSaveAutoBackupPassword}
                            disabled={!autoBackupPasswordInput || autoBackupPasswordInput.length < 4 || autoBackupPasswordInput !== autoBackupConfirmPasswordInput}
                        >
                            Save Key
                        </Button>
                    </Dialog.Actions>
                </Dialog>

                {/* SELECT CLOUD BACKUP DIALOG */}
                <Dialog visible={showSelectCloudBackupDialog} onDismiss={() => { setShowSelectCloudBackupDialog(false); setSelectedCloudBackupFileId(null); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Select Backup to Restore</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, color: colors.textSecondary }}>
                            Found {availableCloudBackups.length} backups in your Google Drive. Select which one to restore:
                        </Text>
                        <ScrollView style={{ maxHeight: 260 }}>
                            <RadioButton.Group
                                onValueChange={(val) => setSelectedCloudBackupFileId(val)}
                                value={selectedCloudBackupFileId || (availableCloudBackups[0]?.id ?? '')}
                            >
                                {availableCloudBackups.map((item, idx) => {
                                    const dateStr = item.createdTime ? new Date(item.createdTime).toLocaleString() : item.name;
                                    const sizeStr = formatBytes(item.size);
                                    const isSelected = (selectedCloudBackupFileId || availableCloudBackups[0]?.id) === item.id;
                                    return (
                                        <TouchableOpacity
                                            key={item.id}
                                            activeOpacity={0.7}
                                            onPress={() => setSelectedCloudBackupFileId(item.id)}
                                            style={[
                                                styles.backupOptionCard,
                                                isSelected && styles.backupOptionCardSelected
                                            ]}
                                        >
                                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                                <RadioButton.Item
                                                    label=""
                                                    value={item.id}
                                                    mode="android"
                                                    color={colors.success}
                                                    style={{ padding: 0, margin: 0, width: 36 }}
                                                />
                                                <View style={{ flex: 1, paddingLeft: 4 }}>
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                                        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                                                            {idx === 0 ? 'Latest Backup' : `Backup #${availableCloudBackups.length - idx}`}
                                                        </Text>
                                                        {sizeStr ? <Text style={{ fontSize: 11, color: colors.textMuted }}>{sizeStr}</Text> : null}
                                                    </View>
                                                    <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>{dateStr}</Text>
                                                    <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 1 }} numberOfLines={1}>{item.name}</Text>
                                                </View>
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })}
                            </RadioButton.Group>
                        </ScrollView>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowSelectCloudBackupDialog(false); setSelectedCloudBackupFileId(null); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button
                            mode="contained"
                            buttonColor={colors.success}
                            textColor={colors.onPrimary}
                            style={{ borderRadius: 8 }}
                            onPress={() => {
                                const chosenId = selectedCloudBackupFileId || availableCloudBackups[0]?.id;
                                if (!chosenId) return;
                                setSelectedCloudBackupFileId(chosenId);
                                setShowSelectCloudBackupDialog(false);
                                setRestorePassword('');
                                setShowCloudRestoreDialog(true);
                            }}
                        >
                            Proceed to Decrypt
                        </Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </ScrollView>
    );
}

const createSettingsStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    card: { marginHorizontal: 16, marginBottom: 8, backgroundColor: colors.card, borderRadius: 20, elevation: 1, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    
    subHeaderArea: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 },
    subHeaderText: { color: colors.textSecondary, fontWeight: 'bold', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1 },
    
    iconBox: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    
    listTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
    divider: { marginLeft: 72, backgroundColor: colors.divider },
    
    authRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingHorizontal: 8 },
    authLeftPropsStyle: { margin: 8, marginRight: 0, justifyContent: 'center' },

    dropdownTitle: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },

    loadingDialog: { backgroundColor: colors.surface, borderRadius: 20 },
    loadingContent: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
    
    feedbackContent: { alignItems: 'center', paddingVertical: 12 },
    feedbackTitle: { fontWeight: '900', marginBottom: 8, textAlign: 'center', color: colors.text },
    feedbackMessage: { textAlign: 'center', color: colors.textSecondary, lineHeight: 20 },

    inputDialog: { backgroundColor: colors.surface, borderRadius: 24 },
    dialogTitleText: { fontWeight: 'bold', color: colors.text },

    themePill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, backgroundColor: colors.chipBg, marginRight: 4 },
    themePillText: { fontSize: 12, fontWeight: '700', color: colors.chipText },
    radioRow: { marginVertical: 2 },
    radioLabel: { fontSize: 14, color: colors.text, fontWeight: '500', textAlign: 'left' },

    autoBackupSubContainer: {
        backgroundColor: isDark ? colors.surfaceVariant : '#f9fbe7',
        marginHorizontal: 12,
        marginBottom: 12,
        padding: 12,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: isDark ? colors.border : '#dce775',
    },
    autoBackupSubRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 6,
    },
    subRowTitle: {
        fontSize: 13,
        fontWeight: '700',
        color: isDark ? colors.success : '#2e7d32',
    },
    subRowSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 2,
    },
    badgePill: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.surface,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
    },
    badgePillText: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.text,
    },
    backupStatusCard: {
        backgroundColor: colors.surface,
        padding: 10,
        borderRadius: 10,
        marginTop: 4,
        borderWidth: 1,
        borderColor: colors.border,
    },
    statusLabel: {
        fontSize: 11,
        color: colors.textMuted,
        fontWeight: '600',
    },
    statusValue: {
        fontSize: 12,
        color: colors.text,
        fontWeight: '700',
        marginTop: 2,
    },
    statusErrorText: {
        fontSize: 11,
        color: colors.error,
        marginTop: 2,
    },
    retentionPresetPill: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 12,
        backgroundColor: colors.chipBg,
        borderWidth: 1,
        borderColor: colors.border,
    },
    retentionPresetPillActive: {
        backgroundColor: isDark ? colors.successLight : '#e8f5e9',
        borderColor: colors.success,
    },
    retentionPresetText: {
        fontSize: 12,
        fontWeight: '600',
        color: colors.textSecondary,
    },
    retentionPresetTextActive: {
        color: colors.success,
        fontWeight: '700',
    },
    backupOptionCard: {
        padding: 8,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: 8,
        backgroundColor: colors.surfaceVariant,
    },
    backupOptionCardSelected: {
        borderColor: colors.success,
        backgroundColor: isDark ? colors.successLight : '#f1f8e9',
    },
});