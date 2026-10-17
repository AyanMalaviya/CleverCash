// src/screens/SettingsScreen.tsx
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { StyleSheet, Alert, ScrollView, View, TouchableOpacity, Linking, Platform } from 'react-native';
import { List, Card, Text, Button, Divider, Dialog, Portal, TextInput as PaperInput, ActivityIndicator, Switch, RadioButton, Checkbox } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { documentDirectory, readAsStringAsync, writeAsStringAsync, deleteAsync, EncodingType } from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';
import { showProperErrorModal, sendBugReportEmail } from '../services/ErrorReporterService';

import { encryptBackup, decryptBackup } from '../database/security';
import { 
    factoryResetDatabase, setupDefaultCategories, hasExistingAppData 
} from '../database/services';
import { DeleteAccountDataDialog } from '../components/DeleteAccountDataDialog';
import { initializeDatabase } from '../database/db'; 
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { createBackupPayload, restoreBackupPayload } from '../services/BackupPayloadService';
import { 
    uploadBackupToDriveDetailed, downloadBackupFromDrive, findExistingBackup, 
    deleteBackupFromDrive, listDriveBackups, cleanupOldBackups, DriveBackupFile,
    ensureGoogleConfigured, getValidGoogleAccessToken 
} from '../services/GoogleDriveService';
import { 
    getAutoBackupConfig, saveAutoBackupConfig, performAutoBackup, setBackupAfterTransaction,
    AutoBackupConfig, DEFAULT_FREQUENCY_DAYS, DEFAULT_RETENTION_DAYS 
} from '../services/AutoBackupService';

import { isAppLockEnabled, enableAppLock, disableAppLock, triggerBiometricAuth, verifyPin, hasBiometricsEnrolled } from '../services/SecurityLockService';
import { TIMEZONE_OPTIONS, loadStoredTimezone, saveAppTimezone, DEFAULT_TIMEZONE } from '../utils/dateUtils';
import { useAppTheme, AppColors, IconTheme, ThemeMode } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { isBudgetAlertsEnabled, setBudgetAlertsEnabled } from '../services/BudgetAlertService';
import { NumberFormatSystem, DecimalFormat, SymbolPlacement } from '../services/CurrencyService';
import { AppIcon3D } from '../components/AppIcon3D';
import { 
    isQuickActionsEnabled, setQuickActionsEnabled,
    isNotificationWarningDisabled, setNotificationWarningDisabled
} from '../services/QuickActionService';
import { checkAppUpdate } from '../services/UpdateService';
import * as Application from 'expo-application';
import { saveUserUpiId, getUserUpiId, getSavedUserProfile } from '../services/AuthService';
import { updateUserUpiInAllGroups } from '../services/GroupService';

