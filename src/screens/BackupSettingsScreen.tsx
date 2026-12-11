// src/screens/BackupSettingsScreen.tsx
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { StyleSheet, View, TouchableOpacity, Alert, ActivityIndicator, Platform, useWindowDimensions } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Text, Dialog, Portal, Button, TextInput as PaperInput, Divider, Checkbox, IconButton } from 'react-native-paper';
import { GlassSheenOverlay, NativeRadio, NativeSwitch, getGlassCardStyle } from '../components/ui';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { documentDirectory, readAsStringAsync, writeAsStringAsync, deleteAsync, EncodingType } from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';

import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { AppIcon3D } from '../components/AppIcon3D';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { showActionFeedback } from '../services/FeedbackToastService';
import { encryptBackup, decryptBackup } from '../database/security';
import { factoryResetDatabase, setupDefaultCategories } from '../database/services';
import { initializeDatabase } from '../database/db';
import { DeleteAccountDataDialog } from '../components/DeleteAccountDataDialog';
import { createBackupPayload, restoreBackupPayload } from '../services/BackupPayloadService';
import { 
    downloadBackupFromDrive, findExistingBackup, 
    deleteBackupFromDrive, listDriveBackups, DriveBackupFile,
    getDriveBackupEffectiveTimestamp,
    ensureGoogleConfigured, getValidGoogleAccessToken 
} from '../services/GoogleDriveService';
import { 
    getAutoBackupConfig, saveAutoBackupConfig, performAutoBackup, setBackupAfterTransaction,
    getAutoBackupPassword, syncLastBackupTimestampFromDrive, STORAGE_KEY_LAST_TIMESTAMP,
    AutoBackupConfig, DEFAULT_FREQUENCY_DAYS, DEFAULT_RETENTION_DAYS 
} from '../services/AutoBackupService';
import {
    syncScheduledPaymentNotifications,
    scheduleMonthlySalaryReminder,
} from '../services/NotificationService';
import { showProperErrorModal } from '../services/ErrorReporterService';

const ensureAbsoluteUri = (path: string) => {
    if (!path) return '';
    if (path.startsWith('file://') || path.startsWith('content://')) return path;
    const cleanPath = path.replace(/^[/\\]+/, '');
    return `file:///${cleanPath}`;
};

