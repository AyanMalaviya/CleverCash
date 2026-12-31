// src/components/PayViaUpiModal.tsx
import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
    View,
    StyleSheet,
    Modal,
    Pressable,
    TouchableOpacity,
    TextInput,
    ScrollView,
    Alert,
    Platform,
    ToastAndroid,
    Switch,
} from 'react-native';
import { Text, IconButton, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme, AppColors } from '../context/ThemeContext';
import { GlassSheenOverlay, KeyboardModalContainer, getGlassCardStyle } from './ui';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { Account, Category } from '../types/database';
import { CategoryIcon } from './CategoryIcon';
import { UpiLogo } from './UpiLogo';
import { UpiQrScannerModal } from './UpiQrScannerModal';
import {
    getUpiValidationStatus,
    getRecentUpiPayees,
    saveRecentUpiPayee,
    POPULAR_UPI_HANDLES,
    UPI_APPS,
    UpiAppId,
    RecentUpiPayee,
    launchUpiAppDirect,
    executeUpiPayment,
    handleUpiFailureRecovery,
    getInstalledUpiAppIds,
    ParsedUpiData,
    PendingUpiPayment,
    savePendingUpiPayment,
    getPendingUpiPayment,
    clearPendingUpiPayment,
} from '../services/UpiService';

export interface QrUpiBadgeButtonProps {
    onPress: () => void;
    testID?: string;
    compact?: boolean;
}

/**
 * Compact combined QR + UPI icon pill (QR icon + UPI logo only, minimal footprint).
 */
export const QrUpiBadgeButton: React.FC<QrUpiBadgeButtonProps> = ({
    onPress,
    testID = 'qr-upi-badge-btn',
    compact = false,
}) => {
    const { isDark } = useAppTheme();

    return (
        <TouchableOpacity
            testID={testID}
            activeOpacity={0.75}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel="Scan QR and Pay via UPI"
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: compact ? 5 : 6,
                paddingHorizontal: compact ? 9 : 11,
                paddingVertical: compact ? 5 : 6,
                borderRadius: 999,
                backgroundColor: isDark ? 'rgba(16, 185, 129, 0.16)' : '#ecfdf5',
                borderWidth: 1,
                borderColor: isDark ? 'rgba(16, 185, 129, 0.45)' : '#6ee7b7',
            }}
        >
            <MaterialCommunityIcons
                name="qrcode-scan"
                size={compact ? 15 : 16}
                color={isDark ? '#34d399' : '#059669'}
            />
            <View
                style={{
                    width: 1,
                    height: compact ? 12 : 14,
                    backgroundColor: isDark ? 'rgba(52, 211, 153, 0.35)' : '#a7f3d0',
                }}
            />
            <UpiLogo
                size={compact ? 14 : 15}
                variant="full"
                textColor={isDark ? '#d1fae5' : '#065f46'}
            />
        </TouchableOpacity>
    );
};

export interface PayViaUpiPrefill {
    upiId?: string;
    payeeName?: string;
    amount?: string;
    note?: string;
    accountId?: number;
    categoryId?: number | null;
    key?: number;
}

export interface PayViaUpiModalProps {
    visible: boolean;
    scannerVisible: boolean;
    onCloseUpi: () => void;
    onOpenScanner: () => void;
    onCloseScanner: () => void;
    onOpenUpiFromScanner: () => void;
    accounts: Account[];
    categories: Category[];
    initialAmount?: string;
    initialTitle?: string;
    initialAccountId?: number | null;
    initialCategoryId?: number | null;
    overridePrefill?: PayViaUpiPrefill | null;
    onPendingCreated?: (pending: PendingUpiPayment) => void;
    onAfterLaunch?: () => void;
}

