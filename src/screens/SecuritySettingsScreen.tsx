// src/screens/SecuritySettingsScreen.tsx
import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, View, TouchableOpacity, Alert, Platform } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Text, Dialog, Portal, Button, TextInput as PaperInput, Divider } from 'react-native-paper';
import { GlassSheenOverlay, NativeSwitch, getGlassCardStyle } from '../components/ui';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { AppIcon3D } from '../components/AppIcon3D';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { 
    isAppLockEnabled, enableAppLock, disableAppLock, verifyPinDetailed, 
    hasBiometricsEnrolled, triggerBiometricAuth 
} from '../services/SecurityLockService';

export default function SecuritySettingsScreen() {
    const isMounted = useRef(true);
    const insets = useSafeAreaInsets();
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { t } = useLanguage();
    const styles = React.useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    const [isCheckingStatus, setIsCheckingStatus] = useState(true);
    const [appLockEnabled, setAppLockEnabled] = useState(false);
    const [hasBiometrics, setHasBiometrics] = useState(false);

    const { isRunning: isProcessingPin, run: runPinAction } = useAsyncAction({
        busyMessage: 'Verifying security PIN...',
    });

    // Setup PIN Dialog
    const [showPinSetupDialog, setShowPinSetupDialog] = useState(false);
    const [setupPin, setSetupPin] = useState('');
    const [confirmSetupPin, setConfirmSetupPin] = useState('');

    // Change PIN Dialog
    const [showChangePinDialog, setShowChangePinDialog] = useState(false);
    const [oldPinEntry, setOldPinEntry] = useState('');
    const [newPinEntry, setNewPinEntry] = useState('');
    const [confirmNewPinEntry, setConfirmNewPinEntry] = useState('');

    // Disable PIN Dialog
    const [showDisablePinDialog, setShowDisablePinDialog] = useState(false);
    const [disablePinEntry, setDisablePinEntry] = useState('');

    useEffect(() => {
        isMounted.current = true;
        const checkStatus = async () => {
            try {
                const [locked, bioAvailable] = await Promise.all([
                    isAppLockEnabled(),
                    hasBiometricsEnrolled(),
                ]);
                if (isMounted.current) {
                    setAppLockEnabled(locked);
                    setHasBiometrics(bioAvailable);
                }
            } catch {
                // Keep defaults on hardware/store error
            } finally {
                if (isMounted.current) setIsCheckingStatus(false);
            }
        };
        checkStatus();
        return () => { isMounted.current = false; };
    }, []);

    const handleAppLockToggle = () => {
        if (isCheckingStatus) return;
        void runPinAction(async () => {
            if (appLockEnabled) {
                // Turning off: requires PIN verification
                if (hasBiometrics) {
                    const bioSuccess = await triggerBiometricAuth();
                    if (!isMounted.current) return;
                    if (bioSuccess) {
                        await disableAppLock();
                        if (isMounted.current) setAppLockEnabled(false);
                        return;
                    }
                }
                if (isMounted.current) setShowDisablePinDialog(true);
            } else {
                // Turning on: Setup new PIN
                setSetupPin('');
                setConfirmSetupPin('');
                setShowPinSetupDialog(true);
            }
        });
    };

    const handleConfirmPinSetup = () => {
        void runPinAction(async () => {
            if (setupPin.length < 4) {
                Alert.alert("Invalid PIN", "PIN must be at least 4 digits long.");
                return;
            }
            if (setupPin !== confirmSetupPin) {
                Alert.alert("PIN Mismatch", "The PIN entries do not match. Please try again.");
                return;
            }
            await enableAppLock(setupPin);
            if (!isMounted.current) return;
            setShowPinSetupDialog(false);
            setSetupPin('');
            setConfirmSetupPin('');
            setAppLockEnabled(true);
            Alert.alert("App Lock Enabled", "Your app is now protected with PIN and Biometric security.");
        });
    };

    const handleConfirmChangePin = () => {
        void runPinAction(async () => {
            const verification = await verifyPinDetailed(oldPinEntry);
            if (!isMounted.current) return;
            if (!verification.valid) {
                if (verification.locked) {
                    Alert.alert("Too Many Attempts", `Please wait ${verification.remainingSeconds}s before trying your PIN again.`);
                } else {
                    Alert.alert("Incorrect PIN", "The current PIN you entered is incorrect.");
                }
                return;
            }
            if (newPinEntry.length < 4) {
                Alert.alert("Invalid PIN", "New PIN must be at least 4 digits long.");
                return;
            }
            if (newPinEntry !== confirmNewPinEntry) {
                Alert.alert("PIN Mismatch", "The new PIN entries do not match.");
                return;
            }
            await enableAppLock(newPinEntry);
            if (!isMounted.current) return;
            setShowChangePinDialog(false);
            setOldPinEntry('');
            setNewPinEntry('');
            setConfirmNewPinEntry('');
            Alert.alert("PIN Updated", "Your security PIN has been successfully changed.");
        });
    };

    const handleConfirmDisablePin = () => {
        void runPinAction(async () => {
            const verification = await verifyPinDetailed(disablePinEntry);
            if (!isMounted.current) return;
            if (!verification.valid) {
                if (verification.locked) {
                    Alert.alert("Too Many Attempts", `Please wait ${verification.remainingSeconds}s before trying your PIN again.`);
                } else {
                    Alert.alert("Incorrect PIN", "The PIN you entered is incorrect.");
                }
                return;
            }
            await disableAppLock();
            if (!isMounted.current) return;
            setShowDisablePinDialog(false);
            setDisablePinEntry('');
            setAppLockEnabled(false);
            Alert.alert("App Lock Disabled", "App lock has been turned off.");
        });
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
            {/* Security Overview Status Card */}
            <View style={[styles.card, styles.heroCard, { backgroundColor: appLockEnabled ? (isDark ? '#062c22' : '#ecfdf5') : (isDark ? (colors.background === '#000000' ? '#0e1118' : '#1b1d24') : '#ffffff') }]}>
                <GlassSheenOverlay borderRadius={18} />
                <View style={styles.heroRow}>
                    <AppIcon3D 
                        name={appLockEnabled ? "shield" : "lock"} 
                        size="large" 
                        customColor={appLockEnabled ? colors.success : undefined} 
                    />
                    <View style={{ flex: 1, marginLeft: 14 }}>
                        <Text style={[styles.heroTitle, { color: colors.text }]}>
                            {isCheckingStatus ? "Checking Security..." : appLockEnabled ? "App Lock is Active" : "App Lock is Off"}
                        </Text>
                        <Text style={[styles.heroSubtitle, { color: colors.textSecondary }]}>
                            {isCheckingStatus
                                ? "Verifying PIN & biometric protection status..."
                                : appLockEnabled
                                    ? (hasBiometrics ? "Protected by PIN & Biometrics" : "Protected by Security PIN")
                                    : "Protect your financial data with PIN & Biometrics"}
                        </Text>
                    </View>
                </View>
            </View>

            {/* App Lock Settings Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>PIN & BIOMETRIC PROTECTION</Text>
            </View>

            <View style={styles.card}>
                <GlassSheenOverlay borderRadius={18} variant="subtle" />
                <View style={styles.settingItemRow}>
                    <AppIcon3D name="lock" size="small" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('security.appLock')}</Text>
                        <Text style={styles.settingSubtitle}>{t('security.appLockDesc')}</Text>
                    </View>
                    <NativeSwitch
                        value={appLockEnabled}
                        onValueChange={handleAppLockToggle}
                        color={colors.primary}
                        disabled={isCheckingStatus || isProcessingPin}
                    />
                </View>

                {appLockEnabled && (
                    <View>
                        <Divider style={styles.divider} />
                        <TouchableOpacity
                            activeOpacity={0.7}
                            style={styles.settingItemRow}
                            onPress={() => {
                                setOldPinEntry('');
                                setNewPinEntry('');
                                setConfirmNewPinEntry('');
                                setShowChangePinDialog(true);
                            }}
                        >
                            <AppIcon3D name="sparkles" size="small" customColor={colors.primary} />
                            <View style={{ flex: 1, marginHorizontal: 12 }}>
                                <Text style={styles.settingTitle}>{t('security.changePin')}</Text>
                                <Text style={styles.settingSubtitle}>Update your 4+ digit security passcode</Text>
                            </View>
                            <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                        </TouchableOpacity>

                        {hasBiometrics && (
                            <View>
                                <Divider style={styles.divider} />
                                <View style={styles.settingItemRow}>
                                    <AppIcon3D name="shield" size="small" customColor={colors.success} />
                                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                                        <Text style={styles.settingTitle}>{t('security.biometrics')}</Text>
                                        <Text style={styles.settingSubtitle}>{t('security.biometricsDesc')}</Text>
                                    </View>
                                    <View style={[styles.statusBadge, { backgroundColor: isDark ? colors.surfaceVariant : '#d1fae5' }]}>
                                        <Text style={[styles.statusBadgeText, { color: colors.success }]}>Active</Text>
                                    </View>
                                </View>
                            </View>
                        )}
                    </View>
                )}
            </View>

            {/* Privacy & Screen Protection Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>DATA PRIVACY</Text>
            </View>

            <View style={styles.card}>
                <GlassSheenOverlay borderRadius={18} variant="subtle" />
                <View style={styles.settingItemRow}>
                    <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#fef3c7' }]}>
                        <MaterialCommunityIcons name="eye-off-outline" size={22} color="#d97706" />
                    </View>
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>On-Device Data Privacy</Text>
                        <Text style={styles.settingSubtitle}>
                            Your financial records and balances are stored offline on this device, never on external servers
                        </Text>
                    </View>
                    <MaterialCommunityIcons name="check-circle" size={18} color={colors.success} />
                </View>

                <Divider style={styles.divider} />

                <View style={styles.settingItemRow}>
                    <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#e0f2fe' }]}>
                        <MaterialCommunityIcons name="shield-lock-outline" size={22} color="#0284c7" />
                    </View>
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>End-to-End Encrypted Backups</Text>
                        <Text style={styles.settingSubtitle}>
                            Backups exported to files or Google Drive are AES-256 encrypted
                        </Text>
                    </View>
                    <MaterialCommunityIcons name="check-circle" size={18} color={colors.success} />
                </View>
            </View>

            {/* PIN Setup Dialog */}
            <Portal>
                <Dialog visible={showPinSetupDialog} onDismiss={() => { if (!isProcessingPin) setShowPinSetupDialog(false); }} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>Set Security PIN</Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
                        <Text style={[styles.dialogDesc, { color: colors.textSecondary }]}>
                            Create a PIN with at least 4 digits to lock CleverCash.
                        </Text>
                        <PaperInput
                            key={showPinSetupDialog ? 'pin-setup-1' : 'pin-setup-1-c'}
                            label="New PIN"
                            defaultValue=""
                            onChangeText={setSetupPin}
                            keyboardType="number-pad"
                            autoCorrect={false}
                            spellCheck={false}
                            secureTextEntry
                            maxLength={8}
                            mode="outlined"
                            style={styles.input}
                        />
                        <PaperInput
                            key={showPinSetupDialog ? 'pin-setup-2' : 'pin-setup-2-c'}
                            label="Confirm New PIN"
                            defaultValue=""
                            onChangeText={setConfirmSetupPin}
                            keyboardType="number-pad"
                            autoCorrect={false}
                            spellCheck={false}
                            secureTextEntry
                            maxLength={8}
                            mode="outlined"
                            style={[styles.input, { marginTop: 10 }]}
                        />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button disabled={isProcessingPin} onPress={() => setShowPinSetupDialog(false)}>Cancel</Button>
                        <Button
                            mode="contained"
                            buttonColor={colors.primary}
                            textColor={colors.onPrimary}
                            loading={isProcessingPin}
                            disabled={isProcessingPin}
                            onPress={handleConfirmPinSetup}
                            style={{ marginLeft: 8 }}
                        >
                            {isProcessingPin ? 'Saving...' : 'Set PIN'}
                        </Button>
                    </Dialog.Actions>
                </Dialog>

                {/* Change PIN Dialog */}
                <Dialog visible={showChangePinDialog} onDismiss={() => { if (!isProcessingPin) setShowChangePinDialog(false); }} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>Change Security PIN</Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
                        <PaperInput
                            key={showChangePinDialog ? 'change-pin-1' : 'change-pin-1-c'}
                            label="Current PIN"
                            defaultValue=""
                            onChangeText={setOldPinEntry}
                            keyboardType="number-pad"
                            autoCorrect={false}
                            spellCheck={false}
                            secureTextEntry
                            maxLength={8}
                            mode="outlined"
                            style={styles.input}
                        />
                        <PaperInput
                            key={showChangePinDialog ? 'change-pin-2' : 'change-pin-2-c'}
                            label="New PIN"
                            defaultValue=""
                            onChangeText={setNewPinEntry}
                            keyboardType="number-pad"
                            autoCorrect={false}
                            spellCheck={false}
                            secureTextEntry
                            maxLength={8}
                            mode="outlined"
                            style={[styles.input, { marginTop: 10 }]}
                        />
                        <PaperInput
                            key={showChangePinDialog ? 'change-pin-3' : 'change-pin-3-c'}
                            label="Confirm New PIN"
                            defaultValue=""
                            onChangeText={setConfirmNewPinEntry}
                            keyboardType="number-pad"
                            autoCorrect={false}
                            spellCheck={false}
                            secureTextEntry
                            maxLength={8}
                            mode="outlined"
                            style={[styles.input, { marginTop: 10 }]}
                        />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button disabled={isProcessingPin} onPress={() => setShowChangePinDialog(false)}>Cancel</Button>
                        <Button
                            mode="contained"
                            buttonColor={colors.primary}
                            textColor={colors.onPrimary}
                            loading={isProcessingPin}
                            disabled={isProcessingPin}
                            onPress={handleConfirmChangePin}
                            style={{ marginLeft: 8 }}
                        >
                            {isProcessingPin ? 'Updating...' : 'Update PIN'}
                        </Button>
                    </Dialog.Actions>
                </Dialog>

                {/* Disable PIN Dialog */}
                <Dialog visible={showDisablePinDialog} onDismiss={() => { if (!isProcessingPin) setShowDisablePinDialog(false); }} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>Enter Current PIN</Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
                        <Text style={[styles.dialogDesc, { color: colors.textSecondary }]}>
                            Enter your security PIN to confirm turning off App Lock.
                        </Text>
                        <PaperInput
                            key={showDisablePinDialog ? 'disable-pin' : 'disable-pin-c'}
                            label="Security PIN"
                            defaultValue=""
                            onChangeText={setDisablePinEntry}
                            keyboardType="number-pad"
                            autoCorrect={false}
                            spellCheck={false}
                            secureTextEntry
                            maxLength={8}
                            mode="outlined"
                            style={styles.input}
                        />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button disabled={isProcessingPin} onPress={() => setShowDisablePinDialog(false)}>Cancel</Button>
                        <Button
                            mode="contained"
                            buttonColor={colors.error}
                            loading={isProcessingPin}
                            disabled={isProcessingPin}
                            onPress={handleConfirmDisablePin}
                            style={{ marginLeft: 8 }}
                        >
                            {isProcessingPin ? 'Verifying...' : 'Turn Off'}
                        </Button>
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
    heroCard: {
        marginHorizontal: 16,
        marginBottom: 8,
        padding: 16,
        borderRadius: 20,
    },
    heroRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    heroIconBox: {
        width: 54,
        height: 54,
        borderRadius: 27,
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
        width: 38,
        height: 38,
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
    statusBadge: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    statusBadgeText: {
        fontSize: 11,
        fontWeight: '800',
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
});
