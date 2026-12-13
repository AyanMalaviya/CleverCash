// src/components/AutoRestoreModal.tsx
import React, { useState, useEffect, useRef } from 'react';
import {
    Modal,
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ActivityIndicator,
    Alert,
    Pressable,
    ScrollView,
    TextInput,
} from 'react-native';
import { KeyboardModalContainer } from './ui';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { deleteAsync, readAsStringAsync, EncodingType } from 'expo-file-system/legacy';
import { useAuth } from '../context/AuthContext';
import { useAppTheme } from '../context/ThemeContext';
import { decryptBackup } from '../database/security';
import { restoreBackupPayload, ensureAbsoluteUri } from '../services/BackupPayloadService';
import {
    syncScheduledPaymentNotifications,
    scheduleMonthlySalaryReminder,
} from '../services/NotificationService';
import { syncLastBackupTimestampFromDrive } from '../services/AutoBackupService';
import {
    getValidGoogleAccessToken,
    listDriveBackups,
    downloadBackupFromDrive,
    getDriveBackupEffectiveTimestamp,
    DriveBackupFile,
} from '../services/GoogleDriveService';
import { router } from 'expo-router';
import { APP_ROUTES } from '../navigation/routes';

export function AutoRestoreModal() {
    const { user, lastSignInTime, clearLastSignIn } = useAuth();
    const { colors, isDark } = useAppTheme();

    // Modal display states
    const [promptVisible, setPromptVisible] = useState(false);
    const [passwordVisible, setPasswordVisible] = useState(false);
    const [isRestoring, setIsRestoring] = useState(false);
    const [restoringMessage, setRestoringMessage] = useState('Checking cloud backups...');

    // Backup & Password state
    const [availableBackup, setAvailableBackup] = useState<DriveBackupFile | null>(null);
    const [password, setPassword] = useState('');
    const [showPasswordText, setShowPasswordText] = useState(false);
    const [passwordError, setPasswordError] = useState<string | null>(null);

    const isMounted = useRef(true);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    // Check for backups whenever lastSignInTime triggers
    useEffect(() => {
        if (!lastSignInTime || !user) return;

        // Clear the trigger so it only executes once per sign in
        clearLastSignIn();

        const checkForBackups = async () => {
            try {
                const token = await getValidGoogleAccessToken();
                if (!token) return;

                const backups = await listDriveBackups(token);
                if (backups && backups.length > 0 && isMounted.current) {
                    setAvailableBackup(backups[0]);
                    setPromptVisible(true);
                }
            } catch (err) {
                console.warn('[AutoRestoreModal] Error checking Drive backups:', err);
            }
        };

        // Small delay to let the screen / drawer transition complete smoothly
        const timer = setTimeout(() => {
            checkForBackups();
        }, 500);

        return () => clearTimeout(timer);
    }, [lastSignInTime, user, clearLastSignIn]);

    const handleDismissPrompt = () => {
        setPromptVisible(false);
        setAvailableBackup(null);
    };

    const handleProceedToPassword = () => {
        setPromptVisible(false);
        setPassword('');
        setPasswordError(null);
        setShowPasswordText(false);
        setPasswordVisible(true);
    };

    const handleCancelPassword = () => {
        setPasswordVisible(false);
        setPassword('');
        setPasswordError(null);
        setAvailableBackup(null);
    };

    const handleExecuteRestore = async () => {
        if (!password.trim()) {
            setPasswordError('Please enter your backup password.');
            return;
        }

        if (!availableBackup) {
            setPasswordVisible(false);
            return;
        }

        setPasswordError(null);
        setIsRestoring(true);
        setRestoringMessage('Downloading backup from Google Drive...');

        let tempDownloadedUri: string | null = null;
        try {
            const token = await getValidGoogleAccessToken();
            if (!token) {
                throw new Error('Google Drive session expired. Please re-login.');
            }

            const rawUri = await downloadBackupFromDrive(token, availableBackup.id);
            if (!rawUri) {
                throw new Error('Could not download backup file from Google Drive.');
            }

            tempDownloadedUri = ensureAbsoluteUri(rawUri);
            setRestoringMessage('Decrypting & restoring data...');

            const encryptedContent = await readAsStringAsync(tempDownloadedUri, { encoding: EncodingType.UTF8 });
            
            let decryptedContent = '';
            try {
                decryptedContent = await decryptBackup(encryptedContent, password.trim());
            } catch {
                throw new Error('INCORRECT_PASSWORD');
            }

            if (!decryptedContent) {
                throw new Error('INCORRECT_PASSWORD');
            }

            const { settingsCount } = await restoreBackupPayload(decryptedContent);
            await Promise.all([
                syncScheduledPaymentNotifications().catch(() => {}),
                scheduleMonthlySalaryReminder(true).catch(() => {}),
                syncLastBackupTimestampFromDrive(token).catch(() => {}),
            ]);

            if (isMounted.current) {
                setIsRestoring(false);
                setPasswordVisible(false);
                setPassword('');
                setAvailableBackup(null);
            }

            Alert.alert(
                'Data Restored Successfully! ☁️',
                `All your accounts, transactions, and categories have been restored (${settingsCount} settings synced).`,
                [
                    {
                        text: 'OK',
                        onPress: () => {
                            router.replace({
                                pathname: APP_ROUTES.DASHBOARD,
                                params: { _refresh: String(Date.now()) },
                            });
                        }
                    }
                ]
            );
        } catch (err: any) {
            if (isMounted.current) {
                setIsRestoring(false);
            }
            if (err?.message === 'INCORRECT_PASSWORD') {
                setPasswordError('Incorrect password. Please verify and try again.');
            } else {
                Alert.alert('Restore Failed', err?.message || 'Unable to restore backup.');
                if (isMounted.current) {
                    setPasswordVisible(false);
                    setAvailableBackup(null);
                }
            }
        } finally {
            if (tempDownloadedUri) {
                deleteAsync(tempDownloadedUri, { idempotent: true }).catch(() => {});
            }
        }
    };

    const formattedDate = availableBackup
        ? new Date(getDriveBackupEffectiveTimestamp(availableBackup) || availableBackup.createdTime).toLocaleDateString(undefined, {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
          })
        : 'Recent Backup';

    return (
        <>
            {/* Step 1: Backup Found Prompt Modal */}
            <Modal
                visible={promptVisible}
                transparent
                animationType="fade"
                onRequestClose={handleDismissPrompt}
            >
                <View style={styles.backdrop}>
                    <Pressable style={StyleSheet.absoluteFill} onPress={handleDismissPrompt} />
                    <View style={[styles.dialogCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        <View style={[styles.iconCircle, { backgroundColor: isDark ? '#064e3b' : '#ecfdf5' }]}>
                            <MaterialCommunityIcons name="cloud-download" size={32} color={colors.success} />
                        </View>

                        <Text style={[styles.dialogTitle, { color: colors.text }]}>
                            Cloud Backup Found! ☁️
                        </Text>

                        <Text style={[styles.dialogDescription, { color: colors.textSecondary }]}>
                            We found an existing cloud backup for your Google account from:
                        </Text>

                        <View style={[styles.backupMetaBox, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}>
                            <MaterialCommunityIcons name="clock-outline" size={16} color={colors.primary} style={{ marginRight: 8 }} />
                            <Text style={[styles.backupMetaText, { color: colors.text }]}>
                                {formattedDate}
                            </Text>
                        </View>

                        <Text style={[styles.dialogSubDescription, { color: colors.textMuted }]}>
                            Would you like to restore your transactions, accounts, and categories to this device?
                        </Text>

                        <View style={styles.buttonRow}>
                            <TouchableOpacity
                                activeOpacity={0.7}
                                style={[styles.cancelBtn, { borderColor: colors.border }]}
                                onPress={handleDismissPrompt}
                            >
                                <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>
                                    Not Now
                                </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                activeOpacity={0.8}
                                style={[styles.confirmBtn, { backgroundColor: colors.primary }]}
                                onPress={handleProceedToPassword}
                            >
                                <MaterialCommunityIcons name="restore" size={18} color="#ffffff" style={{ marginRight: 6 }} />
                                <Text style={styles.confirmBtnText}>
                                    Restore Data
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* Step 2: Password Entry Modal */}
            <Modal
                visible={passwordVisible}
                transparent
                animationType="fade"
                onRequestClose={handleCancelPassword}
            >
                <KeyboardModalContainer active={passwordVisible} style={styles.backdrop}>
                    <Pressable style={StyleSheet.absoluteFill} onPress={isRestoring ? undefined : handleCancelPassword} />
                    <ScrollView
                        style={{ width: '100%' }}
                        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center' }}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                    >
                    <View style={[styles.dialogCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        {isRestoring ? (
                            <View style={{ alignItems: 'center', paddingVertical: 24 }}>
                                <ActivityIndicator size="large" color={colors.primary} style={{ marginBottom: 16 }} />
                                <Text style={[styles.dialogTitle, { color: colors.text, fontSize: 17 }]}>
                                    Restoring Data
                                </Text>
                                <Text style={[styles.dialogDescription, { color: colors.textSecondary, marginTop: 4 }]}>
                                    {restoringMessage}
                                </Text>
                            </View>
                        ) : (
                            <>
                                <View style={[styles.iconCircle, { backgroundColor: isDark ? '#1e1b4b' : '#eff6ff' }]}>
                                    <MaterialCommunityIcons name="lock-check" size={30} color={colors.primary} />
                                </View>

                                <Text style={[styles.dialogTitle, { color: colors.text }]}>
                                    Enter Backup Password
                                </Text>

                                <Text style={[styles.dialogDescription, { color: colors.textSecondary }]}>
                                    Enter the password used to encrypt this Google Drive backup to decrypt and restore your data.
                                </Text>

                                <View style={[styles.inputContainer, { backgroundColor: colors.surfaceVariant, borderColor: passwordError ? colors.error : colors.border }]}>
                                    <MaterialCommunityIcons name="key-variant" size={20} color={passwordError ? colors.error : colors.textSecondary} style={{ marginRight: 8 }} />
                                    <TextInput
                                        key={promptVisible ? 'auto-restore-pwd-open' : 'auto-restore-pwd-closed'}
                                        style={[styles.input, { color: colors.text }]}
                                        placeholder="Backup encryption password"
                                        placeholderTextColor={colors.textMuted}
                                        secureTextEntry={!showPasswordText}
                                        autoCapitalize="none"
                                        autoCorrect={false}
                                        spellCheck={false}
                                        defaultValue={password}
                                        onChangeText={(val) => {
                                            setPassword(val);
                                            if (passwordError) setPasswordError(null);
                                        }}
                                        onSubmitEditing={handleExecuteRestore}
                                    />
                                    <TouchableOpacity
                                        activeOpacity={0.7}
                                        onPress={() => setShowPasswordText(!showPasswordText)}
                                        style={{ padding: 4 }}
                                    >
                                        <MaterialCommunityIcons
                                            name={showPasswordText ? 'eye-off' : 'eye'}
                                            size={20}
                                            color={colors.textSecondary}
                                        />
                                    </TouchableOpacity>
                                </View>

                                {passwordError ? (
                                    <Text style={[styles.errorText, { color: colors.error }]}>
                                        {passwordError}
                                    </Text>
                                ) : null}

                                <View style={styles.buttonRow}>
                                    <TouchableOpacity
                                        activeOpacity={0.7}
                                        style={[styles.cancelBtn, { borderColor: colors.border }]}
                                        onPress={handleCancelPassword}
                                    >
                                        <Text style={[styles.cancelBtnText, { color: colors.textSecondary }]}>
                                            Cancel
                                        </Text>
                                    </TouchableOpacity>

                                    <TouchableOpacity
                                        activeOpacity={0.8}
                                        style={[styles.confirmBtn, { backgroundColor: colors.primary }]}
                                        onPress={handleExecuteRestore}
                                    >
                                        <MaterialCommunityIcons name="check" size={18} color="#ffffff" style={{ marginRight: 6 }} />
                                        <Text style={styles.confirmBtnText}>
                                            Decrypt & Restore
                                        </Text>
                                    </TouchableOpacity>
                                </View>
                            </>
                        )}
                    </View>
                    </ScrollView>
                </KeyboardModalContainer>
            </Modal>
        </>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    dialogCard: {
        width: '100%',
        maxWidth: 400,
        borderRadius: 22,
        padding: 24,
        alignItems: 'center',
        borderWidth: 1,
        elevation: 8,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.25,
        shadowRadius: 10,
    },
    iconCircle: {
        width: 60,
        height: 60,
        borderRadius: 30,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 16,
    },
    dialogTitle: {
        fontSize: 19,
        fontWeight: '900',
        textAlign: 'center',
        marginBottom: 8,
    },
    dialogDescription: {
        fontSize: 13,
        lineHeight: 19,
        textAlign: 'center',
        marginBottom: 14,
    },
    dialogSubDescription: {
        fontSize: 12,
        lineHeight: 17,
        textAlign: 'center',
        marginBottom: 20,
    },
    backupMetaBox: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        paddingHorizontal: 16,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 12,
        width: '100%',
    },
    backupMetaText: {
        fontSize: 13,
        fontWeight: '700',
    },
    inputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        width: '100%',
        height: 48,
        borderRadius: 12,
        borderWidth: 1,
        paddingHorizontal: 14,
        marginBottom: 8,
        marginTop: 4,
    },
    input: {
        flex: 1,
        fontSize: 14,
        height: '100%',
    },
    errorText: {
        fontSize: 12,
        fontWeight: '600',
        marginBottom: 12,
        alignSelf: 'flex-start',
        marginLeft: 4,
    },
    buttonRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 12,
        width: '100%',
        marginTop: 8,
    },
    cancelBtn: {
        flex: 1,
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cancelBtnText: {
        fontSize: 14,
        fontWeight: '700',
    },
    confirmBtn: {
        flex: 1.3,
        flexDirection: 'row',
        paddingVertical: 12,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    confirmBtnText: {
        color: '#ffffff',
        fontSize: 14,
        fontWeight: '800',
    },
});