const formatLastBackup = (timestamp: number | null): string => {
    if (!timestamp) return 'Never';
    const date = new Date(timestamp);
    if (isNaN(date.getTime())) return 'Never';
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (isToday) return `Today at ${timeStr}`;
    const sameYear = date.getFullYear() === now.getFullYear();
    const dateStr = date.toLocaleDateString([], sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
    return `${dateStr} at ${timeStr}`;
};

const formatBytes = (bytesStr?: string): string => {
    if (!bytesStr) return '';
    const bytes = parseInt(bytesStr, 10);
    if (isNaN(bytes)) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

export default function BackupSettingsScreen() {
    const isMounted = useRef(true);
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { t } = useLanguage();
    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    const [accessToken, setAccessToken] = useState<string | null>(null);
    const [userEmail, setUserEmail] = useState<string | null>(null);
    const [isSyncingStatus, setIsSyncingStatus] = useState(true);
    const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
    const loadingMessageRef = useRef<string | null>(null);
    useEffect(() => {
        loadingMessageRef.current = loadingMessage;
    }, [loadingMessage]);
    const backupNowLockRef = useRef(false);

    const { isRunning: isConnectingDrive, run: runConnectDrive } = useAsyncAction({
        busyMessage: 'Connecting Google Drive...',
    });
    const { isRunning: isDisconnectingDrive, run: runDisconnectDrive } = useAsyncAction({
        busyMessage: 'Disconnecting Google Drive...',
    });
    const { run: runDeleteCloudFile } = useAsyncAction({
        busyMessage: 'Deleting cloud backup...',
    });

    // Feedback Dialog
    const [feedback, setFeedback] = useState<{ visible: boolean; title: string; message: string | React.ReactNode; type: 'SUCCESS' | 'ERROR' | 'INFO' }>({ visible: false, title: '', message: '', type: 'INFO' });

    const showFeedback = (title: string, message: string | React.ReactNode, type: 'SUCCESS' | 'ERROR' | 'INFO') => {
        if (!isMounted.current) return;
        setLoadingMessage(null); 
        setFeedback({ visible: true, title, message, type });
    };

    // Auto-backup configuration
    const [autoBackupConfig, setAutoBackupConfig] = useState<AutoBackupConfig>({
        enabled: false,
        backupAfterTransaction: false,
        frequencyDays: DEFAULT_FREQUENCY_DAYS,
        retentionDays: DEFAULT_RETENTION_DAYS,
        hasPassword: false,
        lastBackupTimestamp: null,
        lastStatus: null,
        lastMessage: null,
    });
    const [isUpdatingAutoBackup, setIsUpdatingAutoBackup] = useState(false);
    const [isPerformingManualAutoBackup, setIsPerformingManualAutoBackup] = useState(false);

    // Modals & Dialogs
    const [showCloudRestoreDialog, setShowCloudRestoreDialog] = useState(false);
    const [showManualExportDialog, setShowManualExportDialog] = useState(false);
    const [showManualRestoreDialog, setShowManualRestoreDialog] = useState(false);
    const [showAutoBackupFreqDialog, setShowAutoBackupFreqDialog] = useState(false);
    const [customFrequencyInput, setCustomFrequencyInput] = useState('7');
    const [showAutoBackupRetentionDialog, setShowAutoBackupRetentionDialog] = useState(false);
    const [customRetentionInput, setCustomRetentionInput] = useState('7');
    const [showAutoBackupPasswordDialog, setShowAutoBackupPasswordDialog] = useState(false);
    const [autoBackupPasswordInput, setAutoBackupPasswordInput] = useState('');
    const [autoBackupConfirmPasswordInput, setAutoBackupConfirmPasswordInput] = useState('');

    const [showResetDialog, setShowResetDialog] = useState(false);
    const [showDeleteAccountDataDialog, setShowDeleteAccountDataDialog] = useState(false);
    const [resetConfirmText, setResetConfirmText] = useState('');

    const [exportPassword, setExportPassword] = useState('');
    const [confirmExportPassword, setConfirmExportPassword] = useState('');
    const [restorePassword, setRestorePassword] = useState('');
    const [selectedBackupUri, setSelectedBackupUri] = useState<string | null>(null);

    // Multi-backup restore & delete
    const [availableCloudBackups, setAvailableCloudBackups] = useState<DriveBackupFile[]>([]);
    const [showSelectCloudBackupDialog, setShowSelectCloudBackupDialog] = useState(false);
    const [selectedCloudBackupFileId, setSelectedCloudBackupFileId] = useState<string | null>(null);
    const [isBackupSelectionMode, setIsBackupSelectionMode] = useState(false);
    const [selectedBackupIds, setSelectedBackupIds] = useState<Set<string>>(new Set());
    const [isDeletingBackups, setIsDeletingBackups] = useState(false);

    const reloadAutoBackupSettings = async () => {
        try {
            const config = await getAutoBackupConfig();
            if (isMounted.current) {
                setAutoBackupConfig(config);
                setCustomFrequencyInput(String(config.frequencyDays || DEFAULT_FREQUENCY_DAYS));
                setCustomRetentionInput(String(config.retentionDays || DEFAULT_RETENTION_DAYS));
            }
        } catch {}
    };

    useEffect(() => {
        isMounted.current = true;
        ensureGoogleConfigured();
        return () => {
            isMounted.current = false;
        };
    }, []);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const syncAllBackupState = async () => {
                try {
                    const token = await getValidGoogleAccessToken();
                    if (token && isActive && isMounted.current) {
                        setAccessToken(token);
                        const userInfo = await GoogleSignin.getCurrentUser();
                        const email = userInfo?.user?.email || (await AsyncStorage.getItem('@google_drive_email')) || 'Google Drive';
                        if (isActive && isMounted.current) setUserEmail(email);
                        await AsyncStorage.setItem('@google_drive_email', email);
                        await syncLastBackupTimestampFromDrive(token);
                    }
                } catch {}
                try {
                    if (isActive) {
                        await reloadAutoBackupSettings();
                    }
                } finally {
                    if (isActive && isMounted.current) {
                        setIsSyncingStatus(false);
                    }
                }
            };
            syncAllBackupState();
            return () => {
                isActive = false;
            };
        }, [])
    );

    // Google Drive Connect / Disconnect
    const connectGoogleDrive = () => {
        void runConnectDrive(async () => {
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
                    await syncLastBackupTimestampFromDrive(tokens.accessToken);
                    await reloadAutoBackupSettings();

                    showFeedback("Connected", "Successfully linked to Google Drive!", "SUCCESS");
                }
            } catch (error: any) {
                console.error("Google Auth Error:", error);
                if (error.code === statusCodes.SIGN_IN_CANCELLED) return;
                const errorMsg = error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE
                    ? "Google Play Services is unavailable or outdated on this device. Please update it to connect Google Drive."
                    : "Could not sign in to Google Drive. Please check your internet connection and grant Drive permission to continue.";
                showFeedback("Connection Failed", errorMsg, "ERROR");
            }
        });
    };

    const disconnectGoogleDrive = () => {
        if (isDisconnectingDrive) {
            showActionFeedback('Disconnecting Google Drive...');
            return;
        }
        Alert.alert(
            "Change Google Account",
            "This will disconnect your current Google Drive account.",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Disconnect",
                    style: "destructive",
                    onPress: () => {
                        void runDisconnectDrive(async () => {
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
                        });
                    }
                }
            ]
        );
    };

    // Auto-backup handlers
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
            await saveAutoBackupConfig(
                newVal,
                autoBackupConfig.frequencyDays,
                autoBackupConfig.retentionDays,
                undefined,
                autoBackupConfig.backupAfterTransaction
            );
            await reloadAutoBackupSettings();
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to update auto-backup status");
        } finally {
            if (isMounted.current) setIsUpdatingAutoBackup(false);
        }
    };

    const handleToggleBackupAfterTransaction = async (newVal: boolean) => {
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
            await setBackupAfterTransaction(newVal);
            await reloadAutoBackupSettings();
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to update setting");
        } finally {
            if (isMounted.current) setIsUpdatingAutoBackup(false);
        }
    };

    const handleSaveAutoBackupPassword = async () => {
        if (isUpdatingAutoBackup || isPerformingManualAutoBackup || backupNowLockRef.current) {
            showActionFeedback('Saving password and backing up...');
            return;
        }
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
                autoBackupConfig.enabled,
                autoBackupConfig.frequencyDays,
                autoBackupConfig.retentionDays,
                autoBackupPasswordInput,
                autoBackupConfig.backupAfterTransaction
            );
            if (!isMounted.current) return;
            setShowAutoBackupPasswordDialog(false);
            const pwd = autoBackupPasswordInput;
            setAutoBackupPasswordInput('');
            setAutoBackupConfirmPasswordInput('');
            await reloadAutoBackupSettings();
            if (!isMounted.current) return;

            // Run manual backup immediately with the newly provided password!
            backupNowLockRef.current = true;
            setIsPerformingManualAutoBackup(true);
            try {
                const result = await performAutoBackup(true, pwd);
                await reloadAutoBackupSettings();
                if (!isMounted.current) return;
                if (result.success) {
                    showFeedback("Backup Succeeded", result.message, "SUCCESS");
                } else {
                    showFeedback("Password Saved", "Encryption password set. " + result.message, "INFO");
                }
            } catch (err: any) {
                if (isMounted.current) {
                    showFeedback("Password Saved", "Password saved, but backup could not be completed: " + err.message, "ERROR");
                }
            } finally {
                backupNowLockRef.current = false;
                if (isMounted.current) setIsPerformingManualAutoBackup(false);
            }
        } catch (e: any) {
            if (isMounted.current) Alert.alert("Error", e.message || "Failed to save password");
        } finally {
            if (isMounted.current) setIsUpdatingAutoBackup(false);
        }
    };

    const handleRunAutoBackupNow = async () => {
        if (backupNowLockRef.current || isPerformingManualAutoBackup) {
            showActionFeedback('Cloud backup already in progress...');
            return;
        }
        if (!accessToken) {
            connectGoogleDrive();
            return;
        }
        backupNowLockRef.current = true;
        try {
            const savedPassword = await getAutoBackupPassword();
            if (!isMounted.current) return;
            if (!savedPassword) {
                setAutoBackupPasswordInput('');
                setAutoBackupConfirmPasswordInput('');
                setShowAutoBackupPasswordDialog(true);
                return;
            }
            setIsPerformingManualAutoBackup(true);
            try {
                const result = await performAutoBackup(true);
                await reloadAutoBackupSettings();
                if (!isMounted.current) return;
                if (result.success) {
                    showFeedback("Backup Succeeded", result.message, "SUCCESS");
                } else {
                    showProperErrorModal({
                        error: result.errorDetail || result.message,
                        context: "Cloud Backup",
                        customTitle: "Backup Failed",
                    });
                }
            } catch (e: any) {
                if (!isMounted.current) return;
                showProperErrorModal({
                    error: e,
                    context: "Cloud Backup",
                    customTitle: "Backup Failed",
                });
            } finally {
                if (isMounted.current) setIsPerformingManualAutoBackup(false);
            }
        } finally {
            backupNowLockRef.current = false;
        }
    };

    const handleOpenCloudRestore = async () => {
        if (loadingMessageRef.current) {
            showActionFeedback('Loading cloud backups...');
            return;
        }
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
            if (backups.length > 0) {
                const newestTs = getDriveBackupEffectiveTimestamp(backups[0]);
                if (newestTs > 0) {
                    await AsyncStorage.setItem(STORAGE_KEY_LAST_TIMESTAMP, String(newestTs));
                    await reloadAutoBackupSettings();
                }
            } else {
                await AsyncStorage.removeItem(STORAGE_KEY_LAST_TIMESTAMP);
                await reloadAutoBackupSettings();
                showFeedback("No Backups Found", "No CleverCash backups were found in your Google Drive.", "INFO");
                return;
            }

            if (!isMounted.current) return;
            setAvailableCloudBackups(backups);
            setShowSelectCloudBackupDialog(true);
        } catch (e: any) {
            if (!isMounted.current) return;
            setLoadingMessage(null);
            showProperErrorModal({
                error: e,
                context: "Google Drive Backup List",
                customTitle: "Error Loading Backups",
            });
        }
    };

    const updateTimestampFromRemainingDriveBackups = async (remaining: DriveBackupFile[]) => {
        if (remaining.length > 0) {
            const newestTs = getDriveBackupEffectiveTimestamp(remaining[0]);
            if (newestTs > 0) {
                await AsyncStorage.setItem(STORAGE_KEY_LAST_TIMESTAMP, String(newestTs));
            }
        } else {
            await AsyncStorage.removeItem(STORAGE_KEY_LAST_TIMESTAMP);
        }
        await reloadAutoBackupSettings();
    };

    const handleDeleteCloudBackup = (fileId: string, fileName: string) => {
        if (loadingMessageRef.current) {
            showActionFeedback('Cloud backup action in progress...');
            return;
        }
        Alert.alert(
            "Delete Cloud Backup",
            `Permanently delete "${fileName}" from Google Drive? This action cannot be undone.`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Delete",
                    style: "destructive",
                    onPress: () => {
                        void runDeleteCloudFile(async () => {
                            setLoadingMessage("Deleting cloud backup...");
                            try {
                                const validToken = (await getValidGoogleAccessToken()) || accessToken;
                                if (!validToken) {
                                    showFeedback("Session Expired", "Please re-connect your Google Drive account.", "ERROR");
                                    return;
                                }
                                const success = await deleteBackupFromDrive(validToken, fileId);
                                if (!isMounted.current) return;
                                if (success) {
                                    const remaining = availableCloudBackups.filter(b => b.id !== fileId);
                                    setAvailableCloudBackups(remaining);
                                    await updateTimestampFromRemainingDriveBackups(remaining);
                                    if (remaining.length === 0) {
                                        setShowSelectCloudBackupDialog(false);
                                    }
                                    showFeedback("Backup Deleted", "The backup file was deleted from your Google Drive.", "SUCCESS");
                                } else {
                                    showFeedback("Delete Failed", "Could not delete the backup file from Google Drive.", "ERROR");
                                }
                            } catch (e: any) {
                                if (isMounted.current) {
                                    showProperErrorModal({
                                        error: e,
                                        context: "Google Drive Backup Delete",
                                        customTitle: "Delete Failed",
                                    });
                                }
                            } finally {
                                if (isMounted.current) setLoadingMessage(null);
                            }
                        });
                    },
                },
            ]
        );
    };

    const handleDeleteSelectedCloudBackups = () => {
        if (selectedBackupIds.size === 0) return;
        const count = selectedBackupIds.size;
        Alert.alert(
            "Delete Selected Backups",
            `Permanently delete ${count} backup file(s) from your Google Drive? This action cannot be undone.`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: `Delete (${count})`,
                    style: "destructive",
                    onPress: async () => {
                        setIsDeletingBackups(true);
                        setLoadingMessage(`Deleting ${count} cloud backup(s)...`);
                        try {
                            const validToken = (await getValidGoogleAccessToken()) || accessToken;
                            if (!validToken) {
                                showFeedback("Session Expired", "Please re-connect your Google Drive account.", "ERROR");
                                return;
                            }
                            let deletedCount = 0;
                            const idsToDelete = Array.from(selectedBackupIds);
                            for (const id of idsToDelete) {
                                const ok = await deleteBackupFromDrive(validToken, id);
                                if (ok) deletedCount++;
                            }
                            if (!isMounted.current) return;
                            const remaining = availableCloudBackups.filter(b => !selectedBackupIds.has(b.id));
                            setAvailableCloudBackups(remaining);
                            setSelectedBackupIds(new Set());
                            setIsBackupSelectionMode(false);
                            await updateTimestampFromRemainingDriveBackups(remaining);
                            if (remaining.length === 0) {
                                setShowSelectCloudBackupDialog(false);
                            }
                            showFeedback("Backups Deleted", `Successfully removed ${deletedCount} backup file(s) from Google Drive.`, "SUCCESS");
                        } catch (e: any) {
                            showProperErrorModal({
                                error: e,
                                context: "Google Drive Multi-Backup Delete",
                                customTitle: "Delete Failed",
                            });
                        } finally {
                            if (isMounted.current) {
                                setLoadingMessage(null);
                                setIsDeletingBackups(false);
                            }
                        }
                    },
                },
            ]
        );
    };

    const performActualCloudRestore = async () => {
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
            if (!rawDownloadedUri) throw new Error("Download from Google Drive failed. Please check your connection.");
            
            absoluteDownloadUri = ensureAbsoluteUri(rawDownloadedUri);
            const encryptedData = await readAsStringAsync(absoluteDownloadUri, { encoding: EncodingType.UTF8 });
            
            const decryptedContent = await decryptBackup(encryptedData, restorePassword);
            const { settingsCount, assetsCount } = await restoreBackupPayload(decryptedContent);
            await Promise.all([
                syncScheduledPaymentNotifications().catch(() => {}),
                scheduleMonthlySalaryReminder(true).catch(() => {}),
                syncLastBackupTimestampFromDrive(validToken).catch(() => {}),
            ]);
            await reloadAutoBackupSettings();
            const extra = settingsCount > 0 || assetsCount > 0
                ? ` (${settingsCount} settings & ${assetsCount} custom icons synced)`
                : '';
            showFeedback("Restore Successful", `Your cloud data${extra} has been restored and loaded successfully!`, "SUCCESS");
        } catch (error) { 
            showProperErrorModal({
                error,
                context: "Google Drive Restore",
                customTitle: "Restore Failed",
            });
        } finally { 
            if (absoluteDownloadUri) { 
                try {
                    await deleteAsync(absoluteDownloadUri, { idempotent: true });
                } catch {}
            } 
            if (isMounted.current) {
                setLoadingMessage(null); 
                setRestorePassword(''); 
                setSelectedCloudBackupFileId(null);
            }
        }
    };

    // Local file export & import
    const executeManualExport = async () => { 
        if (!exportPassword || exportPassword.length < 4 || exportPassword !== confirmExportPassword) { 
            showFeedback("Error", "Passwords must match and be at least 4 characters.", "ERROR"); 
            return; 
        }
        setShowManualExportDialog(false); 
        setLoadingMessage("Encrypting & Preparing Local Backup...");
        try {
            const payload = await createBackupPayload();
            const encryptedData = await encryptBackup(payload, exportPassword);
            const backupUri = ensureAbsoluteUri(`${documentDirectory}FinanceBackup_${new Date().getTime()}.enc`);
            await writeAsStringAsync(backupUri, encryptedData, { encoding: EncodingType.UTF8 });
            
            if (!isMounted.current) return;
            setLoadingMessage(null);
            
            if (await Sharing.isAvailableAsync()) {
                await Sharing.shareAsync(backupUri, { mimeType: 'application/octet-stream', dialogTitle: 'Export Backup' });
            } else {
                showFeedback("Error", "Sharing is not available on this device.", "ERROR");
            }
        } catch (error: any) { 
            showProperErrorModal({ error, context: 'Manual Backup Export', customTitle: 'Backup Failed' });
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
            if (isMounted.current) {
                showProperErrorModal({ error, context: 'File Selection' });
            }
        }
    };

    const performActualManualRestore = async () => {
        setShowManualRestoreDialog(false); 
        setLoadingMessage("Decrypting & Restoring Local Data...");
        try {
            const absoluteBackupUri = ensureAbsoluteUri(selectedBackupUri!);
            const encryptedData = await readAsStringAsync(absoluteBackupUri, { encoding: EncodingType.UTF8 });
            const decryptedContent = await decryptBackup(encryptedData, restorePassword);
            const { settingsCount, assetsCount } = await restoreBackupPayload(decryptedContent);
            await Promise.all([
                syncScheduledPaymentNotifications().catch(() => {}),
                scheduleMonthlySalaryReminder(true).catch(() => {}),
            ]);
            await reloadAutoBackupSettings();
            const extra = settingsCount > 0 || assetsCount > 0
                ? ` (${settingsCount} settings & ${assetsCount} custom icons synced)`
                : '';
            showFeedback("Restore Successful", `Your data${extra} has been restored successfully!`, "SUCCESS");
        } catch (error: any) { 
            showProperErrorModal({ error, context: 'Manual Backup Restore', customTitle: 'Restore Failed' });
        } finally { 
            if (isMounted.current) {
                setLoadingMessage(null); 
                setRestorePassword(''); 
                setSelectedBackupUri(null); 
            }
        }
    };

    // Factory Reset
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
        } catch { 
            showFeedback("Error", "Failed to reset database.", "ERROR");
        } finally { 
            if (isMounted.current) {
                setLoadingMessage(null); 
                setResetConfirmText(''); 
            }
        }
    };

    return (
        <KeyboardAwareScrollView
            enableOnAndroid={true}
            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
            style={styles.container}
            contentContainerStyle={[styles.contentContainer, { paddingBottom: insets.bottom + 40 }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
        >
            {/* Loading Indicator Overlay */}
            {loadingMessage && (
                <View style={styles.loadingBanner}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={[styles.loadingText, { color: colors.primary }]}>{loadingMessage}</Text>
                </View>
            )}

            {/* Google Drive Status Hero Card */}
            <View style={[styles.card, styles.heroCard, { backgroundColor: accessToken ? (isDark ? '#062c22' : '#ecfdf5') : (isDark ? (colors.background === '#000000' ? '#0e1118' : '#1b1d24') : '#ffffff') }]}>
                <GlassSheenOverlay borderRadius={20} />
                <View style={styles.heroRow}>
                    <AppIcon3D 
                        name="google-drive" 
                        size="large" 
                        customColor={accessToken ? '#0F9D58' : '#4285F4'} 
                    />
                    <View style={{ flex: 1, marginLeft: 14 }}>
                        <Text style={[styles.heroTitle, { color: colors.text }]}>
                            {accessToken ? "Google Drive Connected" : isSyncingStatus ? "Checking Google Drive..." : "Cloud Sync Disconnected"}
                        </Text>
                        <Text style={[styles.heroSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                            {userEmail || (isSyncingStatus ? "Syncing cloud backup status..." : "Link your Google account for encrypted cloud backup")}
                        </Text>
                    </View>
                </View>

                <View style={styles.heroActionRow}>
                    {accessToken ? (
                        <View style={{ flexDirection: 'row', flex: 1, gap: 8 }}>
                            <Button 
                                mode="contained" 
                                icon="cloud-upload" 
                                loading={isPerformingManualAutoBackup}
                                onPress={handleRunAutoBackupNow}
                                buttonColor={colors.primary}
                                textColor={colors.onPrimary}
                                style={styles.heroBtn}
                            >
                                {isPerformingManualAutoBackup ? 'Backing Up...' : 'Backup Now'}
                            </Button>
                            <Button 
                                mode="outlined" 
                                icon="account-switch" 
                                loading={isDisconnectingDrive}
                                onPress={disconnectGoogleDrive}
                                style={[styles.heroBtn, { marginLeft: 8 }]}
                            >
                                Change
                            </Button>
                        </View>
                    ) : (
                        <Button 
                            mode="contained" 
                            icon="google" 
                            loading={isSyncingStatus || isConnectingDrive}
                            disabled={isSyncingStatus}
                            onPress={connectGoogleDrive}
                            buttonColor="#4285F4"
                            style={styles.heroBtn}
                        >
                            {isSyncingStatus ? 'Checking Drive...' : isConnectingDrive ? 'Connecting...' : 'Connect Google Drive'}
                        </Button>
                    )}
                </View>
            </View>

            {/* Google Drive Auto-Backup Settings */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('backup.googleDriveSync')}</Text>
            </View>

            <View style={styles.card}>
                <GlassSheenOverlay borderRadius={18} variant="subtle" />
                <View style={styles.settingItemRow}>
                    <AppIcon3D name="sync" size="small" customColor={colors.success} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>Automatic Cloud Backups</Text>
                        <Text style={styles.settingSubtitle}>
                            Last backup: {formatLastBackup(autoBackupConfig.lastBackupTimestamp)}
                        </Text>
                    </View>
                    <NativeSwitch
                        value={autoBackupConfig.enabled}
                        onValueChange={handleToggleAutoBackup}
                        color={colors.primary}
                        disabled={isUpdatingAutoBackup}
                    />
                </View>

                {autoBackupConfig.enabled && (
                    <View>
                        <Divider style={styles.divider} />
                        <View style={styles.settingItemRow}>
                            <AppIcon3D name="sparkles" size="small" customColor="#2563eb" />
                            <View style={{ flex: 1, marginHorizontal: 12 }}>
                                <Text style={styles.settingTitle}>Backup After Transactions</Text>
                                <Text style={styles.settingSubtitle}>
                                    Silently sync after adding transactions
                                </Text>
                            </View>
                            <NativeSwitch
                                value={autoBackupConfig.backupAfterTransaction}
                                onValueChange={handleToggleBackupAfterTransaction}
                                color={colors.primary}
                                disabled={isUpdatingAutoBackup}
                            />
                        </View>

                        <Divider style={styles.divider} />
                        <TouchableOpacity
                            activeOpacity={0.7}
                            style={styles.settingItemRow}
                            onPress={() => {
                                setCustomFrequencyInput(String(autoBackupConfig.frequencyDays || DEFAULT_FREQUENCY_DAYS));
                                setShowAutoBackupFreqDialog(true);
                            }}
                        >
                            <AppIcon3D name="calendar" size="small" customColor={colors.primary} />
                            <View style={{ flex: 1, marginHorizontal: 12 }}>
                                <Text style={styles.settingTitle}>Backup Frequency</Text>
                                <Text style={styles.settingSubtitle}>
                                    {autoBackupConfig.frequencyDays === 1 
                                        ? 'Every Day (1 day)' 
                                        : autoBackupConfig.frequencyDays === 7 
                                            ? 'Every Week (7 days)' 
                                            : autoBackupConfig.frequencyDays === 30 
                                                ? 'Every Month (30 days)' 
                                                : `Every ${autoBackupConfig.frequencyDays} Days`}
                                </Text>
                            </View>
                            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                        </TouchableOpacity>

                        <Divider style={styles.divider} />
                        <TouchableOpacity
                            activeOpacity={0.7}
                            style={styles.settingItemRow}
                            onPress={() => {
                                setCustomRetentionInput(String(autoBackupConfig.retentionDays || DEFAULT_RETENTION_DAYS));
                                setShowAutoBackupRetentionDialog(true);
                            }}
                        >
                            <AppIcon3D name="history" size="small" customColor="#d97706" />
                            <View style={{ flex: 1, marginHorizontal: 12 }}>
                                <Text style={styles.settingTitle}>Cloud Retention Policy</Text>
                                <Text style={styles.settingSubtitle}>
                                    Keep backups for {autoBackupConfig.retentionDays || DEFAULT_RETENTION_DAYS} days
                                </Text>
                            </View>
                            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                        </TouchableOpacity>
                    </View>
                )}

                <Divider style={styles.divider} />
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={handleOpenCloudRestore}
                >
                    <AppIcon3D name="cloud-download" size="small" customColor="#0284c7" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>Restore from Google Drive</Text>
                        <Text style={styles.settingSubtitle}>Download and load a cloud backup</Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                </TouchableOpacity>
            </View>

            {/* Local & Offline Backups */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('backup.exportData')}</Text>
            </View>

            <View style={styles.card}>
                <GlassSheenOverlay borderRadius={18} variant="subtle" />
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => {
                        setExportPassword('');
                        setConfirmExportPassword('');
                        setShowManualExportDialog(true);
                    }}
                >
                    <AppIcon3D name="export" size="small" customColor={colors.primary} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>Export Encrypted File</Text>
                        <Text style={styles.settingSubtitle}>Save an AES-256 encrypted backup on your device</Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={handleSelectManualBackupFile}
                >
                    <AppIcon3D name="folder" size="small" customColor={colors.success} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>Restore from Local File</Text>
                        <Text style={styles.settingSubtitle}>Select a previously exported .enc backup file</Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                </TouchableOpacity>
            </View>

            {/* Danger Zone: Data Management */}
            <View style={styles.sectionHeaderArea}>
                <Text style={[styles.sectionHeaderText, { color: colors.error }]}>DANGER ZONE</Text>
            </View>

            <View style={[styles.card, { borderColor: isDark ? 'rgba(239, 68, 68, 0.35)' : '#fecaca' }]}>
                <GlassSheenOverlay borderRadius={18} variant="subtle" />
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setShowDeleteAccountDataDialog(true)}
                >
                    <AppIcon3D name="trash" size="small" customColor={colors.error} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={[styles.settingTitle, { color: colors.error }]}>Delete Account Data</Text>
                        <Text style={styles.settingSubtitle}>Clear all transactions & balances for a specific account</Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.error} />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => {
                        setResetConfirmText('');
                        setShowResetDialog(true);
                    }}
                >
                    <AppIcon3D name="trash" size="small" customColor={colors.error} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={[styles.settingTitle, { color: colors.error }]}>Erase All App Data</Text>
                        <Text style={styles.settingSubtitle}>Permanently wipe all accounts, transactions & start fresh</Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.error} />
                </TouchableOpacity>
            </View>

            {/* Delete Account Data Dialog */}
            <DeleteAccountDataDialog
                visible={showDeleteAccountDataDialog}
                onDismiss={() => setShowDeleteAccountDataDialog(false)}
                onComplete={() => {
                    setShowDeleteAccountDataDialog(false);
                    showFeedback("Data Cleared", "Account transactions and balances were successfully reset.", "SUCCESS");
                }}
            />

            {/* Manual Export Password Dialog */}
            <Portal>
                <Dialog visible={showManualExportDialog} onDismiss={() => setShowManualExportDialog(false)} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>Encrypt Backup File</Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >

                        <Text style={[styles.dialogDesc, { color: colors.textSecondary }]}>
                            Enter a secure password to encrypt your financial data with AES-256.
                        </Text>
                        <PaperInput
                            key={showManualExportDialog ? 'manual-exp-pwd-open' : 'manual-exp-pwd-closed'}
                            label="Password"
                            defaultValue={exportPassword}
                            onChangeText={setExportPassword}
                            secureTextEntry
                            mode="outlined"
                            autoCorrect={false}
                            spellCheck={false}
                            style={styles.input}
                        />
                        <PaperInput
                            key={showManualExportDialog ? 'manual-exp-conf-open' : 'manual-exp-conf-closed'}
                            label="Confirm Password"
                            defaultValue={confirmExportPassword}
                            onChangeText={setConfirmExportPassword}
                            secureTextEntry
                            mode="outlined"
                            autoCorrect={false}
                            spellCheck={false}
                            style={[styles.input, { marginTop: 10 }]}
                        />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setShowManualExportDialog(false)}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={executeManualExport} style={{ marginLeft: 8 }}>Export File</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* Manual Restore Password Dialog */}
                <Dialog visible={showManualRestoreDialog} onDismiss={() => setShowManualRestoreDialog(false)} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>Decrypt & Restore</Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >

                        <Text style={[styles.dialogDesc, { color: colors.textSecondary }]}>
                            Enter the encryption password used when creating this backup.
                        </Text>
                        <PaperInput
                            key={showManualRestoreDialog ? 'manual-rest-pwd-open' : 'manual-rest-pwd-closed'}
                            label="Password"
                            defaultValue={restorePassword}
                            onChangeText={setRestorePassword}
                            secureTextEntry
                            mode="outlined"
                            autoCorrect={false}
                            spellCheck={false}
                            style={styles.input}
                        />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setShowManualRestoreDialog(false)}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={performActualManualRestore} style={{ marginLeft: 8 }}>Restore Data</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* Cloud Restore Password Dialog */}
                <Dialog visible={showCloudRestoreDialog} onDismiss={() => setShowCloudRestoreDialog(false)} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>Cloud Restore Password</Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >

                        <Text style={[styles.dialogDesc, { color: colors.textSecondary }]}>
                            Enter your encryption password to restore this Google Drive backup.
                        </Text>
                        <PaperInput
                            key={showCloudRestoreDialog ? 'cloud-rest-pwd-open' : 'cloud-rest-pwd-closed'}
                            label="Backup Password"
                            defaultValue={restorePassword}
                            onChangeText={setRestorePassword}
                            secureTextEntry
                            mode="outlined"
                            autoCorrect={false}
                            spellCheck={false}
                            style={styles.input}
                        />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setShowCloudRestoreDialog(false)}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={performActualCloudRestore} style={{ marginLeft: 8 }}>Restore Cloud Data</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* Multi-backup selection dialog for Cloud Restore & Delete */}
                <Dialog 
                    visible={showSelectCloudBackupDialog} 
                    onDismiss={() => {
                        setShowSelectCloudBackupDialog(false);
                        setIsBackupSelectionMode(false);
                        setSelectedBackupIds(new Set());
                    }} 
                    style={styles.dialog}
                >
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 8 }}>
                        <Dialog.Title style={styles.dialogTitle}>
                            {isBackupSelectionMode ? `Select Backups (${selectedBackupIds.size})` : 'Select Cloud Backup'}
                        </Dialog.Title>
                        {availableCloudBackups.length > 0 && (
                            <Button 
                                mode="text" 
                                compact 
                                textColor={colors.primary}
                                onPress={() => {
                                    setIsBackupSelectionMode(!isBackupSelectionMode);
                                    setSelectedBackupIds(new Set());
                                }}
                            >
                                {isBackupSelectionMode ? 'Cancel' : 'Select'}
                            </Button>
                        )}
                    </View>

                    {isBackupSelectionMode && availableCloudBackups.length > 0 && (
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, paddingBottom: 8 }}>
                            <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                                {selectedBackupIds.size === availableCloudBackups.length ? 'All backups selected' : `${selectedBackupIds.size} of ${availableCloudBackups.length} selected`}
                            </Text>
                            <TouchableOpacity
                                onPress={() => {
                                    if (selectedBackupIds.size === availableCloudBackups.length) {
                                        setSelectedBackupIds(new Set());
                                    } else {
                                        setSelectedBackupIds(new Set(availableCloudBackups.map(b => b.id)));
                                    }
                                }}
                            >
                                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>
                                    {selectedBackupIds.size === availableCloudBackups.length ? 'Deselect All' : 'Select All'}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    )}

                    <Dialog.ScrollArea style={{ maxHeight: Math.min(340, windowHeight * 0.48), paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            showsVerticalScrollIndicator={false}
                        >
                            {availableCloudBackups.map(b => {
                                const isSelected = selectedBackupIds.has(b.id);
                                return (
                                    <View
                                        key={b.id}
                                        style={[styles.backupPickItem, isSelected && { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#ede9fe' }]}
                                    >
                                        {isBackupSelectionMode && (
                                            <Checkbox
                                                status={isSelected ? 'checked' : 'unchecked'}
                                                onPress={() => {
                                                    const next = new Set(selectedBackupIds);
                                                    if (next.has(b.id)) next.delete(b.id);
                                                    else next.add(b.id);
                                                    setSelectedBackupIds(next);
                                                }}
                                                color={colors.primary}
                                            />
                                        )}
                                        <TouchableOpacity
                                            activeOpacity={0.7}
                                            style={{ flexDirection: 'row', alignItems: 'center', flex: 1, paddingVertical: 4 }}
                                            onPress={() => {
                                                if (isBackupSelectionMode) {
                                                    const next = new Set(selectedBackupIds);
                                                    if (next.has(b.id)) next.delete(b.id);
                                                    else next.add(b.id);
                                                    setSelectedBackupIds(next);
                                                } else {
                                                    setSelectedCloudBackupFileId(b.id);
                                                    setShowSelectCloudBackupDialog(false);
                                                    setRestorePassword('');
                                                    setShowCloudRestoreDialog(true);
                                                }
                                            }}
                                        >
                                            <AppIcon3D name="google-drive" size="small" />
                                            <View style={{ flex: 1, marginLeft: 12, marginRight: 8 }}>
                                                <Text style={[styles.backupPickName, { color: colors.text }]} numberOfLines={1}>{b.name}</Text>
                                                <Text style={[styles.backupPickMeta, { color: colors.textSecondary }]}>
                                                    {formatLastBackup(getDriveBackupEffectiveTimestamp(b) || null)} {b.size ? `• ${formatBytes(b.size)}` : ''}
                                                </Text>
                                            </View>
                                        </TouchableOpacity>
                                        {!isBackupSelectionMode && (
                                            <IconButton
                                                icon="trash-can-outline"
                                                iconColor={colors.error}
                                                size={20}
                                                onPress={() => handleDeleteCloudBackup(b.id, b.name)}
                                                style={{ margin: 0 }}
                                            />
                                        )}
                                    </View>
                                );
                            })}
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        {isBackupSelectionMode ? (
                            <>
                                <Button 
                                    onPress={() => {
                                        setIsBackupSelectionMode(false);
                                        setSelectedBackupIds(new Set());
                                    }}
                                >
                                    Cancel
                                </Button>
                                <Button 
                                    mode="contained" 
                                    buttonColor={colors.error} 
                                    textColor="#ffffff"
                                    disabled={selectedBackupIds.size === 0 || isDeletingBackups}
                                    loading={isDeletingBackups}
                                    onPress={handleDeleteSelectedCloudBackups}
                                    style={{ marginLeft: 8 }}
                                >
                                    Delete ({selectedBackupIds.size})
                                </Button>
                            </>
                        ) : (
                            <Button onPress={() => setShowSelectCloudBackupDialog(false)}>Cancel</Button>
                        )}
                    </Dialog.Actions>
                </Dialog>

                {/* Auto-Backup Frequency Dialog */}
                <Dialog visible={showAutoBackupFreqDialog} onDismiss={() => setShowAutoBackupFreqDialog(false)} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>Backup Frequency</Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >

                        <Text style={[styles.dialogDesc, { color: colors.textSecondary, marginBottom: 8 }]}>
                            Choose a regular schedule or specify custom days:
                        </Text>
                        <TouchableOpacity 
                            style={styles.radioRow} 
                            onPress={() => { 
                                setCustomFrequencyInput('1');
                                setShowAutoBackupFreqDialog(false); 
                                saveAutoBackupConfig(autoBackupConfig.enabled, 1, autoBackupConfig.retentionDays, undefined, autoBackupConfig.backupAfterTransaction).then(reloadAutoBackupSettings); 
                            }}
                        >
                            <NativeRadio
                                selected={autoBackupConfig.frequencyDays === 1}
                                onPress={() => { 
                                    setCustomFrequencyInput('1');
                                    setShowAutoBackupFreqDialog(false); 
                                    saveAutoBackupConfig(autoBackupConfig.enabled, 1, autoBackupConfig.retentionDays, undefined, autoBackupConfig.backupAfterTransaction).then(reloadAutoBackupSettings); 
                                }} 
                            />
                            <Text style={[styles.radioLabel, { color: colors.text }]}>Every Day</Text>
                        </TouchableOpacity>
                        <TouchableOpacity 
                            style={styles.radioRow} 
                            onPress={() => { 
                                setCustomFrequencyInput('7');
                                setShowAutoBackupFreqDialog(false); 
                                saveAutoBackupConfig(autoBackupConfig.enabled, 7, autoBackupConfig.retentionDays, undefined, autoBackupConfig.backupAfterTransaction).then(reloadAutoBackupSettings); 
                            }}
                        >
                            <NativeRadio
                                selected={autoBackupConfig.frequencyDays === 7}
                                onPress={() => { 
                                    setCustomFrequencyInput('7');
                                    setShowAutoBackupFreqDialog(false); 
                                    saveAutoBackupConfig(autoBackupConfig.enabled, 7, autoBackupConfig.retentionDays, undefined, autoBackupConfig.backupAfterTransaction).then(reloadAutoBackupSettings); 
                                }} 
                            />
                            <Text style={[styles.radioLabel, { color: colors.text }]}>Every Week (Recommended)</Text>
                        </TouchableOpacity>
                        <TouchableOpacity 
                            style={styles.radioRow} 
                            onPress={() => { 
                                setCustomFrequencyInput('30');
                                setShowAutoBackupFreqDialog(false); 
                                saveAutoBackupConfig(autoBackupConfig.enabled, 30, autoBackupConfig.retentionDays, undefined, autoBackupConfig.backupAfterTransaction).then(reloadAutoBackupSettings); 
                            }}
                        >
                            <NativeRadio
                                selected={autoBackupConfig.frequencyDays === 30}
                                onPress={() => { 
                                    setCustomFrequencyInput('30');
                                    setShowAutoBackupFreqDialog(false); 
                                    saveAutoBackupConfig(autoBackupConfig.enabled, 30, autoBackupConfig.retentionDays, undefined, autoBackupConfig.backupAfterTransaction).then(reloadAutoBackupSettings); 
                                }} 
                            />
                            <Text style={[styles.radioLabel, { color: colors.text }]}>Every Month (30 Days)</Text>
                        </TouchableOpacity>

                        <Divider style={[styles.divider, { marginVertical: 14 }]} />

                        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 6 }}>
                            Or Custom Interval
                        </Text>
                        <PaperInput
                            key={showAutoBackupFreqDialog ? 'auto-freq-open' : 'auto-freq-closed'}
                            label="Frequency (in Days)"
                            defaultValue={customFrequencyInput}
                            onChangeText={setCustomFrequencyInput}
                            keyboardType="number-pad"
                            mode="outlined"
                            autoCorrect={false}
                            spellCheck={false}
                            style={styles.input}
                            placeholder="e.g. 3, 5, 14"
                        />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setShowAutoBackupFreqDialog(false)}>Cancel</Button>
                        <Button 
                            mode="contained" 
                            buttonColor={colors.primary}
                            textColor={colors.onPrimary}
                            onPress={() => {
                                const val = parseInt(customFrequencyInput, 10);
                                if (!isNaN(val) && val > 0) {
                                    setShowAutoBackupFreqDialog(false);
                                    saveAutoBackupConfig(
                                        autoBackupConfig.enabled, 
                                        val, 
                                        autoBackupConfig.retentionDays, 
                                        undefined, 
                                        autoBackupConfig.backupAfterTransaction
                                    ).then(reloadAutoBackupSettings);
                                }
                            }}
                            style={{ marginLeft: 8 }}
                        >
                            Save
                        </Button>
                    </Dialog.Actions>
                </Dialog>

                {/* Auto-Backup Retention Dialog */}
                <Dialog visible={showAutoBackupRetentionDialog} onDismiss={() => setShowAutoBackupRetentionDialog(false)} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>Cloud Retention Days</Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >

                        <Text style={[styles.dialogDesc, { color: colors.textSecondary }]}>
                            Automatically remove Google Drive backups older than this number of days:
                        </Text>
                        <PaperInput
                            key={showAutoBackupRetentionDialog ? 'auto-ret-open' : 'auto-ret-closed'}
                            label="Retention (Days)"
                            defaultValue={customRetentionInput}
                            onChangeText={setCustomRetentionInput}
                            keyboardType="number-pad"
                            mode="outlined"
                            autoCorrect={false}
                            spellCheck={false}
                            style={styles.input}
                        />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setShowAutoBackupRetentionDialog(false)}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={() => {
                            const val = parseInt(customRetentionInput, 10);
                            if (val > 0) {
                                setShowAutoBackupRetentionDialog(false);
                                saveAutoBackupConfig(autoBackupConfig.enabled, autoBackupConfig.frequencyDays, val, undefined, autoBackupConfig.backupAfterTransaction).then(reloadAutoBackupSettings);
                            }
                        }} style={{ marginLeft: 8 }}>Save</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* Auto-Backup Password Setup Dialog */}
                <Dialog visible={showAutoBackupPasswordDialog} onDismiss={() => { if (!isUpdatingAutoBackup && !isPerformingManualAutoBackup) setShowAutoBackupPasswordDialog(false); }} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>Auto-Backup Password</Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >

                        <Text style={[styles.dialogDesc, { color: colors.textSecondary }]}>
                            Set a master password to encrypt your cloud backups automatically.
                        </Text>
                        <PaperInput
                            key={showAutoBackupPasswordDialog ? 'auto-pwd-open' : 'auto-pwd-closed'}
                            label="Encryption Password"
                            defaultValue={autoBackupPasswordInput}
                            onChangeText={setAutoBackupPasswordInput}
                            secureTextEntry
                            mode="outlined"
                            autoCorrect={false}
                            spellCheck={false}
                            style={styles.input}
                        />
                        <PaperInput
                            key={showAutoBackupPasswordDialog ? 'auto-conf-open' : 'auto-conf-closed'}
                            label="Confirm Password"
                            defaultValue={autoBackupConfirmPasswordInput}
                            onChangeText={setAutoBackupConfirmPasswordInput}
                            secureTextEntry
                            mode="outlined"
                            autoCorrect={false}
                            spellCheck={false}
                            style={[styles.input, { marginTop: 10 }]}
                        />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button disabled={isUpdatingAutoBackup || isPerformingManualAutoBackup} onPress={() => setShowAutoBackupPasswordDialog(false)}>Cancel</Button>
                        <Button
                            mode="contained"
                            buttonColor={colors.primary}
                            textColor={colors.onPrimary}
                            loading={isUpdatingAutoBackup}
                            disabled={isUpdatingAutoBackup || isPerformingManualAutoBackup}
                            onPress={handleSaveAutoBackupPassword}
                            style={{ marginLeft: 8 }}
                        >
                            {isUpdatingAutoBackup ? 'Saving...' : 'Enable'}
                        </Button>
                    </Dialog.Actions>
                </Dialog>

                {/* Factory Reset Confirmation Dialog */}
                <Dialog visible={showResetDialog} onDismiss={() => setShowResetDialog(false)} style={styles.dialog}>
                    <Dialog.Title style={[styles.dialogTitle, { color: colors.error }]}>Confirm Full Data Wipe</Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >

                        <Text style={[styles.dialogDesc, { color: colors.error, fontWeight: 'bold' }]}>
                            ⚠️ This action will permanently erase all transactions, accounts, categories, and split groups. This cannot be undone.
                        </Text>
                        <Text style={[styles.dialogDesc, { color: colors.textSecondary }]}>
                            {'Type "confirm" below to erase all data:'}
                        </Text>
                        <PaperInput
                            key={showResetDialog ? 'reset-open' : 'reset-closed'}
                            placeholder='Type "confirm"'
                            defaultValue={resetConfirmText}
                            onChangeText={setResetConfirmText}
                            mode="outlined"
                            autoCorrect={false}
                            spellCheck={false}
                            style={styles.input}
                            autoCapitalize="none"
                        />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setShowResetDialog(false)}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.error} textColor="#fff" onPress={executeHardReset} style={{ marginLeft: 8 }}>Reset Everything</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* Status / Feedback Dialog */}
                <Dialog visible={feedback.visible} onDismiss={() => setFeedback(prev => ({ ...prev, visible: false }))} style={styles.dialog}>
                    <Dialog.Title style={[styles.dialogTitle, { color: feedback.type === 'ERROR' ? colors.error : feedback.type === 'SUCCESS' ? colors.success : colors.primary }]}>
                        {feedback.title}
                    </Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >

                        {typeof feedback.message === 'string' ? (
                            <Text style={[styles.dialogDesc, { color: colors.text }]}>{feedback.message}</Text>
                        ) : (
                            feedback.message
                        )}
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setFeedback(prev => ({ ...prev, visible: false }))}>OK</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </KeyboardAwareScrollView>
    );
}