const ensureAbsoluteUri = (path: string) => {
    if (!path) return '';
    if (path.startsWith('file://') || path.startsWith('content://')) return path;
    const cleanPath = path.replace(/^[/\\]+/, '');
    return `file:///${cleanPath}`;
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
    const insets = useSafeAreaInsets();
    const { themeMode, setThemeMode, iconTheme, setIconTheme, colors, isDark } = useAppTheme();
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

    const [upiId, setUpiId] = useState<string>('');
    const [tempUpiId, setTempUpiId] = useState<string>('');
    const [showUpiDialog, setShowUpiDialog] = useState(false);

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
        getUserUpiId().then(saved => {
            if (isMounted.current && saved) {
                setUpiId(saved);
                setTempUpiId(saved);
            }
        });
    }, []);

    const {
        currency,
        currencyCode,
        currencySymbol,
        numberFormat,
        decimalFormat,
        symbolPlacement,
        supportedCurrencies,
        formatAmount,
        formatCompact,
        setCurrencyCode,
        setNumberFormat,
        setDecimalFormat,
        setSymbolPlacement,
    } = useCurrency();

    const [showThemeDialog, setShowThemeDialog] = useState(false);
    const [showIconThemeDialog, setShowIconThemeDialog] = useState(false);
    const [showCurrencyDialog, setShowCurrencyDialog] = useState(false);
    const [currencySearchQuery, setCurrencySearchQuery] = useState('');
    const [currencyTab, setCurrencyTab] = useState<'CURRENCY' | 'FORMAT'>('CURRENCY');
    const [balanceMode, setBalanceMode] = useState<'ACCOUNT' | 'TOTAL' | 'TYPE_TOTAL'>('ACCOUNT');
    const [showBalanceModeDialog, setShowBalanceModeDialog] = useState(false);
    const [accountSystemMode, setAccountSystemMode] = useState<'SINGLE' | 'MULTIPLE'>('MULTIPLE');
    const [multipleAccountDisplay, setMultipleAccountDisplay] = useState<'COMBINED_TYPE' | 'SEPARATE'>('COMBINED_TYPE');
    const [showAccountSystemDialog, setShowAccountSystemDialog] = useState(false);
    const [selectedTimezone, setSelectedTimezone] = useState<string>(DEFAULT_TIMEZONE);
    const [showTimezoneDialog, setShowTimezoneDialog] = useState(false);

    const [quickActionsActive, setQuickActionsActive] = useState(false);
    const [notificationWarningActive, setNotificationWarningActive] = useState(true);
    const [budgetAlertsActive, setBudgetAlertsActive] = useState(true);

    const handleToggleQuickActions = async (val: boolean) => {
        setQuickActionsActive(val);
        await setQuickActionsEnabled(val);
    };

    const handleToggleNotificationWarning = async (val: boolean) => {
        setNotificationWarningActive(val);
        await setNotificationWarningDisabled(!val);
    };

    const handleToggleBudgetAlerts = async (val: boolean) => {
        setBudgetAlertsActive(val);
        await setBudgetAlertsEnabled(val);
    };

    const filteredCurrencies = useMemo(() => {
        const q = currencySearchQuery.trim().toLowerCase();
        if (!q) return supportedCurrencies;
        return supportedCurrencies.filter(
            c => c.code.toLowerCase().includes(q) ||
                 c.name.toLowerCase().includes(q) ||
                 c.symbol.toLowerCase().includes(q) ||
                 (c.nativeName && c.nativeName.toLowerCase().includes(q))
        );
    }, [supportedCurrencies, currencySearchQuery]);

    const handleAccountSystemModeSettingChange = async (option: 'SINGLE' | 'MULTIPLE_COMBINED' | 'MULTIPLE_SEPARATE') => {
        if (option === 'SINGLE') {
            setAccountSystemMode('SINGLE');
            await AsyncStorage.setItem('@account_system_mode', 'SINGLE');
        } else if (option === 'MULTIPLE_COMBINED') {
            setAccountSystemMode('MULTIPLE');
            setMultipleAccountDisplay('COMBINED_TYPE');
            await AsyncStorage.setItem('@account_system_mode', 'MULTIPLE');
            await AsyncStorage.setItem('@multiple_account_display', 'COMBINED_TYPE');
        } else {
            setAccountSystemMode('MULTIPLE');
            setMultipleAccountDisplay('SEPARATE');
            await AsyncStorage.setItem('@account_system_mode', 'MULTIPLE');
            await AsyncStorage.setItem('@multiple_account_display', 'SEPARATE');
        }
        setShowAccountSystemDialog(false);
    };

    useEffect(() => {
        const loadPreferences = async () => {
            try {
                const [savedBalanceMode, savedTz, savedQuick, savedNotifWarn, savedAccMode, savedMultiDisplay, savedBudgetAlerts] = await Promise.all([
                    AsyncStorage.getItem('@transaction_balance_mode'),
                    loadStoredTimezone(),
                    isQuickActionsEnabled(),
                    isNotificationWarningDisabled(),
                    AsyncStorage.getItem('@account_system_mode'),
                    AsyncStorage.getItem('@multiple_account_display'),
                    isBudgetAlertsEnabled(),
                ]);
                if (isMounted.current) {
                    if (savedBalanceMode === 'ACCOUNT' || savedBalanceMode === 'TOTAL' || savedBalanceMode === 'TYPE_TOTAL') {
                        setBalanceMode(savedBalanceMode);
                    }
                    if (savedAccMode === 'SINGLE' || savedAccMode === 'MULTIPLE') {
                        setAccountSystemMode(savedAccMode);
                    }
                    if (savedMultiDisplay === 'COMBINED_TYPE' || savedMultiDisplay === 'SEPARATE') {
                        setMultipleAccountDisplay(savedMultiDisplay);
                    }
                    if (savedTz) {
                        setSelectedTimezone(savedTz);
                    }
                    setQuickActionsActive(savedQuick);
                    setNotificationWarningActive(!savedNotifWarn);
                    setBudgetAlertsActive(savedBudgetAlerts);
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
    const [hasExistingDataForRestore, setHasExistingDataForRestore] = useState(false);
    const [showDeleteAccountDataDialog, setShowDeleteAccountDataDialog] = useState(false);

    // --- AUTO-BACKUP & RETENTION STATES ---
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

    // Multi-backup delete states
    const [availableDeleteCloudBackups, setAvailableDeleteCloudBackups] = useState<DriveBackupFile[]>([]);
    const [showDeleteCloudBackupDialog, setShowDeleteCloudBackupDialog] = useState(false);
    const [selectedDeleteBackupIds, setSelectedDeleteBackupIds] = useState<string[]>([]);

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

    const [showDisablePinDialog, setShowDisablePinDialog] = useState(false);
    const [disablePinEntry, setDisablePinEntry] = useState('');

    const handleAppLockToggle = async () => {
        if (appLockEnabled) {
            const hasBio = await hasBiometricsEnrolled();
            if (hasBio) {
                const success = await triggerBiometricAuth();
                if (success && isMounted.current) {
                    await disableAppLock();
                    if (!isMounted.current) return;
                    setAppLockEnabled(false);
                    showFeedback("Security", "App Lock disabled. Screenshots are now allowed.", "INFO");
                    return;
                }
            }
            if (isMounted.current) {
                setDisablePinEntry('');
                setShowDisablePinDialog(true);
            }
        } else {
            setShowPinSetupDialog(true);
        }
    };

    const confirmDisablePin = async () => {
        if (disablePinEntry.length !== 6) {
            showFeedback("Error", "Please enter your 6-digit PIN.", "ERROR");
            return;
        }
        const isValid = await verifyPin(disablePinEntry);
        if (!isValid) {
            showFeedback("Error", "Incorrect PIN.", "ERROR");
            if (isMounted.current) setDisablePinEntry('');
            return;
        }
        await disableAppLock();
        if (!isMounted.current) return;
        setAppLockEnabled(false);
        setShowDisablePinDialog(false);
        setDisablePinEntry('');
        showFeedback("Security", "App Lock disabled. Screenshots are now allowed.", "INFO");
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
        showFeedback("Security", "App Lock activated! Screenshots are now blocked for privacy.", "SUCCESS");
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

    const handleThemeChange = async (newTheme: ThemeMode) => {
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
                const dataExists = await hasExistingAppData();
                if (isMounted.current) {
                    setHasExistingDataForRestore(dataExists);
                    setSelectedBackupUri(result.assets[0].uri); 
                    setShowManualRestoreDialog(true);
                }
            }
        } catch (error) { 
            if (isMounted.current) {
                console.error("Document picking failed", error);
                showProperErrorModal({ error, context: 'File Selection' });
            }
        }
    };

    const executeManualRestore = async () => { 
        if (!restorePassword || !selectedBackupUri) { showFeedback("Error", "Password is required to restore.", "ERROR"); return; }
        const dataExists = await hasExistingAppData();
        if (dataExists) {
            Alert.alert(
                "Replace Current Data?",
                "Existing data was found on this device. Restoring this backup will replace all current accounts and transactions, and you will permanently lose access to them.\n\nDo you want to proceed?",
                [
                    { text: "Cancel", style: "cancel" },
                    { 
                        text: "Replace & Restore", 
                        style: "destructive", 
                        onPress: () => performActualManualRestore() 
                    }
                ]
            );
        } else {
            await performActualManualRestore();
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
            const extra = settingsCount > 0 || assetsCount > 0
                ? ` (${settingsCount} settings & ${assetsCount} custom icons synced)`
                : '';
            showFeedback("Restore Successful", `Your data${extra} has been restored and loaded successfully!`, "SUCCESS");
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
                autoBackupPasswordInput,
                autoBackupConfig.backupAfterTransaction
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
            const shouldEnableTx = days === 0 ? true : autoBackupConfig.backupAfterTransaction;
            await saveAutoBackupConfig(
                autoBackupConfig.enabled,
                days,
                autoBackupConfig.retentionDays,
                undefined,
                shouldEnableTx
            );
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
            await saveAutoBackupConfig(
                autoBackupConfig.enabled,
                autoBackupConfig.frequencyDays,
                days,
                undefined,
                autoBackupConfig.backupAfterTransaction
            );
            await reloadAutoBackupSettings();
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to update retention days");
        } finally {
            if (isMounted.current) setIsUpdatingAutoBackup(false);
        }
    };

    const handleShowAutoBackupErrorDetails = () => {
        const errorDetail = autoBackupConfig.lastErrorDetail || autoBackupConfig.lastMessage || 'Automatic backup encountered an error.';
        showProperErrorModal({
            error: errorDetail,
            context: 'Auto Backup',
            customTitle: 'Auto-Backup Status',
            onRetry: handleRunAutoBackupNow,
        });
    };

    const handleRunAutoBackupNow = async () => {
        setIsPerformingManualAutoBackup(true);
        try {
            const result = await performAutoBackup(true);
            await reloadAutoBackupSettings();
            if (result.success) {
                showFeedback("Backup Succeeded", result.message, "SUCCESS");
            } else {
                showProperErrorModal({
                    error: result.errorDetail || result.message,
                    context: "Auto Backup",
                    customTitle: "Backup Failed",
                });
            }
        } catch (e: any) {
            showProperErrorModal({
                error: e,
                context: "Auto Backup",
                customTitle: "Backup Failed",
            });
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
            const dataExists = await hasExistingAppData();
            if (!isMounted.current) return;
            setHasExistingDataForRestore(dataExists);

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
            showProperErrorModal({
                error: e,
                context: "Google Drive Backup List",
                customTitle: "Error Loading Backups",
            });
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
            const payload = await createBackupPayload();
            const encryptedData = await encryptBackup(payload, exportPassword);
            await writeAsStringAsync(tempLocalPath, encryptedData, { encoding: EncodingType.UTF8 });
            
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
            if (uploadRes.success) {
                showFeedback("Backup Successful", "Your encrypted data is securely saved in Google Drive.", "SUCCESS");
            } else {
                showProperErrorModal({
                    error: uploadRes.error || "Could not upload to Google Drive.",
                    context: "Google Drive Upload",
                    customTitle: "Upload Failed",
                });
            }
        } catch (error) { 
            showProperErrorModal({
                error,
                context: "Google Drive Backup",
                customTitle: "Backup Failed",
            });
        } finally { 
            try {
                await deleteAsync(tempLocalPath, { idempotent: true });
            } catch (e) {}
            if (isMounted.current) {
                setLoadingMessage(null); 
                setExportPassword(''); 
                setConfirmExportPassword(''); 
            }
        }
    };

    const executeCloudRestore = async () => { 
        if (!restorePassword) { showFeedback("Error", "Password is required to decrypt your backup.", "ERROR"); return; }
        const dataExists = await hasExistingAppData();
        if (dataExists) {
            Alert.alert(
                "Replace Current Data?",
                "Existing data was found on this device. Restoring this cloud backup will replace all current accounts and transactions, and you will permanently lose access to them.\n\nDo you want to proceed?",
                [
                    { text: "Cancel", style: "cancel" },
                    { 
                        text: "Replace & Restore", 
                        style: "destructive", 
                        onPress: () => performActualCloudRestore() 
                    }
                ]
            );
        } else {
            await performActualCloudRestore();
        }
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
                } catch (e) {}
            } 
            if (isMounted.current) {
                setLoadingMessage(null); 
                setRestorePassword(''); 
                setSelectedCloudBackupFileId(null);
            }
        }
    };

    const handleCloudDelete = async () => {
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

            setAvailableDeleteCloudBackups(backups);
            setSelectedDeleteBackupIds([]);
            setShowDeleteCloudBackupDialog(true);
        } catch (e: any) {
            setLoadingMessage(null);
            showFeedback("Error", "Failed to retrieve backup list from Google Drive.", "ERROR");
        }
    };

    const toggleDeleteSelection = (fileId: string) => {
        setSelectedDeleteBackupIds(prev =>
            prev.includes(fileId) ? prev.filter(id => id !== fileId) : [...prev, fileId]
        );
    };

    const toggleSelectAllDelete = () => {
        if (selectedDeleteBackupIds.length === availableDeleteCloudBackups.length) {
            setSelectedDeleteBackupIds([]);
        } else {
            setSelectedDeleteBackupIds(availableDeleteCloudBackups.map(b => b.id));
        }
    };

    const handleDeleteSingleBackup = (item: DriveBackupFile) => {
        Alert.alert(
            "Delete Backup?",
            `Permanently delete this backup (${item.name}) from Google Drive?\n\nThis cannot be undone.`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Delete",
                    style: "destructive",
                    onPress: async () => {
                        setLoadingMessage("Deleting Backup...");
                        try {
                            const validToken = (await getValidGoogleAccessToken()) || accessToken;
                            if (!validToken) {
                                showFeedback("Session Expired", "Please re-connect your Google Drive account.", "ERROR");
                                return;
                            }
                            const ok = await deleteBackupFromDrive(validToken, item.id);
                            if (!isMounted.current) return;
                            if (ok) {
                                showFeedback("Backup Deleted", "Successfully removed backup from Google Drive.", "SUCCESS");
                                const updated = availableDeleteCloudBackups.filter(b => b.id !== item.id);
                                setAvailableDeleteCloudBackups(updated);
                                setSelectedDeleteBackupIds(prev => prev.filter(id => id !== item.id));
                                if (updated.length === 0) {
                                    setShowDeleteCloudBackupDialog(false);
                                }
                                await reloadAutoBackupSettings();
                            } else {
                                showFeedback("Error", "Failed to delete backup.", "ERROR");
                            }
                        } catch (e: any) {
                            showFeedback("Error", e.message || "Failed to delete backup.", "ERROR");
                        } finally {
                            if (isMounted.current) setLoadingMessage(null);
                        }
                    }
                }
            ]
        );
    };

    const executeDeleteSelectedCloudBackups = async () => {
        if (selectedDeleteBackupIds.length === 0) return;
        const count = selectedDeleteBackupIds.length;
        Alert.alert(
            "Delete Selected Backup(s)?",
            `Are you sure you want to permanently delete ${count} selected cloud backup${count > 1 ? 's' : ''} from Google Drive?\n\nThis cannot be undone.`,
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: `Delete (${count})`,
                    style: "destructive",
                    onPress: async () => {
                        setShowDeleteCloudBackupDialog(false);
                        setLoadingMessage(`Deleting ${count} Backup${count > 1 ? 's' : ''}...`);
                        try {
                            const validToken = (await getValidGoogleAccessToken()) || accessToken;
                            if (!validToken) {
                                showFeedback("Session Expired", "Please re-connect your Google Drive account.", "ERROR");
                                return;
                            }
                            let deletedCount = 0;
                            for (const fileId of selectedDeleteBackupIds) {
                                const ok = await deleteBackupFromDrive(validToken, fileId);
                                if (ok) deletedCount++;
                            }
                            await reloadAutoBackupSettings();
                            if (!isMounted.current) return;
                            if (deletedCount > 0) {
                                showFeedback(
                                    "Backups Deleted",
                                    `Successfully removed ${deletedCount} backup${deletedCount > 1 ? 's' : ''} from Google Drive.`,
                                    "SUCCESS"
                                );
                            } else {
                                showFeedback("Delete Failed", "Could not delete the selected backups.", "ERROR");
                            }
                        } catch (e: any) {
                            showFeedback("Delete Failed", e.message || "An error occurred while deleting backups.", "ERROR");
                        } finally {
                            if (isMounted.current) {
                                setLoadingMessage(null);
                                setSelectedDeleteBackupIds([]);
                                setAvailableDeleteCloudBackups([]);
                            }
                        }
                    }
                }
            ]
        );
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

    const handleContactDeveloper = () => {
        const email = 'ayanmalaviya111@gmail.com';
        const subject = encodeURIComponent('CleverCash Bug Report / Suggestion');
        const body = encodeURIComponent(
            'Hi Ayan,\n\nI would like to share the following feedback / bug regarding CleverCash:\n\n- Type: [Bug / Feature Request / Suggestion]\n- Details: \n- Steps to reproduce (if bug): \n\nThanks!'
        );
        const mailUrl = `mailto:${email}?subject=${subject}&body=${body}`;

        Linking.openURL(mailUrl).catch(() => {
            Alert.alert(
                'Contact Developer',
                'Could not open your email client automatically. Please email us directly at:\n\nayanmalaviya111@gmail.com',
                [{ text: 'OK' }]
            );
        });
    };

    return (
        <ScrollView 
            style={styles.container} 
            contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) + 40 }}
            keyboardShouldPersistTaps="handled" 
            showsVerticalScrollIndicator={false}
        >
            
            <View style={styles.subHeaderArea}>
                <Text style={styles.subHeaderText}>App Preferences</Text>
            </View>

            <Card style={styles.card}>
                <List.Item
                    title="App Theme"
                    description={
                        themeMode === 'LIGHT'
                            ? 'Light Theme'
                            : themeMode === 'DARK'
                            ? 'Dark Theme'
                            : themeMode === 'MIDNIGHT'
                            ? 'Midnight (Black & White OLED)'
                            : 'System Default'
                    }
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
                                    {themeMode === 'LIGHT' ? 'Light' : themeMode === 'DARK' ? 'Dark' : themeMode === 'MIDNIGHT' ? 'Midnight' : 'System'}
                                </Text>
                            </View>
                            <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />
                        </View>
                    )}
                    onPress={() => setShowThemeDialog(true)}
                />
                <Divider style={styles.divider} />
                <List.Item
                    title="Icon Style & Theme"
                    description={
                        iconTheme === 'VIBRANT_3D'
                            ? '3D Glossy (Classic Vibrant)'
                            : iconTheme === 'MONOCHROME'
                            ? 'Black & White (Monochrome Noir)'
                            : iconTheme === 'NEON_CYBER'
                            ? 'Neon Cyber (Electric Luminous)'
                            : iconTheme === 'PASTEL_SOFT'
                            ? 'Pastel Minimal (Soft & Calming)'
                            : 'Modern Clean (Default / Sleek)'
                    }
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff' }]}>
                                <MaterialCommunityIcons name="shape-outline" size={24} color={colors.primary} />
                            </View>
                        </View>
                    )}
                    right={props => (
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <View style={[styles.themePill, { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff' }]}>
                                <Text style={[styles.themePillText, { color: colors.primary }]}>
                                    {iconTheme === 'VIBRANT_3D'
                                        ? '3D Glossy'
                                        : iconTheme === 'MONOCHROME'
                                        ? 'Black & White'
                                        : iconTheme === 'NEON_CYBER'
                                        ? 'Neon Cyber'
                                        : iconTheme === 'PASTEL_SOFT'
                                        ? 'Pastel Soft'
                                        : 'Modern Clean'}
                                </Text>
                            </View>
                            <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />
                        </View>
                    )}
                    onPress={() => setShowIconThemeDialog(true)}
                />
                <Divider style={styles.divider} />
                <List.Item
                    title="Transaction Balance Subtext"
                    description={
                        accountSystemMode === 'SINGLE'
                            ? 'Always Total Balance (Single Account Mode Active)'
                            : balanceMode === 'ACCOUNT' 
                            ? `Affected Account (e.g. HDFC: ${formatAmount(12500)})` 
                            : balanceMode === 'TOTAL' 
                            ? `Liquid Net Worth (e.g. Total: ${formatAmount(45200)})` 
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
                    onPress={() => {
                        if (accountSystemMode === 'SINGLE') {
                            Alert.alert(
                                "Single Account Mode Active",
                                "In Single Account Mode, all transactions and balances are displayed as your combined Total Balance. Switch to Multiple Accounts Mode if you would like to customize individual account subtexts."
                            );
                        } else {
                            setShowBalanceModeDialog(true);
                        }
                    }}
                />
                <Divider style={styles.divider} />
                <List.Item
                    title="Dashboard Accounts Display"
                    description={
                        accountSystemMode === 'SINGLE'
                            ? 'Single Account (Combined Balance)'
                            : multipleAccountDisplay === 'COMBINED_TYPE'
                            ? 'Multiple Accounts (Combine Bank & Cash)'
                            : 'Multiple Accounts (Separate Cards)'
                    }
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#ecfdf5' }]}>
                                <MaterialCommunityIcons name="wallet-bifold-outline" size={24} color={isDark ? '#4ade80' : '#16a34a'} />
                            </View>
                        </View>
                    )}
                    right={props => (
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <View style={[styles.themePill, { backgroundColor: isDark ? colors.surfaceVariant : '#ecfdf5' }]}>
                                <Text style={[styles.themePillText, { color: isDark ? '#4ade80' : '#15803d' }]}>
                                    {accountSystemMode === 'SINGLE' ? 'Single' : multipleAccountDisplay === 'COMBINED_TYPE' ? 'Combined' : 'Separate'}
                                </Text>
                            </View>
                            <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />
                        </View>
                    )}
                    onPress={() => setShowAccountSystemDialog(true)}
                />
                <Divider style={styles.divider} />
                <List.Item
                    title="Manage Accounts"
                    description="Add, rename, reorder, or delete bank, cash, and credit accounts."
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#fdf2f8' }]}>
                                <MaterialCommunityIcons name="cog-outline" size={24} color={isDark ? '#f472b6' : '#db2777'} />
                            </View>
                        </View>
                    )}
                    right={props => <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />}
                    onPress={() => navigation.navigate('ManageAccounts')}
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
                <Divider style={styles.divider} />
                <List.Item
                    title="Currency & Formats"
                    description={`${currency.name} (${currency.symbol}) • ${numberFormat === 'INDIAN' ? 'Lakhs (1,00,000)' : 'Millions (100,000)'}`}
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#fef3c7' }]}>
                                <MaterialCommunityIcons name="cash-multiple" size={24} color={isDark ? '#fbbf24' : '#d97706'} />
                            </View>
                        </View>
                    )}
                    right={props => (
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <View style={[styles.themePill, { backgroundColor: isDark ? colors.surfaceVariant : '#fef3c7' }]}>
                                <Text style={[styles.themePillText, { color: isDark ? '#fbbf24' : '#b45309' }]}>
                                    {currency.flag} {currency.code} ({currency.symbol})
                                </Text>
                            </View>
                            <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />
                        </View>
                    )}
                    onPress={() => setShowCurrencyDialog(true)}
                />
            </Card>

            <View style={styles.subHeaderArea}>
                <Text style={styles.subHeaderText}>Quick Access & Shortcuts</Text>
            </View>

            <Card style={styles.card}>
                <List.Item
                    title="Lock Screen Shortcuts"
                    description="Add one-tap shortcuts to your lock screen & notification panel to log expenses, income, or transfers anytime."
                    descriptionStyle={styles.listDescription}
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#fef3c7' }]}>
                                <MaterialCommunityIcons name="lightning-bolt" size={24} color={isDark ? '#fbbf24' : '#d97706'} />
                            </View>
                        </View>
                    )}
                    right={() => (
                        <Switch
                            value={quickActionsActive}
                            onValueChange={handleToggleQuickActions}
                            color={colors.primary}
                            style={{ alignSelf: 'center' }}
                        />
                    )}
                />

                <Divider style={styles.divider} />
                <List.Item
                    title="Payment Reminder Alerts"
                    description="Alert you if notifications are turned off so you never miss scheduled bills or reminders."
                    descriptionStyle={styles.listDescription}
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#fee2e2' }]}>
                                <MaterialCommunityIcons name="bell-alert-outline" size={24} color={isDark ? '#f87171' : '#dc2626'} />
                            </View>
                        </View>
                    )}
                    right={() => (
                        <Switch
                            value={notificationWarningActive}
                            onValueChange={handleToggleNotificationWarning}
                            color={colors.primary}
                            style={{ alignSelf: 'center' }}
                        />
                    )}
                />

                <Divider style={styles.divider} />
                <List.Item
                    title="Budget Limit Alert Notifications"
                    description="Get notified immediately when category spending reaches 80% or exceeds 100% of your budget limit."
                    descriptionStyle={styles.listDescription}
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#ffedd5' }]}>
                                <MaterialCommunityIcons name="bullseye-arrow" size={24} color={isDark ? '#fb923c' : '#ea580c'} />
                            </View>
                        </View>
                    )}
                    right={() => (
                        <Switch
                            value={budgetAlertsActive}
                            onValueChange={handleToggleBudgetAlerts}
                            color={colors.primary}
                            style={{ alignSelf: 'center' }}
                        />
                    )}
                />
            </Card>

            <View style={styles.subHeaderArea}>
                <Text style={styles.subHeaderText}>Data & Security</Text>
            </View>

            <Card style={styles.card}>
                <List.Item
                    title="Biometric & PIN Lock"
                    description={appLockEnabled ? "Lock active • Screenshots blocked for privacy" : "Lock CleverCash • Screenshots allowed when off"}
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
                
                <List.Item
                    title="UPI ID (Split Settlements)"
                    description={upiId ? `Active: ${upiId}` : "Set UPI ID so group members can pay you directly"}
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: upiId ? (isDark ? colors.primaryLight : '#f0e6ff') : colors.surfaceVariant }]}>
                                <MaterialCommunityIcons name="qrcode-scan" size={24} color={upiId ? colors.primary : colors.textSecondary} />
                            </View>
                        </View>
                    )}
                    right={() => (
                        <Button mode="text" compact onPress={() => { setTempUpiId(upiId); setShowUpiDialog(true); }} textColor={colors.primary}>
                            {upiId ? 'Edit' : 'Set UPI'}
                        </Button>
                    )}
                    onPress={() => { setTempUpiId(upiId); setShowUpiDialog(true); }}
                />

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
                                    ? `${autoBackupConfig.backupAfterTransaction ? 'After every tx • ' : ''}${autoBackupConfig.frequencyDays > 0 ? `Every ${autoBackupConfig.frequencyDays}d` : 'No periodic schedule'} • Retain ${autoBackupConfig.retentionDays}d`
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
                                <View style={styles.autoBackupSubRow}>
                                    <View style={{ flex: 1, paddingRight: 8 }}>
                                        <Text style={styles.subRowTitle}>Backup After Every Transaction</Text>
                                        <Text style={styles.subRowSubtitle}>
                                            Automatically upload an encrypted backup to Google Drive whenever you add, edit, or delete a transaction
                                        </Text>
                                    </View>
                                    <Switch
                                        value={autoBackupConfig.backupAfterTransaction}
                                        onValueChange={handleToggleBackupAfterTransaction}
                                        color={colors.success}
                                        disabled={isUpdatingAutoBackup}
                                        style={{ alignSelf: 'center' }}
                                    />
                                </View>

                                <Divider style={{ marginVertical: 6, backgroundColor: colors.divider }} />

                                <TouchableOpacity 
                                    style={styles.autoBackupSubRow} 
                                    onPress={() => setShowAutoBackupFreqDialog(true)}
                                    activeOpacity={0.7}
                                >
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.subRowTitle}>Periodic Backup Frequency</Text>
                                        <Text style={styles.subRowSubtitle}>
                                            {autoBackupConfig.frequencyDays === 0
                                                ? 'Disabled (Transaction-based only)'
                                                : autoBackupConfig.frequencyDays === 1 
                                                    ? 'Every day (Daily)' 
                                                    : `Every ${autoBackupConfig.frequencyDays} days`}
                                        </Text>
                                    </View>
                                    <View style={styles.badgePill}>
                                        <Text style={styles.badgePillText}>
                                            {autoBackupConfig.frequencyDays === 0 ? 'Off' : `${autoBackupConfig.frequencyDays}d`}
                                        </Text>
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
                                                <TouchableOpacity
                                                    activeOpacity={0.7}
                                                    onPress={handleShowAutoBackupErrorDetails}
                                                    style={{
                                                        flexDirection: 'row',
                                                        alignItems: 'center',
                                                        backgroundColor: isDark ? 'rgba(239, 68, 68, 0.12)' : '#fee2e2',
                                                        paddingHorizontal: 8,
                                                        paddingVertical: 5,
                                                        borderRadius: 8,
                                                        marginTop: 6,
                                                    }}
                                                >
                                                    <MaterialCommunityIcons name="alert-circle-outline" size={15} color={colors.error} style={{ marginRight: 6 }} />
                                                    <Text style={[styles.statusErrorText, { flex: 1, marginTop: 0 }]} numberOfLines={2}>
                                                        {autoBackupConfig.lastMessage}
                                                    </Text>
                                                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary, marginLeft: 6 }}>Details</Text>
                                                </TouchableOpacity>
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
                        title="Export Backup File" 
                        description="Save an encrypted backup to your phone's storage"
                        descriptionStyle={styles.listDescription}
                        titleStyle={styles.dropdownTitle}
                        left={props => <List.Icon {...props} icon="database-export" color={colors.primary} />}
                        onPress={() => setShowManualExportDialog(true)} 
                    />
                    <List.Item 
                        title="Restore from Backup File" 
                        description="Restore your accounts & transactions from a saved backup file"
                        descriptionStyle={styles.listDescription}
                        titleStyle={styles.dropdownTitle}
                        left={props => <List.Icon {...props} icon="database-import" color={colors.success} />}
                        onPress={handleSelectManualBackupFile} 
                    />
                    
                    {accessToken && <Divider style={{ marginLeft: 64, backgroundColor: colors.divider }} />}
                    {accessToken && (
                        <List.Item 
                            title="Delete Cloud Backups" 
                            description="Select and remove specific backups from Google Drive"
                            descriptionStyle={styles.listDescription}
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
                    title="Delete Account Data"
                    description="Delete transactions and data for selected accounts with rollback options."
                    descriptionStyle={styles.listDescription}
                    titleStyle={[styles.listTitle, { color: isDark ? '#fb923c' : '#e65100' }]}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? 'rgba(230, 81, 0, 0.15)' : '#fff3e0' }]}>
                                <MaterialCommunityIcons name="wallet-outline" size={24} color={isDark ? '#fb923c' : '#e65100'} />
                            </View>
                        </View>
                    )}
                    right={props => <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />}
                    onPress={() => setShowDeleteAccountDataDialog(true)}
                />
                <Divider style={{ marginLeft: 64, backgroundColor: colors.divider }} />
                <List.Item
                    title="Reset All App Data"
                    description="Permanently delete all accounts, transactions, and categories."
                    descriptionStyle={styles.listDescription}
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

            <View style={styles.subHeaderArea}>
                <Text style={styles.subHeaderText}>App Information</Text>
            </View>

            <Card style={styles.card}>
                <List.Item
                    title="Check for Updates"
                    description={`Current Version: v${Application.nativeApplicationVersion || '1.1.0'} • Tap to check for updates`}
                    descriptionStyle={styles.listDescription}
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#eff6ff' }]}>
                                <MaterialCommunityIcons name="cloud-download-outline" size={24} color={isDark ? '#60a5fa' : '#2563eb'} />
                            </View>
                        </View>
                    )}
                    right={props => <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />}
                    onPress={() => checkAppUpdate(true)}
                />
                <Divider style={styles.divider} />
                <List.Item
                    title="Found a Bug or Suggestion?"
                    description="Email ayanmalaviya111@gmail.com with your feedback"
                    descriptionStyle={styles.listDescription}
                    titleStyle={styles.listTitle}
                    left={props => (
                        <View style={props.style}>
                            <View style={[styles.iconBox, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eef2ff' }]}>
                                <MaterialCommunityIcons name="bug-outline" size={24} color={colors.primary} />
                            </View>
                        </View>
                    )}
                    right={props => <List.Icon {...props} icon="chevron-right" color={colors.textMuted} />}
                    onPress={handleContactDeveloper}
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
                        {feedback.type === 'ERROR' && (
                            <Button 
                                onPress={() => {
                                    const errText = typeof feedback.message === 'string' ? feedback.message : 'Error in Settings';
                                    setFeedback({ ...feedback, visible: false });
                                    sendBugReportEmail({ error: errText, context: feedback.title });
                                }} 
                                textColor={colors.error}
                                icon="email-fast-outline"
                            >
                                Report Bug
                            </Button>
                        )}
                        <Button onPress={() => setFeedback({ ...feedback, visible: false })} textColor={colors.primary}>Close</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* EXPORT / RESTORE DIALOGS */}
                <Dialog visible={showCloudExportDialog} onDismiss={() => { setShowCloudExportDialog(false); setExportPassword(''); setConfirmExportPassword(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Secure Cloud Upload</Dialog.Title>
                    <Dialog.ScrollArea style={{ maxHeight: 320, paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 40 : 25}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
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
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowCloudExportDialog(false); setExportPassword(''); setConfirmExportPassword(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} style={{ borderRadius: 8 }} onPress={executeCloudExport} disabled={!exportPassword || exportPassword !== confirmExportPassword}>Encrypt & Sync</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showCloudRestoreDialog} onDismiss={() => { setShowCloudRestoreDialog(false); setRestorePassword(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Restore from Cloud</Dialog.Title>
                    <Dialog.Content>
                        {hasExistingDataForRestore && (
                            <View style={{ backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fef2f2', borderColor: isDark ? '#dc2626' : '#f87171', borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 16, flexDirection: 'row', alignItems: 'center' }}>
                                <MaterialCommunityIcons name="alert-outline" size={22} color={colors.error} style={{ marginRight: 10 }} />
                                <Text style={{ flex: 1, fontSize: 12, color: colors.error, fontWeight: '500', lineHeight: 16 }}>
                                    Warning: Existing data was found on this device. Restoring this cloud backup will replace current accounts and transactions, and you will lose access if you continue.
                                </Text>
                            </View>
                        )}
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
                    <Dialog.ScrollArea style={{ maxHeight: 320, paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 40 : 25}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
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
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowManualExportDialog(false); setExportPassword(''); setConfirmExportPassword(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} style={{ borderRadius: 8 }} onPress={executeManualExport} disabled={!exportPassword || exportPassword !== confirmExportPassword}>Encrypt & Save</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showManualRestoreDialog} onDismiss={() => { setShowManualRestoreDialog(false); setSelectedBackupUri(null); setRestorePassword(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Manual Restore</Dialog.Title>
                    <Dialog.Content>
                        {hasExistingDataForRestore && (
                            <View style={{ backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fef2f2', borderColor: isDark ? '#dc2626' : '#f87171', borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 16, flexDirection: 'row', alignItems: 'center' }}>
                                <MaterialCommunityIcons name="alert-outline" size={22} color={colors.error} style={{ marginRight: 10 }} />
                                <Text style={{ flex: 1, fontSize: 12, color: colors.error, fontWeight: '500', lineHeight: 16 }}>
                                    Warning: Existing data was found on this device. Restoring this backup will replace current accounts and transactions, and you will lose access if you continue.
                                </Text>
                            </View>
                        )}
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

                {/* UPI ID DIALOG */}
                <Dialog visible={showUpiDialog} onDismiss={() => setShowUpiDialog(false)} style={{ backgroundColor: colors.surface, borderRadius: 16 }}>
                    <Dialog.Title style={{ color: colors.text, fontWeight: 'bold' }}>Split Settlements UPI ID</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, color: colors.textSecondary }}>
                            Enter your UPI ID (VPA) such as yourname@okhdfcbank or 9876543210@paytm. When group members tap &quot;Pay via UPI&quot;, their UPI payment app will open with your details filled in.
                        </Text>
                        <PaperInput
                            mode="outlined"
                            label="UPI ID"
                            placeholder="e.g. name@okhdfcbank"
                            value={tempUpiId}
                            onChangeText={setTempUpiId}
                            autoCapitalize="none"
                            autoCorrect={false}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary}
                            textColor={colors.text}
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        {upiId ? (
                            <Button
                                textColor={colors.error}
                                onPress={async () => {
                                    await saveUserUpiId('');
                                    const currentUid = (await getSavedUserProfile())?.uid;
                                    if (currentUid) await updateUserUpiInAllGroups(currentUid, '');
                                    setUpiId('');
                                    setTempUpiId('');
                                    setShowUpiDialog(false);
                                }}
                            >
                                Remove
                            </Button>
                        ) : null}
                        <Button onPress={() => setShowUpiDialog(false)} textColor={colors.textSecondary}>Cancel</Button>
                        <Button
                            mode="contained"
                            buttonColor={colors.primary}
                            onPress={async () => {
                                const cleaned = tempUpiId.trim();
                                await saveUserUpiId(cleaned);
                                const currentUid = (await getSavedUserProfile())?.uid;
                                if (currentUid) await updateUserUpiInAllGroups(currentUid, cleaned);
                                setUpiId(cleaned);
                                setShowUpiDialog(false);
                            }}
                        >
                            Save
                        </Button>
                    </Dialog.Actions>
                </Dialog>

                {/* DELETE ACCOUNT DATA DIALOG */}
                <DeleteAccountDataDialog
                    visible={showDeleteAccountDataDialog}
                    onDismiss={() => setShowDeleteAccountDataDialog(false)}
                    onComplete={() => {}}
                />
                
                {/* PIN DIALOGS */}
                <Dialog visible={showPinSetupDialog} onDismiss={() => { setShowPinSetupDialog(false); setSetupPin(''); setConfirmSetupPin(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Set App Lock PIN</Dialog.Title>
                    <Dialog.ScrollArea style={{ maxHeight: 320, paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 40 : 25}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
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
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowPinSetupDialog(false); setSetupPin(''); setConfirmSetupPin(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} style={{ borderRadius: 8 }} onPress={confirmPinSetup} disabled={setupPin.length !== 6 || setupPin !== confirmSetupPin}>Enable Lock</Button>
                    </Dialog.Actions>
                </Dialog>

                <Dialog visible={showChangePinDialog} onDismiss={() => { setShowChangePinDialog(false); setOldPinEntry(''); setNewPinEntry(''); setConfirmNewPinEntry(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Change App PIN</Dialog.Title>
                    <Dialog.ScrollArea style={{ maxHeight: 360, paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 40 : 25}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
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
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowChangePinDialog(false); setOldPinEntry(''); setNewPinEntry(''); setConfirmNewPinEntry(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} style={{ borderRadius: 8 }} onPress={executePinChange} disabled={oldPinEntry.length !== 6 || newPinEntry.length !== 6 || newPinEntry !== confirmNewPinEntry}>Update PIN</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* DISABLE PIN DIALOG */}
                <Dialog visible={showDisablePinDialog} onDismiss={() => { setShowDisablePinDialog(false); setDisablePinEntry(''); }} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Confirm PIN to Disable</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 16, color: colors.textSecondary }}>
                            Enter your 6-digit PIN to disable App Lock and allow screenshots.
                        </Text>
                        <PaperInput
                            label="Current 6-Digit PIN"
                            value={disablePinEntry}
                            onChangeText={(text) => setDisablePinEntry(text.replace(/[^0-9]/g, '').slice(0, 6))}
                            keyboardType="number-pad"
                            secureTextEntry
                            mode="outlined"
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary}
                            style={{ backgroundColor: colors.surfaceVariant }}
                            autoFocus
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowDisablePinDialog(false); setDisablePinEntry(''); }} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.error} textColor="#ffffff" style={{ borderRadius: 8 }} onPress={confirmDisablePin} disabled={disablePinEntry.length !== 6}>Disable Lock</Button>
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
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleThemeChange('MIDNIGHT')} style={styles.radioRow}>
                                <RadioButton.Item label="Midnight (Black & White OLED)" value="MIDNIGHT" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color={colors.primary} />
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

                {/* ICON THEME PREFERENCE DIALOG */}
                <Dialog visible={showIconThemeDialog} onDismiss={() => setShowIconThemeDialog(false)} style={[styles.inputDialog, { maxHeight: '85%' }]}>
                    <Dialog.Title style={styles.dialogTitleText}>Select Icon Theme</Dialog.Title>
                    <Dialog.ScrollArea style={{ maxHeight: 420, paddingHorizontal: 0 }}>
                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 10 }}>
                            {([
                                { key: 'MODERN_CLEAN' as IconTheme, title: 'Modern Clean', subtitle: 'Refined, theme-anchored flat gradients' },
                                { key: 'VIBRANT_3D' as IconTheme, title: '3D Glossy', subtitle: 'Original rich 3D with specular shine & depth' },
                                { key: 'MONOCHROME' as IconTheme, title: 'Black & White', subtitle: 'Minimalist high-contrast obsidian & white' },
                                { key: 'NEON_CYBER' as IconTheme, title: 'Neon Cyber', subtitle: 'Luminous electric cyber gradients' },
                                { key: 'PASTEL_SOFT' as IconTheme, title: 'Pastel Soft', subtitle: 'Gentle, soothing matte aesthetic pastels' },
                            ]).map((opt) => {
                                const isSelected = iconTheme === opt.key;
                                return (
                                    <TouchableOpacity
                                        key={opt.key}
                                        activeOpacity={0.7}
                                        onPress={async () => {
                                            await setIconTheme(opt.key);
                                            setShowIconThemeDialog(false);
                                        }}
                                        style={[
                                            styles.iconThemeOptionCard,
                                            {
                                                backgroundColor: isSelected
                                                    ? isDark ? 'rgba(187, 134, 252, 0.12)' : '#f3e8ff'
                                                    : isDark ? colors.surfaceVariant : '#f8fafc',
                                                borderColor: isSelected ? colors.primary : colors.border,
                                            },
                                        ]}
                                    >
                                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                            <View style={{ flex: 1, marginRight: 8 }}>
                                                <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>{opt.title}</Text>
                                                <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 1 }}>{opt.subtitle}</Text>
                                            </View>
                                            <RadioButton
                                                value={opt.key}
                                                status={isSelected ? 'checked' : 'unchecked'}
                                                onPress={async () => {
                                                    await setIconTheme(opt.key);
                                                    setShowIconThemeDialog(false);
                                                }}
                                                color={colors.primary}
                                            />
                                        </View>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 }}>
                                            <AppIcon3D name="bank" size={30} shape="squircle" overrideTheme={opt.key} />
                                            <AppIcon3D name="wallet" size={30} shape="squircle" overrideTheme={opt.key} />
                                            <AppIcon3D name="cash" size={30} shape="squircle" overrideTheme={opt.key} />
                                            <AppIcon3D name="chart" size={30} shape="squircle" overrideTheme={opt.key} />
                                            <AppIcon3D name="sparkles" size={30} shape="squircle" overrideTheme={opt.key} />
                                        </View>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setShowIconThemeDialog(false)} textColor={colors.textSecondary}>Close</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* TRANSACTION BALANCE SUBTEXT DIALOG */}
                <Dialog visible={showBalanceModeDialog} onDismiss={() => setShowBalanceModeDialog(false)} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Transaction Balance Subtext</Dialog.Title>
                    <Dialog.Content>
                        <RadioButton.Group onValueChange={(val) => handleBalanceModeSettingChange(val as any)} value={balanceMode}>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleBalanceModeSettingChange('ACCOUNT')} style={styles.radioRow}>
                                <RadioButton.Item label={`Affected Account (e.g. HDFC: ${formatAmount(12500)})`} value="ACCOUNT" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color={colors.primary} />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleBalanceModeSettingChange('TOTAL')} style={styles.radioRow}>
                                <RadioButton.Item label={`Liquid Total (e.g. Total: ${formatAmount(45200)})`} value="TOTAL" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color={colors.primary} />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleBalanceModeSettingChange('TYPE_TOTAL')} style={styles.radioRow}>
                                <RadioButton.Item label={`Bank / Cash Total (e.g. Bank: ${formatAmount(38000)})`} value="TYPE_TOTAL" mode="android" position="leading" labelStyle={styles.radioLabel} style={{ paddingVertical: 4 }} color={colors.primary} />
                            </TouchableOpacity>
                        </RadioButton.Group>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowBalanceModeDialog(false)} textColor={colors.textSecondary}>Cancel</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* ACCOUNT SYSTEM MODE DIALOG */}
                <Dialog visible={showAccountSystemDialog} onDismiss={() => setShowAccountSystemDialog(false)} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Dashboard Accounts Display</Dialog.Title>
                    <Dialog.Content>
                        <RadioButton.Group 
                            onValueChange={(val) => handleAccountSystemModeSettingChange(val as any)} 
                            value={accountSystemMode === 'SINGLE' ? 'SINGLE' : multipleAccountDisplay === 'COMBINED_TYPE' ? 'MULTIPLE_COMBINED' : 'MULTIPLE_SEPARATE'}
                        >
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleAccountSystemModeSettingChange('SINGLE')} style={styles.radioRow}>
                                <RadioButton.Item 
                                    label="Single Account (One combined personal balance for simple & fast logging)" 
                                    value="SINGLE" 
                                    mode="android" 
                                    position="leading" 
                                    labelStyle={styles.radioLabel} 
                                    style={{ paddingVertical: 4 }} 
                                    color={colors.primary} 
                                />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleAccountSystemModeSettingChange('MULTIPLE_COMBINED')} style={styles.radioRow}>
                                <RadioButton.Item 
                                    label="Combine Bank & Cash (Clean 2 cards: total Bank & total Cash, tap for breakdown)" 
                                    value="MULTIPLE_COMBINED" 
                                    mode="android" 
                                    position="leading" 
                                    labelStyle={styles.radioLabel} 
                                    style={{ paddingVertical: 4 }} 
                                    color={colors.primary} 
                                />
                            </TouchableOpacity>
                            <TouchableOpacity activeOpacity={0.7} onPress={() => handleAccountSystemModeSettingChange('MULTIPLE_SEPARATE')} style={styles.radioRow}>
                                <RadioButton.Item 
                                    label="Separate Accounts (Individual cards for each bank, cash, and credit account)" 
                                    value="MULTIPLE_SEPARATE" 
                                    mode="android" 
                                    position="leading" 
                                    labelStyle={styles.radioLabel} 
                                    style={{ paddingVertical: 4 }} 
                                    color={colors.primary} 
                                />
                            </TouchableOpacity>
                        </RadioButton.Group>
                        <Button 
                            mode="text" 
                            icon="cog-outline" 
                            textColor={colors.primary} 
                            style={{ marginTop: 8, alignSelf: 'flex-start' }}
                            onPress={() => {
                                setShowAccountSystemDialog(false);
                                navigation.navigate('ManageAccounts');
                            }}
                        >
                            Manage Accounts
                        </Button>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowAccountSystemDialog(false)} textColor={colors.textSecondary}>Cancel</Button>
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

                {/* CURRENCY & NUMBER FORMAT DIALOG */}
                <Dialog
                    visible={showCurrencyDialog}
                    onDismiss={() => {
                        setShowCurrencyDialog(false);
                        setCurrencySearchQuery('');
                    }}
                    style={[styles.inputDialog, { maxHeight: '90%' }]}
                >
                    <Dialog.Title style={styles.dialogTitleText}>Currency & Formats</Dialog.Title>
                    <Dialog.ScrollArea style={{ maxHeight: 460, paddingHorizontal: 0 }}>
                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 10 }}>
                            {/* Live Preview Card */}
                            <View style={{
                                backgroundColor: isDark ? colors.surfaceVariant : '#f8f9ff',
                                borderRadius: 16,
                                padding: 14,
                                marginBottom: 16,
                                borderWidth: 1,
                                borderColor: isDark ? colors.border : '#e0e7ff',
                            }}>
                                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 4 }}>
                                    Live Preview
                                </Text>
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <Text style={{ fontSize: 20, fontWeight: '900', color: colors.primary }}>
                                        {formatAmount(125450.75)}
                                    </Text>
                                    <Text style={{ fontSize: 14, fontWeight: '700', color: colors.error }}>
                                        {formatAmount(-3420)}
                                    </Text>
                                </View>
                                <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 4 }}>
                                    Compact: {formatCompact(125450.75)} • {currency.name}
                                </Text>
                            </View>

                            {/* Tab Selector */}
                            <View style={{ flexDirection: 'row', backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9', borderRadius: 12, padding: 3, marginBottom: 16 }}>
                                <TouchableOpacity
                                    activeOpacity={0.7}
                                    onPress={() => setCurrencyTab('CURRENCY')}
                                    style={{
                                        flex: 1,
                                        paddingVertical: 8,
                                        borderRadius: 10,
                                        backgroundColor: currencyTab === 'CURRENCY' ? colors.surface : 'transparent',
                                        alignItems: 'center',
                                    }}
                                >
                                    <Text style={{ fontSize: 13, fontWeight: '700', color: currencyTab === 'CURRENCY' ? colors.primary : colors.textSecondary }}>
                                        Select Currency
                                    </Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    activeOpacity={0.7}
                                    onPress={() => setCurrencyTab('FORMAT')}
                                    style={{
                                        flex: 1,
                                        paddingVertical: 8,
                                        borderRadius: 10,
                                        backgroundColor: currencyTab === 'FORMAT' ? colors.surface : 'transparent',
                                        alignItems: 'center',
                                    }}
                                >
                                    <Text style={{ fontSize: 13, fontWeight: '700', color: currencyTab === 'FORMAT' ? colors.primary : colors.textSecondary }}>
                                        Number Format
                                    </Text>
                                </TouchableOpacity>
                            </View>

                            {currencyTab === 'CURRENCY' ? (
                                <View>
                                    <PaperInput
                                        placeholder="Search currency (e.g. USD, Rupee, €)..."
                                        value={currencySearchQuery}
                                        onChangeText={setCurrencySearchQuery}
                                        mode="outlined"
                                        dense
                                        left={<PaperInput.Icon icon="magnify" />}
                                        right={currencySearchQuery ? <PaperInput.Icon icon="close" onPress={() => setCurrencySearchQuery('')} /> : undefined}
                                        style={{ marginBottom: 12, backgroundColor: colors.surface }}
                                        outlineStyle={{ borderRadius: 12, borderColor: colors.border }}
                                    />
                                    {filteredCurrencies.map((c) => {
                                        const isSelected = currencyCode === c.code;
                                        return (
                                            <TouchableOpacity
                                                key={c.code}
                                                activeOpacity={0.7}
                                                onPress={() => setCurrencyCode(c.code)}
                                                style={[
                                                    styles.currencyOptionCard,
                                                    isSelected && { borderColor: colors.primary, backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff' },
                                                ]}
                                            >
                                                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                                                    <Text style={{ fontSize: 22, marginRight: 12 }}>{c.flag}</Text>
                                                    <View style={{ flex: 1 }}>
                                                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                                            <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>
                                                                {c.code}
                                                            </Text>
                                                            <Text style={{ fontSize: 14, fontWeight: '700', color: colors.primary, marginLeft: 6 }}>
                                                                ({c.symbol})
                                                            </Text>
                                                        </View>
                                                        <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 1 }}>
                                                            {c.name} {c.nativeName ? `• ${c.nativeName}` : ''}
                                                        </Text>
                                                    </View>
                                                    <RadioButton.Android
                                                        value={c.code}
                                                        status={isSelected ? 'checked' : 'unchecked'}
                                                        onPress={() => setCurrencyCode(c.code)}
                                                        color={colors.primary}
                                                    />
                                                </View>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            ) : (
                                <View>
                                    {/* Number Grouping System */}
                                    <Text style={styles.formatSectionTitle}>NUMBER GROUPING SYSTEM</Text>
                                    {[
                                        { key: 'INDIAN' as NumberFormatSystem, label: 'Indian System (Lakhs & Crores)', example: '1,00,000.00' },
                                        { key: 'INTERNATIONAL' as NumberFormatSystem, label: 'International System (Millions)', example: '100,000.00' },
                                    ].map((opt) => (
                                        <TouchableOpacity
                                            key={opt.key}
                                            activeOpacity={0.7}
                                            onPress={() => setNumberFormat(opt.key)}
                                            style={[
                                                styles.formatOptionCard,
                                                numberFormat === opt.key && { borderColor: colors.primary, backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff' },
                                            ]}
                                        >
                                            <View style={{ flex: 1 }}>
                                                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{opt.label}</Text>
                                                <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>e.g. {opt.example}</Text>
                                            </View>
                                            <RadioButton.Android
                                                value={opt.key}
                                                status={numberFormat === opt.key ? 'checked' : 'unchecked'}
                                                onPress={() => setNumberFormat(opt.key)}
                                                color={colors.primary}
                                            />
                                        </TouchableOpacity>
                                    ))}

                                    {/* Decimal Places */}
                                    <Text style={[styles.formatSectionTitle, { marginTop: 16 }]}>DECIMAL PLACES</Text>
                                    {[
                                        { key: 'AUTO' as DecimalFormat, label: 'Auto (Recommended)', example: '1,250 or 1,250.50' },
                                        { key: 'TWO_DECIMALS' as DecimalFormat, label: 'Always 2 Decimals', example: '1,250.00' },
                                        { key: 'NO_DECIMALS' as DecimalFormat, label: 'No Decimals (Whole numbers)', example: '1,250' },
                                    ].map((opt) => (
                                        <TouchableOpacity
                                            key={opt.key}
                                            activeOpacity={0.7}
                                            onPress={() => setDecimalFormat(opt.key)}
                                            style={[
                                                styles.formatOptionCard,
                                                decimalFormat === opt.key && { borderColor: colors.primary, backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff' },
                                            ]}
                                        >
                                            <View style={{ flex: 1 }}>
                                                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{opt.label}</Text>
                                                <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>e.g. {opt.example}</Text>
                                            </View>
                                            <RadioButton.Android
                                                value={opt.key}
                                                status={decimalFormat === opt.key ? 'checked' : 'unchecked'}
                                                onPress={() => setDecimalFormat(opt.key)}
                                                color={colors.primary}
                                            />
                                        </TouchableOpacity>
                                    ))}

                                    {/* Symbol Placement */}
                                    <Text style={[styles.formatSectionTitle, { marginTop: 16 }]}>SYMBOL PLACEMENT</Text>
                                    {[
                                        { key: 'PREFIX' as SymbolPlacement, label: 'Before Amount', example: `${currencySymbol}1,000` },
                                        { key: 'PREFIX_SPACE' as SymbolPlacement, label: 'Before with Space', example: `${currencySymbol} 1,000` },
                                        { key: 'SUFFIX' as SymbolPlacement, label: 'After Amount', example: `1,000 ${currencySymbol}` },
                                    ].map((opt) => (
                                        <TouchableOpacity
                                            key={opt.key}
                                            activeOpacity={0.7}
                                            onPress={() => setSymbolPlacement(opt.key)}
                                            style={[
                                                styles.formatOptionCard,
                                                symbolPlacement === opt.key && { borderColor: colors.primary, backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff' },
                                            ]}
                                        >
                                            <View style={{ flex: 1 }}>
                                                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>{opt.label}</Text>
                                                <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>e.g. {opt.example}</Text>
                                            </View>
                                            <RadioButton.Android
                                                value={opt.key}
                                                status={symbolPlacement === opt.key ? 'checked' : 'unchecked'}
                                                onPress={() => setSymbolPlacement(opt.key)}
                                                color={colors.primary}
                                            />
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            )}
                        </ScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button
                            onPress={() => {
                                setShowCurrencyDialog(false);
                                setCurrencySearchQuery('');
                            }}
                            textColor={colors.primary}
                            mode="contained"
                        >
                            Done
                        </Button>
                    </Dialog.Actions>
                </Dialog>

                {/* AUTO-BACKUP FREQUENCY DIALOG (0 - 7 Days) */}
                <Dialog visible={showAutoBackupFreqDialog} onDismiss={() => setShowAutoBackupFreqDialog(false)} style={styles.inputDialog}>
                    <Dialog.Title style={styles.dialogTitleText}>Periodic Backup Frequency</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, color: colors.textSecondary }}>
                            Choose how often CleverCash should periodically back up your data to Google Drive in the background:
                        </Text>
                        <RadioButton.Group
                            onValueChange={(val) => handleSaveFrequency(parseInt(val, 10))}
                            value={String(autoBackupConfig.frequencyDays)}
                        >
                            {[
                                { days: 0, label: 'After Every Transaction Only (No periodic schedule)' },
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
                    <Dialog.ScrollArea style={{ maxHeight: 320, paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 40 : 25}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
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
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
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
                            onPress={async () => {
                                const chosenId = selectedCloudBackupFileId || availableCloudBackups[0]?.id;
                                if (!chosenId) return;
                                setSelectedCloudBackupFileId(chosenId);
                                const dataExists = await hasExistingAppData();
                                if (isMounted.current) {
                                    setHasExistingDataForRestore(dataExists);
                                    setShowSelectCloudBackupDialog(false);
                                    setRestorePassword('');
                                    setShowCloudRestoreDialog(true);
                                }
                            }}
                        >
                            Proceed to Decrypt
                        </Button>
                    </Dialog.Actions>
                </Dialog>

                {/* DELETE CLOUD BACKUP DIALOG */}
                <Dialog 
                    visible={showDeleteCloudBackupDialog} 
                    onDismiss={() => { 
                        setShowDeleteCloudBackupDialog(false); 
                        setSelectedDeleteBackupIds([]); 
                    }} 
                    style={styles.inputDialog}
                >
                    <Dialog.Title style={[styles.dialogTitleText, { color: colors.error }]}>
                        Select Backups to Delete
                    </Dialog.Title>
                    <Dialog.Content>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                            <Text variant="bodyMedium" style={{ color: colors.textSecondary, flex: 1, marginRight: 8 }}>
                                Choose which backups to remove from Google Drive:
                            </Text>
                            <TouchableOpacity onPress={toggleSelectAllDelete} style={{ paddingVertical: 2, paddingHorizontal: 6 }}>
                                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>
                                    {selectedDeleteBackupIds.length === availableDeleteCloudBackups.length && availableDeleteCloudBackups.length > 0 ? 'Deselect All' : 'Select All'}
                                </Text>
                            </TouchableOpacity>
                        </View>
                        <ScrollView style={{ maxHeight: 280 }}>
                            {availableDeleteCloudBackups.map((item, idx) => {
                                const dateStr = item.createdTime ? new Date(item.createdTime).toLocaleString() : item.name;
                                const sizeStr = formatBytes(item.size);
                                const isSelected = selectedDeleteBackupIds.includes(item.id);
                                return (
                                    <TouchableOpacity
                                        key={item.id}
                                        activeOpacity={0.7}
                                        onPress={() => toggleDeleteSelection(item.id)}
                                        style={[
                                            styles.backupOptionCard,
                                            isSelected && styles.backupOptionCardDeleteSelected
                                        ]}
                                    >
                                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                            <Checkbox.Android
                                                status={isSelected ? 'checked' : 'unchecked'}
                                                onPress={() => toggleDeleteSelection(item.id)}
                                                color={colors.error}
                                            />
                                            <View style={{ flex: 1, paddingLeft: 4 }}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                                                        {idx === 0 ? 'Latest Backup' : `Backup #${availableDeleteCloudBackups.length - idx}`}
                                                    </Text>
                                                    {sizeStr ? <Text style={{ fontSize: 11, color: colors.textMuted }}>{sizeStr}</Text> : null}
                                                </View>
                                                <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>{dateStr}</Text>
                                                <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 1 }} numberOfLines={1}>{item.name}</Text>
                                            </View>
                                            <TouchableOpacity
                                                onPress={() => handleDeleteSingleBackup(item)}
                                                style={{ padding: 6, marginLeft: 4 }}
                                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                            >
                                                <MaterialCommunityIcons name="trash-can-outline" size={20} color={colors.error} />
                                            </TouchableOpacity>
                                        </View>
                                    </TouchableOpacity>
                                );
                            })}
                        </ScrollView>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button 
                            onPress={() => { 
                                setShowDeleteCloudBackupDialog(false); 
                                setSelectedDeleteBackupIds([]); 
                            }} 
                            textColor={colors.textSecondary}
                        >
                            Cancel
                        </Button>
                        <Button
                            mode="contained"
                            buttonColor={colors.error}
                            textColor="#ffffff"
                            style={{ borderRadius: 8 }}
                            disabled={selectedDeleteBackupIds.length === 0}
                            onPress={executeDeleteSelectedCloudBackups}
                        >
                            Delete {selectedDeleteBackupIds.length > 0 ? `(${selectedDeleteBackupIds.length})` : ''}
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
    listDescription: { fontSize: 12, color: colors.textSecondary, marginTop: 2, lineHeight: 17 },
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
    backupOptionCardDeleteSelected: {
        borderColor: colors.error,
        backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fef2f2',
    },
    iconThemeOptionCard: {
        padding: 12,
        borderRadius: 14,
        borderWidth: 1.5,
        marginBottom: 10,
    },
    currencyOptionCard: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: 8,
        backgroundColor: colors.surfaceVariant,
    },
    formatOptionCard: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: 8,
        backgroundColor: colors.surfaceVariant,
    },
    formatSectionTitle: {
        fontSize: 11,
        fontWeight: 'bold',
        color: colors.textSecondary,
        letterSpacing: 0.5,
        marginBottom: 8,
        textTransform: 'uppercase',
    },
});