export const PayViaUpiModal: React.FC<PayViaUpiModalProps> = ({
    visible,
    scannerVisible,
    onCloseUpi,
    onOpenScanner,
    onCloseScanner,
    onOpenUpiFromScanner,
    accounts,
    categories,
    initialAmount,
    initialTitle,
    initialAccountId,
    initialCategoryId,
    overridePrefill,
    onPendingCreated,
    onAfterLaunch,
}) => {
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { formatAmount } = useCurrency();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    const isMounted = useRef(true);
    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    const [upiPayeeId, setUpiPayeeId] = useState('');
    const [upiPayeeName, setUpiPayeeName] = useState('');
    const [upiAmount, setUpiAmount] = useState('');
    const [upiNote, setUpiNote] = useState('');
    const [quickUpiAmountKey, setQuickUpiAmountKey] = useState(0);
    const [quickUpiHandleKey, setQuickUpiHandleKey] = useState(0);
    const [upiSelectedAccountId, setUpiSelectedAccountId] = useState<number | null>(null);
    const [upiSelectedCategoryId, setUpiSelectedCategoryId] = useState<number | null>(null);
    const [isProcessingUpi, setIsProcessingUpi] = useState(false);
    const [recentUpiPayeesList, setRecentUpiPayeesList] = useState<RecentUpiPayee[]>([]);
    const [scannedQrData, setScannedQrData] = useState<ParsedUpiData | null>(null);
    const [prefillAmountInUpi, setPrefillAmountInUpi] = useState(false);

    const installedUpiSet = useMemo(() => {
        if (!visible) return new Set<UpiAppId>();
        return new Set<UpiAppId>(getInstalledUpiAppIds());
    }, [visible]);

    const orderedUpiApps = useMemo(() => {
        if (installedUpiSet.size === 0) return UPI_APPS;
        const generic = UPI_APPS.filter((a) => a.id === 'generic');
        const installed = UPI_APPS.filter((a) => a.id !== 'generic' && installedUpiSet.has(a.id));
        const others = UPI_APPS.filter((a) => a.id !== 'generic' && !installedUpiSet.has(a.id));
        return [...generic, ...installed, ...others];
    }, [installedUpiSet]);

    const prevVisibleRef = useRef(false);

    useEffect(() => {
        const justOpened = visible && !prevVisibleRef.current;
        prevVisibleRef.current = visible;
        if (!justOpened) return;

        let active = true;
        Promise.resolve().then(async () => {
            if (!active || !isMounted.current) return;

            if (overridePrefill) {
                if (overridePrefill.upiId !== undefined) setUpiPayeeId(overridePrefill.upiId);
                if (overridePrefill.payeeName !== undefined) setUpiPayeeName(overridePrefill.payeeName);
                if (overridePrefill.amount !== undefined) setUpiAmount(overridePrefill.amount);
                if (overridePrefill.note !== undefined) setUpiNote(overridePrefill.note);
                if (overridePrefill.accountId) setUpiSelectedAccountId(overridePrefill.accountId);
                if (overridePrefill.categoryId !== undefined) setUpiSelectedCategoryId(overridePrefill.categoryId);
                setQuickUpiHandleKey((k) => k + 1);
                setQuickUpiAmountKey((k) => k + 1);
            } else {
                const nonIou = accounts.filter((a) => a.type !== 'IOU');
                const preferredAcc =
                    (initialAccountId ? nonIou.find((a) => a.id === initialAccountId) : null) ||
                    nonIou.find((a) => a.type === 'BANK') ||
                    nonIou[0] ||
                    null;
                if (preferredAcc) {
                    setUpiSelectedAccountId(preferredAcc.id);
                }

                if (initialCategoryId) {
                    setUpiSelectedCategoryId(initialCategoryId);
                } else if (categories.length > 0 && !upiSelectedCategoryId) {
                    setUpiSelectedCategoryId(categories[0].id);
                }

                if (!scannedQrData) {
                    if (initialAmount && initialAmount.trim()) {
                        setUpiAmount(initialAmount.trim());
                        setQuickUpiAmountKey((k) => k + 1);
                    }
                    if (initialTitle && initialTitle.trim() && !upiNote.trim()) {
                        setUpiNote(initialTitle.trim());
                        setQuickUpiHandleKey((k) => k + 1);
                    }
                }
            }

            try {
                const payees = await getRecentUpiPayees();
                if (active && isMounted.current) {
                    setRecentUpiPayeesList(payees);
                }
            } catch {
                // ignore
            }
        });

        return () => {
            active = false;
        };
    }, [visible, accounts, categories, initialAccountId, initialTitle, initialCategoryId, initialAmount, overridePrefill, scannedQrData, upiNote, upiSelectedCategoryId]);

    const handleQrScanSuccess = useCallback(
        (data: ParsedUpiData) => {
            setQuickUpiHandleKey((k) => k + 1);
            setQuickUpiAmountKey((k) => k + 1);
            setScannedQrData(data);
            if (data.upiId) setUpiPayeeId(data.upiId);
            if (data.name) setUpiPayeeName(data.name);
            if (data.amount && !isNaN(data.amount) && data.amount > 0) {
                setUpiAmount(String(data.amount));
            }
            if (data.note) setUpiNote(data.note);

            if (!upiSelectedAccountId) {
                const nonIouAccounts = accounts.filter((a) => a.type !== 'IOU');
                const defaultAcc = nonIouAccounts.find((a) => a.type === 'BANK') || nonIouAccounts[0];
                if (defaultAcc) setUpiSelectedAccountId(defaultAcc.id);
            }
            if (!upiSelectedCategoryId && categories.length > 0) {
                setUpiSelectedCategoryId(categories[0].id);
            }

            onCloseScanner();
            onOpenUpiFromScanner();
        },
        [accounts, categories, upiSelectedAccountId, upiSelectedCategoryId, onCloseScanner, onOpenUpiFromScanner]
    );

    const handleUpiPayeeTextChange = useCallback((text: string) => {
        setUpiPayeeId(text);
        setScannedQrData((prev) =>
            prev && prev.upiId.trim().toLowerCase() === text.trim().toLowerCase() ? prev : null
        );
    }, []);

    const handleApplyUpiHandle = useCallback((handle: string) => {
        setScannedQrData(null);
        setQuickUpiHandleKey((k) => k + 1);
        setUpiPayeeId((prev) => {
            const clean = prev.trim();
            if (!clean) return handle;
            if (clean.includes('@')) {
                const base = clean.split('@')[0];
                return `${base}${handle}`;
            }
            return `${clean}${handle}`;
        });
    }, []);

    const handleSelectRecentPayee = useCallback((payee: RecentUpiPayee) => {
        setScannedQrData(null);
        setQuickUpiHandleKey((k) => k + 1);
        setUpiPayeeId(payee.upiId);
        if (payee.name) {
            setUpiPayeeName(payee.name);
        }
    }, []);

    const handleAddQuickAmount = useCallback((delta: number) => {
        setQuickUpiAmountKey((k) => k + 1);
        setUpiAmount((prev) => {
            const current = parseFloat(prev) || 0;
            return String(current + delta);
        });
    }, []);

    const launchAndHandleUpiPayment = useCallback(
        async (targetApp: UpiAppId, omitAmount: boolean = false) => {
            const numAmount = parseFloat(upiAmount);
            const cleanUpi = upiPayeeId.trim();
            const hasUpiId = cleanUpi.length > 0;
            const selectedAcc = accounts.find((a) => a.id === upiSelectedAccountId);
            const selectedCat = categories.find((c) => c.id === upiSelectedCategoryId);
            const cleanName = upiPayeeName.trim() || (hasUpiId ? cleanUpi.split('@')[0] : 'UPI Payment');
            const cleanNote = upiNote.trim() || 'CleverCash Payment';

            const paymentSnapshot: PendingUpiPayment = {
                amount: numAmount,
                accountId: upiSelectedAccountId!,
                accountName: selectedAcc?.name || 'Bank',
                categoryId: upiSelectedCategoryId,
                categoryName: selectedCat?.name || 'Expense',
                payeeName: cleanName,
                upiId: cleanUpi,
                note: cleanNote,
                timestamp: Date.now(),
            };

            await savePendingUpiPayment(paymentSnapshot);

            if (hasUpiId) {
                await saveRecentUpiPayee(cleanUpi, cleanName);
            }

            const activeQr = scannedQrData;

            onCloseUpi();
            setScannedQrData(null);
            setPrefillAmountInUpi(false);
            setUpiPayeeId('');
            setUpiPayeeName('');
            setUpiAmount('');
            setUpiNote('');

            if (hasUpiId) {
                const res = await executeUpiPayment({
                    upiId: cleanUpi,
                    name: cleanName,
                    amount: numAmount,
                    note: cleanNote,
                    targetApp,
                    omitAmount,
                    prefillUnsignedAmount: !omitAmount && prefillAmountInUpi,
                    scannedQr: activeQr,
                });

                if (!res.launched) {
                    Alert.alert(
                        'Cannot Open UPI',
                        'No UPI app could process this link. You can still confirm and record this transaction if paid outside.',
                        [
                            { text: 'Cancel', style: 'cancel', onPress: () => clearPendingUpiPayment() },
                            {
                                text: 'Record in Ledger',
                                style: 'default',
                                onPress: async () => {
                                    const pending = await getPendingUpiPayment();
                                    if (pending) onPendingCreated?.(pending);
                                },
                            },
                        ]
                    );
                    return;
                }

                if (res.status === 'FAILURE') {
                    await clearPendingUpiPayment();
                    await handleUpiFailureRecovery({
                        upiId: cleanUpi,
                        payeeName: cleanName,
                        amount: numAmount,
                        note: cleanNote,
                        targetApp,
                        alreadyOmittedAmount: Boolean(res.omittedUnsignedAmount || omitAmount),
                        onBeforeRetryWithoutAmount: async () => {
                            await savePendingUpiPayment({ ...paymentSnapshot, timestamp: Date.now() });
                        },
                    });
                    return;
                }

                if (res.signedAmountNotPrefilled && Platform.OS === 'android') {
                    ToastAndroid.show(`Verified merchant QR opened — confirm ₹${numAmount} in UPI app.`, ToastAndroid.LONG);
                } else if (res.omittedUnsignedAmount && Platform.OS === 'android') {
                    ToastAndroid.show(
                        cleanUpi.includes('@')
                            ? `Recipient ready — enter ₹${numAmount.toFixed(2)} in UPI app (safe P2P mode).`
                            : `UPI number copied — enter ₹${numAmount.toFixed(2)} inside UPI app.`,
                        ToastAndroid.LONG
                    );
                } else if (Platform.OS === 'android') {
                    ToastAndroid.show('Opening UPI app... Confirm payment when you return.', ToastAndroid.SHORT);
                }
            } else {
                const opened = await launchUpiAppDirect(targetApp);
                if (!opened) {
                    Alert.alert(
                        'UPI App Not Found',
                        'Could not find that UPI app installed on this device.'
                    );
                } else if (Platform.OS === 'android') {
                    ToastAndroid.show('Opening UPI app... Confirm payment when you return.', ToastAndroid.SHORT);
                }
            }

            onAfterLaunch?.();
        },
        [
            upiAmount,
            upiSelectedAccountId,
            upiPayeeId,
            upiPayeeName,
            upiNote,
            upiSelectedCategoryId,
            accounts,
            categories,
            scannedQrData,
            prefillAmountInUpi,
            onCloseUpi,
            onPendingCreated,
            onAfterLaunch,
        ]
    );

    const validateCleanUpiBeforeLaunch = useCallback((rawUpi: string): boolean => {
        const cleanUpi = rawUpi.trim();
        if (!cleanUpi) return true;
        const status = getUpiValidationStatus(cleanUpi);
        if (status === 'missing_handle') {
            Alert.alert(
                'Missing Bank Handle',
                `Your UPI ID seems to be missing a bank handle. Please tap one of the shortcuts below (such as ${cleanUpi}@okhdfcbank or ${cleanUpi}@paytm).`
            );
            return false;
        }
        if (status === 'invalid') {
            Alert.alert(
                'Invalid UPI ID',
                'Please enter a valid UPI ID (e.g., name@okhdfcbank) or a 10-digit UPI number without spaces.'
            );
            return false;
        }
        return true;
    }, []);

    const handleExecuteUpiPayment = useCallback(async () => {
        const numAmount = parseFloat(upiAmount);
        if (isNaN(numAmount) || numAmount <= 0) {
            Alert.alert(t('common.error') || 'Error', t('dashboard.invalidAmount') || 'Please enter an amount greater than 0');
            return;
        }
        if (!upiSelectedAccountId) {
            Alert.alert(t('common.error') || 'Error', t('dashboard.noAccountSelected') || 'Please select an account to pay from');
            return;
        }

        if (!validateCleanUpiBeforeLaunch(upiPayeeId)) {
            return;
        }

        setIsProcessingUpi(true);
        try {
            await launchAndHandleUpiPayment('generic');
        } catch (e: any) {
            Alert.alert('Payment Error', e.message || 'Failed to process payment');
        } finally {
            if (isMounted.current) setIsProcessingUpi(false);
        }
    }, [upiAmount, upiSelectedAccountId, upiPayeeId, t, validateCleanUpiBeforeLaunch, launchAndHandleUpiPayment]);

    const handleLaunchDirectUpiApp = useCallback(
        async (appId: UpiAppId) => {
            const numAmount = parseFloat(upiAmount);
            const hasAmountAndAccount = !isNaN(numAmount) && numAmount > 0 && upiSelectedAccountId;

            if (hasAmountAndAccount) {
                if (!validateCleanUpiBeforeLaunch(upiPayeeId)) {
                    return;
                }
                await launchAndHandleUpiPayment(appId);
            } else {
                const opened = await launchUpiAppDirect(appId);
                if (!opened) {
                    Alert.alert('App Not Installed', 'Could not find that UPI app installed on this device.');
                }
            }
        },
        [upiAmount, upiSelectedAccountId, upiPayeeId, validateCleanUpiBeforeLaunch, launchAndHandleUpiPayment]
    );

    return (
        <>
            <Modal
                visible={visible}
                animationType="slide"
                transparent={true}
                onRequestClose={() => {
                    if (!isProcessingUpi) onCloseUpi();
                }}
            >
                <KeyboardModalContainer active={visible} style={{ justifyContent: 'flex-end' }}>
                <Pressable
                    style={styles.modalBackdrop}
                    onPress={() => {
                        if (!isProcessingUpi) onCloseUpi();
                    }}
                />
                <View style={[styles.bottomSheetContainer, { maxHeight: '92%', paddingBottom: Math.max(insets.bottom, 16) }]}>
                    <GlassSheenOverlay borderRadius={24} variant="subtle" />
                    <View style={styles.modalHandleBar} />

                    {/* HEADER */}
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: '#10b981', alignItems: 'center', justifyContent: 'center' }}>
                                <MaterialCommunityIcons name="lightning-bolt" size={22} color="#ffffff" />
                            </View>
                            <View>
                                <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text, fontSize: 17 }}>
                                    {t('dashboard.upiModalTitle') || 'Pay via UPI'}
                                </Text>
                                <Text variant="bodySmall" style={{ color: colors.textSecondary, fontSize: 11 }}>
                                    {t('dashboard.upiModalSubtitle') || 'Initiate payment & record to ledger'}
                                </Text>
                            </View>
                        </View>
                        <IconButton
                            icon="close"
                            size={20}
                            iconColor={colors.textSecondary}
                            style={{ margin: 0 }}
                            disabled={isProcessingUpi}
                            onPress={onCloseUpi}
                        />
                    </View>

                    <ScrollView
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={{ paddingBottom: 24 }}
                    >
                        {/* TOP SCAN QR SHORTCUT */}
                        <TouchableOpacity
                            activeOpacity={0.7}
                            style={styles.scanQrTopBtn}
                            onPress={() => {
                                onCloseUpi();
                                onOpenScanner();
                            }}
                        >
                            <MaterialCommunityIcons name="qrcode-scan" size={20} color={isDark ? '#34d399' : '#059669'} />
                            <Text style={styles.scanQrTopBtnText}>
                                {t('dashboard.scanQrBtn') || 'Scan Any UPI QR Code'}
                            </Text>
                        </TouchableOpacity>

                        {/* RECENT PAYEES (if any) */}
                        {recentUpiPayeesList.length > 0 && (
                            <View style={{ marginBottom: 14 }}>
                                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.textSecondary, letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 6 }}>
                                    {t('dashboard.recentPayees') || 'Recent Payees'}
                                </Text>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexDirection: 'row' }}>
                                    {recentUpiPayeesList.map((payee) => (
                                        <TouchableOpacity
                                            key={payee.upiId}
                                            activeOpacity={0.7}
                                            style={[
                                                styles.upiRecentChip,
                                                upiPayeeId.toLowerCase() === payee.upiId.toLowerCase() && {
                                                    borderColor: isDark ? '#818cf8' : colors.primary,
                                                    backgroundColor: isDark ? 'rgba(99, 102, 241, 0.25)' : '#e0e7ff',
                                                },
                                            ]}
                                            onPress={() => handleSelectRecentPayee(payee)}
                                        >
                                            <MaterialCommunityIcons name="account-arrow-right-outline" size={14} color={colors.primary} />
                                            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                                                {payee.name || payee.upiId.split('@')[0]}
                                            </Text>
                                        </TouchableOpacity>
                                    ))}
                                </ScrollView>
                            </View>
                        )}

                        {/* PAYEE UPI ID / VPA */}
                        <View style={{ marginBottom: 12 }}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                                    {t('dashboard.upiIdLabel') || 'Payee UPI ID / VPA'}
                                </Text>
                                <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                    (Optional if scanning)
                                </Text>
                            </View>
                            <TextInput
                                key={`upi-payee-${quickUpiHandleKey}`}
                                defaultValue={upiPayeeId}
                                onChangeText={handleUpiPayeeTextChange}
                                placeholder={t('dashboard.upiIdPlaceholder') || 'e.g. merchant@upi or 9876543210@paytm (or leave blank)'}
                                placeholderTextColor={colors.textMuted}
                                autoCapitalize="none"
                                autoCorrect={false}
                                spellCheck={false}
                                style={styles.upiInputBox}
                            />

                            {(() => {
                                const status = getUpiValidationStatus(upiPayeeId);
                                if (status === 'valid') {
                                    return (
                                        <View style={styles.upiValidationBox}>
                                            <MaterialCommunityIcons name="check-circle" size={14} color="#10b981" />
                                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#10b981' }}>
                                                {t('dashboard.validUpi') || 'Valid UPI ID format'}
                                            </Text>
                                        </View>
                                    );
                                }
                                if (status === 'missing_handle') {
                                    return (
                                        <View style={styles.upiValidationBox}>
                                            <MaterialCommunityIcons name="information" size={14} color="#f59e0b" />
                                            <Text style={{ fontSize: 11, fontWeight: '600', color: '#f59e0b' }}>
                                                {t('dashboard.missingHandleTip') || 'Tap a bank handle below to complete'}
                                            </Text>
                                        </View>
                                    );
                                }
                                if (status === 'invalid') {
                                    return (
                                        <View style={styles.upiValidationBox}>
                                            <MaterialCommunityIcons name="alert-circle-outline" size={14} color="#ef4444" />
                                            <Text style={{ fontSize: 11, fontWeight: '600', color: '#ef4444' }}>
                                                {t('dashboard.invalidUpiFormat') || 'Check for spaces or typos'}
                                            </Text>
                                        </View>
                                    );
                                }
                                return (
                                    <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 4 }}>
                                        {t('dashboard.upiOptionalHint') || 'Optional if scanning QR or opening app directly'}
                                    </Text>
                                );
                            })()}

                            {/* Popular UPI Handles */}
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexDirection: 'row', marginTop: 6 }}>
                                {POPULAR_UPI_HANDLES.map((handle) => (
                                    <TouchableOpacity
                                        key={handle}
                                        activeOpacity={0.7}
                                        style={styles.upiHandleChip}
                                        onPress={() => handleApplyUpiHandle(handle)}
                                    >
                                        <Text style={styles.upiHandleChipText}>{handle}</Text>
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>
                        </View>

                        {/* PAYEE NAME (OPTIONAL) */}
                        <View style={{ marginBottom: 12 }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 6 }}>
                                {t('dashboard.payeeNameLabel') || 'Payee Name (Optional)'}
                            </Text>
                            <TextInput
                                key={`upi-payee-name-${quickUpiHandleKey}`}
                                defaultValue={upiPayeeName}
                                onChangeText={setUpiPayeeName}
                                placeholder={t('dashboard.payeeNamePlaceholder') || 'e.g. Grocery Store, Rahul'}
                                placeholderTextColor={colors.textMuted}
                                autoCorrect={false}
                                spellCheck={false}
                                style={styles.upiInputBox}
                            />
                        </View>

                        {/* AMOUNT */}
                        <View style={{ marginBottom: 14 }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 6 }}>
                                {t('dashboard.amountLabel') || 'Amount'} *
                            </Text>
                            <View style={[styles.upiInputBox, { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 }]}>
                                <Text style={{ fontSize: 24, fontWeight: '900', color: '#10b981', marginRight: 6 }}>₹</Text>
                                <TextInput
                                    key={`upi-amt-${quickUpiAmountKey}`}
                                    defaultValue={upiAmount}
                                    onChangeText={setUpiAmount}
                                    placeholder="0.00"
                                    placeholderTextColor={colors.textMuted}
                                    keyboardType="decimal-pad"
                                    autoCorrect={false}
                                    spellCheck={false}
                                    style={styles.upiAmountInput}
                                />
                            </View>

                            {/* Quick Amount Add Pills */}
                            <View style={{ flexDirection: 'row', marginTop: 8, flexWrap: 'wrap', gap: 6 }}>
                                {[50, 100, 200, 500, 1000].map((amt) => (
                                    <TouchableOpacity
                                        key={amt}
                                        activeOpacity={0.7}
                                        style={styles.quickAmountBtn}
                                        onPress={() => handleAddQuickAmount(amt)}
                                    >
                                        <Text style={styles.quickAmountBtnText}>+₹{amt}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </View>

                        {/* DEBITED FROM ACCOUNT */}
                        <View style={{ marginBottom: 14 }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 6 }}>
                                {t('dashboard.paidFromAccount') || 'Paid From Account'} *
                            </Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexDirection: 'row' }}>
                                {accounts
                                    .filter((a) => a.type !== 'IOU')
                                    .map((acc) => {
                                        const isSelected = upiSelectedAccountId === acc.id;
                                        return (
                                            <TouchableOpacity
                                                key={acc.id}
                                                activeOpacity={0.8}
                                                onPress={() => setUpiSelectedAccountId(acc.id)}
                                                style={[
                                                    {
                                                        flexDirection: 'row',
                                                        alignItems: 'center',
                                                        paddingHorizontal: 12,
                                                        paddingVertical: 8,
                                                        borderRadius: 12,
                                                        marginRight: 8,
                                                        borderWidth: 1.5,
                                                        gap: 6,
                                                    },
                                                    isSelected
                                                        ? {
                                                              backgroundColor: isDark ? '#6366f1' : colors.primary,
                                                              borderColor: isDark ? '#818cf8' : colors.primary,
                                                          }
                                                        : {
                                                              backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
                                                              borderColor: colors.border,
                                                          },
                                                ]}
                                            >
                                                <MaterialCommunityIcons
                                                    name={
                                                        acc.type === 'CASH'
                                                            ? 'cash'
                                                            : acc.type === 'CREDIT'
                                                            ? 'credit-card-outline'
                                                            : 'bank'
                                                    }
                                                    size={16}
                                                    color={isSelected ? '#ffffff' : isDark ? colors.text : colors.textSecondary}
                                                />
                                                <Text
                                                    style={{
                                                        fontSize: 12,
                                                        fontWeight: '800',
                                                        color: isSelected ? '#ffffff' : colors.text,
                                                    }}
                                                >
                                                    {acc.name}
                                                </Text>
                                                <Text
                                                    style={{
                                                        fontSize: 11,
                                                        fontWeight: '700',
                                                        color: isSelected ? (isDark ? '#e0e7ff' : '#f0f0ff') : colors.textSecondary,
                                                    }}
                                                >
                                                    ({formatAmount(acc.balance)})
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                            </ScrollView>
                        </View>

                        {/* CATEGORY */}
                        <View style={{ marginBottom: 14 }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 6 }}>
                                {t('dashboard.categoryLabel') || 'Category'}
                            </Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexDirection: 'row' }}>
                                {categories.map((cat) => {
                                    const isSelected = upiSelectedCategoryId === cat.id;
                                    return (
                                        <TouchableOpacity
                                            key={cat.id}
                                            activeOpacity={0.8}
                                            onPress={() => setUpiSelectedCategoryId(cat.id)}
                                            style={[
                                                {
                                                    flexDirection: 'row',
                                                    alignItems: 'center',
                                                    paddingHorizontal: 10,
                                                    paddingVertical: 7,
                                                    borderRadius: 10,
                                                    marginRight: 8,
                                                    borderWidth: 1,
                                                    gap: 6,
                                                },
                                                isSelected
                                                    ? {
                                                          backgroundColor: isDark ? '#6366f1' : colors.primary,
                                                          borderColor: isDark ? '#818cf8' : colors.primary,
                                                      }
                                                    : {
                                                          backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
                                                          borderColor: colors.border,
                                                      },
                                            ]}
                                        >
                                            <CategoryIcon
                                                icon={cat.icon || 'tag'}
                                                color={isSelected ? '#ffffff' : cat.color || colors.primary}
                                                size={14}
                                            />
                                            <Text
                                                style={{
                                                    fontSize: 12,
                                                    fontWeight: '700',
                                                    color: isSelected ? '#ffffff' : colors.text,
                                                }}
                                            >
                                                {cat.name}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        </View>

                        {/* NOTE / REMARKS */}
                        <View style={{ marginBottom: 14 }}>
                            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 6 }}>
                                {t('dashboard.noteLabel') || 'Note / Remarks'}
                            </Text>
                            <TextInput
                                key={`upi-note-${quickUpiHandleKey}`}
                                defaultValue={upiNote}
                                onChangeText={setUpiNote}
                                placeholder={t('dashboard.notePlaceholder') || 'e.g. Groceries, chai, lunch'}
                                placeholderTextColor={colors.textMuted}
                                autoCorrect={false}
                                spellCheck={false}
                                style={styles.upiInputBox}
                            />
                        </View>

                        {/* SIGNED QR vs SAFE P2P INTENT MODE */}
                        {scannedQrData?.hasSignature ? (
                            <View
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    padding: 10,
                                    borderRadius: 10,
                                    backgroundColor: isDark ? 'rgba(99, 102, 241, 0.14)' : '#eef2ff',
                                    borderWidth: 1,
                                    borderColor: isDark ? 'rgba(129, 140, 248, 0.3)' : '#c7d2fe',
                                    marginBottom: 10,
                                    gap: 8,
                                }}
                            >
                                <MaterialCommunityIcons name="shield-check" size={18} color={isDark ? '#818cf8' : '#4f46e5'} />
                                <Text style={{ flex: 1, fontSize: 11, color: isDark ? '#e0e7ff' : '#3730a3', lineHeight: 15 }}>
                                    Verified Merchant QR scanned — NPCI digital signature will be preserved intact.
                                </Text>
                            </View>
                        ) : upiPayeeId.trim().includes('@') ? (
                            <View
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    paddingHorizontal: 12,
                                    paddingVertical: 8,
                                    borderRadius: 10,
                                    backgroundColor: isDark ? colors.surfaceElevated : '#f8fafc',
                                    borderWidth: 1,
                                    borderColor: colors.border,
                                    marginBottom: 10,
                                    gap: 10,
                                }}
                            >
                                <View style={{ flex: 1 }}>
                                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                                        Pre-fill ₹ amount in UPI app
                                    </Text>
                                    <Text style={{ fontSize: 10.5, color: colors.textSecondary, lineHeight: 14, marginTop: 1 }}>
                                        {prefillAmountInUpi
                                            ? 'On — GPay/PayZapp may decline personal VPAs due to NPCI P2P limits.'
                                            : 'Off (Recommended) — prevents NPCI risk/limit rejections on PIN submit.'}
                                    </Text>
                                </View>
                                <Switch
                                    value={prefillAmountInUpi}
                                    onValueChange={setPrefillAmountInUpi}
                                    trackColor={{ false: isDark ? '#3f3f46' : '#cbd5e1', true: '#10b981' }}
                                    thumbColor="#ffffff"
                                />
                            </View>
                        ) : null}

                        {/* DIRECT RECORD NOTICE */}
                        <View
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                padding: 10,
                                borderRadius: 10,
                                backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ecfdf5',
                                borderWidth: 1,
                                borderColor: isDark ? 'rgba(16, 185, 129, 0.25)' : '#a7f3d0',
                                marginBottom: 16,
                                gap: 8,
                            }}
                        >
                            <MaterialCommunityIcons name="check-decagram" size={18} color="#10b981" />
                            <Text style={{ flex: 1, fontSize: 11, color: isDark ? '#d1fae5' : '#065f46', lineHeight: 15 }}>
                                {t('dashboard.upiRecordNotice') || 'Will automatically record an expense in your account ledger once payment is launched.'}
                            </Text>
                        </View>

                        {/* SUBMIT BUTTON */}
                        <TouchableOpacity
                            activeOpacity={0.8}
                            disabled={isProcessingUpi}
                            style={[styles.upiSubmitBtn, isProcessingUpi && { opacity: 0.7 }]}
                            onPress={handleExecuteUpiPayment}
                        >
                            {isProcessingUpi ? (
                                <ActivityIndicator size="small" color="#ffffff" />
                            ) : (
                                <>
                                    <MaterialCommunityIcons name="lightning-bolt" size={20} color="#ffffff" />
                                    <Text style={styles.upiSubmitBtnText}>
                                        {upiPayeeId.trim()
                                            ? t('dashboard.payAndRecordBtn') || 'Pay via UPI & Save to Ledger'
                                            : t('dashboard.openAppAndSave') || 'Open UPI App & Save to Ledger'}
                                    </Text>
                                </>
                            )}
                        </TouchableOpacity>

                        {/* QUICK DIRECT APP LAUNCHERS */}
                        <View style={{ marginTop: 20, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border }}>
                            <Text
                                style={{
                                    fontSize: 11,
                                    fontWeight: '800',
                                    color: colors.textSecondary,
                                    letterSpacing: 0.5,
                                    textTransform: 'uppercase',
                                    marginBottom: 10,
                                }}
                            >
                                {t('dashboard.openUpiAppDirectly') || 'Or launch installed app directly:'}
                            </Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
                                {orderedUpiApps.map((app) => {
                                    const isInstalled = app.id !== 'generic' && installedUpiSet.has(app.id);
                                    return (
                                        <TouchableOpacity
                                            key={app.id}
                                            activeOpacity={0.7}
                                            onPress={() => handleLaunchDirectUpiApp(app.id)}
                                            style={{
                                                minWidth: 74,
                                                paddingHorizontal: 10,
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                paddingVertical: 10,
                                                borderRadius: 12,
                                                backgroundColor: isDark ? colors.surfaceElevated : '#f3f4f6',
                                                borderWidth: 1,
                                                borderColor: isInstalled ? '#10b981' : colors.border,
                                                gap: 4,
                                            }}
                                        >
                                            <MaterialCommunityIcons name={app.icon as any} size={20} color={isDark ? colors.text : colors.primary} />
                                            <Text style={{ fontSize: 10, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                                                {app.name}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>
                        </View>
                    </ScrollView>
                </View>
                </KeyboardModalContainer>
            </Modal>

            <UpiQrScannerModal
                key={scannerVisible ? 1 : 0}
                visible={scannerVisible}
                onClose={onCloseScanner}
                onScanSuccess={handleQrScanSuccess}
            />
        </>
    );
};

const createStyles = (colors: AppColors, isDark: boolean, frostedGlass = true) =>
    StyleSheet.create({
        modalBackdrop: {
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.6)',
        },
        bottomSheetContainer: {
            marginTop: 'auto',
            maxHeight: '90%',
            width: '100%',
            maxWidth: 560,
            alignSelf: 'center',
            padding: 24,
            ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 24, elevated: 'high' }),
            borderBottomLeftRadius: 0,
            borderBottomRightRadius: 0,
        },
        modalHandleBar: {
            width: 40,
            height: 4,
            backgroundColor: colors.border,
            borderRadius: 2,
            alignSelf: 'center',
            marginBottom: 16,
        },
        upiInputBox: {
            borderRadius: 12,
            borderWidth: 1,
            borderColor: isDark ? colors.border : '#d1d5db',
            backgroundColor: isDark ? colors.surfaceElevated : '#f9fafb',
            paddingHorizontal: 14,
            paddingVertical: 10,
            fontSize: 14,
            color: colors.text,
        },
        upiHandleChip: {
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 8,
            backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#e0e7ff',
            borderWidth: 1,
            borderColor: isDark ? 'rgba(129, 140, 248, 0.4)' : '#c7d2fe',
            marginRight: 6,
        },
        upiHandleChipText: {
            fontSize: 11,
            fontWeight: '700',
            color: isDark ? '#a5b4fc' : '#4338ca',
        },
        upiRecentChip: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 10,
            backgroundColor: isDark ? colors.surfaceElevated : '#f3f4f6',
            borderWidth: 1,
            borderColor: colors.border,
            marginRight: 8,
            gap: 5,
        },
        upiAmountInput: {
            fontSize: 26,
            fontWeight: '900',
            color: colors.text,
            letterSpacing: -0.5,
            paddingVertical: 4,
            flex: 1,
        },
        quickAmountBtn: {
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 8,
            backgroundColor: isDark ? colors.surfaceVariant : '#f3f4f6',
            borderWidth: 1,
            borderColor: colors.border,
            marginRight: 6,
        },
        quickAmountBtnText: {
            fontSize: 12,
            fontWeight: '700',
            color: colors.text,
        },
        upiSubmitBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            paddingVertical: 14,
            borderRadius: 14,
            backgroundColor: '#10b981',
            gap: 8,
            marginTop: 14,
            elevation: 2,
        },
        upiSubmitBtnText: {
            color: '#ffffff',
            fontSize: 15,
            fontWeight: '800',
        },
        scanQrTopBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            paddingVertical: 12,
            borderRadius: 14,
            backgroundColor: isDark ? 'rgba(16, 185, 129, 0.18)' : '#ecfdf5',
            borderWidth: 1.5,
            borderColor: isDark ? '#10b981' : '#34d399',
            gap: 8,
            marginBottom: 16,
        },
        scanQrTopBtnText: {
            color: isDark ? '#34d399' : '#059669',
            fontSize: 14,
            fontWeight: '800',
        },
        upiValidationBox: {
            flexDirection: 'row',
            alignItems: 'center',
            marginTop: 6,
            gap: 5,
        },
    });