const createStyles = (colors: AppColors, isDark: boolean, frostedGlass = true) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    contentContainer: {
        paddingTop: 12,
    },
    loadingBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        paddingHorizontal: 16,
        backgroundColor: isDark ? colors.surfaceVariant : '#f0f9ff',
        gap: 8,
        marginHorizontal: 16,
        borderRadius: 12,
        marginBottom: 10,
    },
    loadingText: {
        fontSize: 12,
        fontWeight: '700',
    },
    heroCard: {
        marginHorizontal: 16,
        padding: 16,
        borderRadius: 20,
    },
    heroRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    heroIconBox: {
        width: 52,
        height: 52,
        borderRadius: 26,
        alignItems: 'center',
        justifyContent: 'center',
    },
    heroTitle: {
        fontSize: 16,
        fontWeight: '800',
    },
    heroSubtitle: {
        fontSize: 12,
        marginTop: 3,
        lineHeight: 16,
    },
    heroActionRow: {
        flexDirection: 'row',
        marginTop: 14,
    },
    heroBtn: {
        flex: 1,
        borderRadius: 12,
    },
    sectionHeaderArea: {
        paddingHorizontal: 20,
        paddingTop: 18,
        paddingBottom: 8,
    },
    sectionHeaderText: {
        color: colors.textSecondary,
        fontWeight: 'bold',
        fontSize: 11,
        textTransform: 'uppercase',
        letterSpacing: 1,
    },
    card: {
        marginHorizontal: 16,
        ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 18, elevated: 'medium' }),
    },
    settingItemRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    iconBox: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    settingTitle: {
        fontSize: 14,
        fontWeight: '700',
        color: colors.text,
    },
    settingSubtitle: {
        fontSize: 11.5,
        color: colors.textSecondary,
        marginTop: 2,
        lineHeight: 15,
    },
    divider: {
        marginHorizontal: 16,
        backgroundColor: isDark ? colors.border : '#f1f5f9',
    },
    dialog: {
        borderRadius: 20,
        backgroundColor: colors.surface,
    },
    dialogTitle: {
        fontSize: 17,
        fontWeight: '800',
        color: colors.text,
    },
    dialogDesc: {
        fontSize: 13,
        marginBottom: 12,
        lineHeight: 18,
    },
    input: {
        backgroundColor: colors.surface,
    },
    backupPickItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: isDark ? colors.border : '#f1f5f9',
    },
    backupPickName: {
        fontSize: 13.5,
        fontWeight: '700',
    },
    backupPickMeta: {
        fontSize: 11,
        marginTop: 2,
    },
    radioRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 8,
    },
    radioLabel: {
        fontSize: 14,
        fontWeight: '600',
        marginLeft: 8,
    },
});
