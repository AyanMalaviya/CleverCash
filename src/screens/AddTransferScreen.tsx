// src/screens/AddTransferScreen.tsx
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { View, StyleSheet, Alert, Keyboard, TouchableOpacity, Platform } from 'react-native';
import { TextInput, Button, Text, Chip, HelperText, Card, ActivityIndicator } from 'react-native-paper';
import { GlassSheenOverlay, NativeDateTimePicker, NativeSegmentedControl, NativeSwitch, RelatedScreenLink, getGlassCardStyle } from '../components/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { getAccounts, addTransfer, updateTransfer, parseTxDate, getTransactionById } from '../database/services';
import { Account, Transaction } from '../types/database';
import { APP_ROUTES, navigateToScreen, toRouteParams } from '../navigation/routes';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { KeyboardAwareScrollView, KeyboardToolbar } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { showActionFeedback } from '../services/FeedbackToastService';
import { playMajorFeedback } from '../services/FeedbackEffectsService';
import { AffectBalanceToggleRow } from '../components/AffectBalanceToggleRow';

export default function AddTransferScreen() {
    const router = useRouter();
    const localParams = useLocalSearchParams<{
        transferId?: string;
        fromAccountId?: string;
        toAccountId?: string;
        isFromIouMode?: string;
        isToIouMode?: string;
        amount?: string;
        title?: string;
        notes?: string;
        settleFull?: string;
    }>();
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { currencySymbol } = useCurrency();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    const transferIdParam = localParams.transferId ? Number(localParams.transferId) : null;
    const [editingTransfer, setEditingTransfer] = useState<Transaction | null>(null);

    const paramFromAccountId = localParams.fromAccountId ? Number(localParams.fromAccountId) : undefined;
    const paramToAccountId = localParams.toAccountId ? Number(localParams.toAccountId) : undefined;
    const paramIsFromIou = localParams.isFromIouMode !== undefined ? localParams.isFromIouMode === '1' || localParams.isFromIouMode === 'true' : undefined;
    const paramIsToIou = localParams.isToIouMode !== undefined ? localParams.isToIouMode === '1' || localParams.isToIouMode === 'true' : undefined;
    const paramAmount = localParams.amount;
    const paramTitle = localParams.title;
    const paramNotes = localParams.notes;
    const paramSettleFull = localParams.settleFull === '1' || localParams.settleFull === 'true';

    const [title, setTitle] = useState(paramTitle || 'Account Transfer');
    const [amount, setAmount] = useState(paramAmount !== undefined && paramAmount !== null ? String(paramAmount) : '');
    const [amountKey, setAmountKey] = useState(0);
    const [date, setDate] = useState(() => new Date());
    const [notes, setNotes] = useState(paramNotes || '');
    
    const [fromAccountId, setFromAccountId] = useState<number | null>(paramFromAccountId ?? null);
    const [toAccountId, setToAccountId] = useState<number | null>(paramToAccountId ?? null);
    
    const [isFromIouMode, setIsFromIouMode] = useState<boolean>(paramIsFromIou ?? false);
    const [isToIouMode, setIsToIouMode] = useState<boolean>(paramIsToIou ?? false);

    const [accounts, setAccounts] = useState<Account[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [affectsBalance, setAffectsBalance] = useState<boolean>(true);
    const hydratedTransferIdRef = useRef<number | null>(null);
    const savingRef = useRef(false);
    const editingTransferRef = useRef(editingTransfer);
    const fromAccountIdRef = useRef(fromAccountId);
    const toAccountIdRef = useRef(toAccountId);
    useEffect(() => {
        editingTransferRef.current = editingTransfer;
        fromAccountIdRef.current = fromAccountId;
        toAccountIdRef.current = toAccountId;
    }, [editingTransfer, fromAccountId, toAccountId]);

    // --- OPTIMIZATION: Track mounted state to prevent memory leaks ---
    const isMounted = useRef(true);
    const timeoutRefs = useRef<ReturnType<typeof setTimeout>[]>([]);

    useEffect(() => {
        isMounted.current = true;
        const timeouts = timeoutRefs.current;
        return () => {
            isMounted.current = false;
            // Cleanup all pending timeouts when screen unmounts
            timeouts.forEach(clearTimeout);
        };
    }, []);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadData = async () => {
                try {
                    const [fetchedAccounts, loadedTransfer] = await Promise.all([
                        getAccounts(),
                        transferIdParam && hydratedTransferIdRef.current !== transferIdParam
                            ? getTransactionById(transferIdParam)
                            : Promise.resolve(null),
                    ]);
                    if (isActive && isMounted.current) {
                        setAccounts(fetchedAccounts);

                        const activeEditingTransfer = loadedTransfer || editingTransferRef.current;
                        if (loadedTransfer) {
                            hydratedTransferIdRef.current = loadedTransfer.id;
                            setEditingTransfer(loadedTransfer);
                            setTitle(loadedTransfer.title || 'Account Transfer');
                            setAmount(loadedTransfer.amount.toString());
                            setAmountKey(k => k + 1);
                            if (loadedTransfer.date) setDate(parseTxDate(loadedTransfer.date));
                            setNotes(loadedTransfer.notes || '');
                            setFromAccountId(loadedTransfer.account_id);
                            setToAccountId(loadedTransfer.to_account_id ?? null);
                            setAffectsBalance(loadedTransfer.affects_balance !== 0);
                        }
                        
                        if (paramFromAccountId || paramToAccountId) {
                            if (paramFromAccountId) {
                                setFromAccountId(paramFromAccountId);
                                const fromAcc = fetchedAccounts.find(a => a.id === paramFromAccountId);
                                if (fromAcc?.type === 'IOU') setIsFromIouMode(true);
                                else if (paramIsFromIou !== undefined) setIsFromIouMode(paramIsFromIou);
                            }
                            if (paramToAccountId) {
                                setToAccountId(paramToAccountId);
                                const toAcc = fetchedAccounts.find(a => a.id === paramToAccountId);
                                if (toAcc?.type === 'IOU') setIsToIouMode(true);
                                else if (paramIsToIou !== undefined) setIsToIouMode(paramIsToIou);
                            }
                            if (paramAmount !== undefined && paramAmount !== null && paramAmount !== '') {
                                setAmount(String(paramAmount));
                            }
                            if (paramTitle) setTitle(paramTitle);
                            if (paramNotes) setNotes(paramNotes);

                            if (paramSettleFull && (!paramAmount || paramAmount === '')) {
                                const iouAcc = fetchedAccounts.find(a => a.id === paramFromAccountId && a.type === 'IOU') 
                                    || fetchedAccounts.find(a => a.id === paramToAccountId && a.type === 'IOU');
                                if (iouAcc && Math.abs(iouAcc.balance) > 0) {
                                    setAmount(Math.abs(iouAcc.balance).toString());
                                    setAmountKey(k => k + 1);
                                }
                            }
                        } else if (activeEditingTransfer) {
                            const fromAcc = fetchedAccounts.find(a => a.id === activeEditingTransfer.account_id);
                            const toAcc = fetchedAccounts.find(a => a.id === activeEditingTransfer.to_account_id);
                            if (fromAcc?.type === 'IOU') setIsFromIouMode(true);
                            if (toAcc?.type === 'IOU') setIsToIouMode(true);
                        } else if (fetchedAccounts.length >= 2) {
                            const standardAccounts = fetchedAccounts.filter(a => a.type !== 'IOU');
                            if (standardAccounts.length >= 2) {
                                if (!fromAccountIdRef.current) setFromAccountId(standardAccounts[0].id);
                                if (!toAccountIdRef.current) setToAccountId(standardAccounts[1].id);
                            } else if (fetchedAccounts.length > 0) {
                                if (!fromAccountIdRef.current) setFromAccountId(fetchedAccounts[0].id);
                            }
                        }
                    }
                } catch (err) {
                    if (isMounted.current) console.error('Failed to load transfer screen data:', err);
                } finally {
                    if (isActive && isMounted.current) setIsLoading(false);
                }
            };
            loadData();
            return () => { isActive = false; };
        }, [transferIdParam, paramFromAccountId, paramToAccountId, paramIsFromIou, paramIsToIou, paramAmount, paramTitle, paramNotes, paramSettleFull])
    );

    const fromVisibleAccounts = useMemo(() => accounts.filter(a => isFromIouMode ? a.type === 'IOU' : a.type !== 'IOU'), [accounts, isFromIouMode]);
    const toVisibleAccounts = useMemo(() => accounts.filter(a => isToIouMode ? a.type === 'IOU' : a.type !== 'IOU'), [accounts, isToIouMode]);

    const fromAccount = useMemo(() => accounts.find(a => a.id === fromAccountId), [accounts, fromAccountId]);
    const toAccount = useMemo(() => accounts.find(a => a.id === toAccountId), [accounts, toAccountId]);

    // Active IOU account involved in transfer (either sender or recipient)
    const activeIouAccount = useMemo(() => {
        if (fromAccount?.type === 'IOU') return fromAccount;
        if (toAccount?.type === 'IOU') return toAccount;
        return null;
    }, [fromAccount, toAccount]);

    const iouOutstandingBalance = activeIouAccount ? Math.abs(activeIouAccount.balance) : 0;
    const isFullSettlementAmount = activeIouAccount && iouOutstandingBalance > 0 && parseFloat(amount) === iouOutstandingBalance;

    const handleSettleFull = () => {
        if (!activeIouAccount || iouOutstandingBalance <= 0) return;
        Keyboard.dismiss();

        // 1. Populate exact outstanding balance
        setAmount(iouOutstandingBalance.toString());
        setAmountKey(k => k + 1);

        // 2. Set title and notes
        setTitle(`${t('transfer.iouSettlementTitle') || 'IOU Settlement'} - ${activeIouAccount.name}`);
        setNotes(t('transfer.fullSettlementNote') || 'Full settlement of outstanding balance');

        // 3. Ensure accounts are routed appropriately for settlement
        const realAcc = accounts.find(a => a.type !== 'IOU');
        if (activeIouAccount.balance > 0) {
            // They owe you money: Money comes FROM their IOU TO your Real Account
            setFromAccountId(activeIouAccount.id);
            setIsFromIouMode(true);
            if (!toAccountId || toAccount?.type === 'IOU') {
                if (realAcc) {
                    setToAccountId(realAcc.id);
                    setIsToIouMode(false);
                }
            }
        } else {
            // You owe them money: Money comes FROM your Real Account TO their IOU
            setToAccountId(activeIouAccount.id);
            setIsToIouMode(true);
            if (!fromAccountId || fromAccount?.type === 'IOU') {
                if (realAcc) {
                    setFromAccountId(realAcc.id);
                    setIsFromIouMode(false);
                }
            }
        }
    };

    const handleSwapAccounts = useCallback(() => {
        Keyboard.dismiss();
        if (fromAccountId === null && toAccountId === null) return;

        const oldFromId = fromAccountId;
        const oldToId = toAccountId;
        const oldFromIou = isFromIouMode;
        const oldToIou = isToIouMode;

        setFromAccountId(oldToId);
        setToAccountId(oldFromId);
        setIsFromIouMode(oldToIou);
        setIsToIouMode(oldFromIou);
    }, [fromAccountId, toAccountId, isFromIouMode, isToIouMode]);

    const handleSelectFromAccount = useCallback((selectedAccId: number) => {
        Keyboard.dismiss();
        if (toAccountId === selectedAccId) {
            // Tapped account is currently destination: SWAP them!
            const oldFromId = fromAccountId;
            const oldFromAcc = accounts.find(a => a.id === oldFromId);
            setFromAccountId(selectedAccId);
            setToAccountId(oldFromId);
            if (oldFromAcc) {
                setIsToIouMode(oldFromAcc.type === 'IOU');
            }
        } else {
            setFromAccountId(selectedAccId);
        }
    }, [toAccountId, fromAccountId, accounts]);

    const handleSelectToAccount = useCallback((selectedAccId: number) => {
        Keyboard.dismiss();
        if (fromAccountId === selectedAccId) {
            // Tapped account is currently source: SWAP them!
            const oldToId = toAccountId;
            const oldToAcc = accounts.find(a => a.id === oldToId);
            setToAccountId(selectedAccId);
            setFromAccountId(oldToId);
            if (oldToAcc) {
                setIsFromIouMode(oldToAcc.type === 'IOU');
            }
        } else {
            setToAccountId(selectedAccId);
        }
    }, [fromAccountId, toAccountId, accounts]);

    const handleFromIouToggle = (val: boolean) => {
        Keyboard.dismiss();
        setIsFromIouMode(val);
        const newVisible = accounts.filter(a => val ? a.type === 'IOU' : a.type !== 'IOU');
        setFromAccountId(newVisible.length > 0 ? newVisible[0].id : null);
    };

    const handleToIouToggle = (val: boolean) => {
        Keyboard.dismiss();
        setIsToIouMode(val);
        const newVisible = accounts.filter(a => val ? a.type === 'IOU' : a.type !== 'IOU');
        setToAccountId(newVisible.length > 0 ? newVisible[0].id : null);
    };

    const handleSave = async () => {
        Keyboard.dismiss();
        if (savingRef.current || isSaving) {
            showActionFeedback('Transferring funds, please wait...');
            return;
        }
        if (!amount || !fromAccountId || !toAccountId) {
            Alert.alert('Missing Info', 'Please fill in the amount and select both the sender and receiver.');
            return;
        }

        if (fromAccountId === toAccountId) {
            Alert.alert('Invalid Transfer', 'You cannot transfer money to the exact same person/account.');
            return;
        }

        const numericAmount = parseFloat(amount);
        if (isNaN(numericAmount) || numericAmount <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid amount greater than zero.');
            return;
        }

        const sourceAccount = accounts.find(a => a.id === fromAccountId);
        if (sourceAccount && sourceAccount.type !== 'IOU' && numericAmount > sourceAccount.balance && !editingTransfer) {
            Alert.alert(
                'Low Balance', 
                `This transfer exceeds your recorded balance for ${sourceAccount.name}. Do you want to proceed anyway?`,
                [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Proceed', onPress: () => executeTransfer(numericAmount) }
                ]
            );
            return;
        }

        executeTransfer(numericAmount);
    };

    const executeTransfer = async (numericAmount: number) => {
        if (!isMounted.current) return;
        if (savingRef.current) {
            showActionFeedback('Transferring funds, please wait...');
            return;
        }
        savingRef.current = true;
        setIsSaving(true);
        const finalNotes = notes.trim() || null;
        try {
            if (editingTransfer) {
                await updateTransfer(editingTransfer.id, numericAmount, fromAccountId!, toAccountId!, title.trim(), date.toISOString(), finalNotes, affectsBalance);
            } else {
                await addTransfer(numericAmount, fromAccountId!, toAccountId!, title.trim(), finalNotes, date.toISOString(), affectsBalance);
                void playMajorFeedback('transaction');
            }
            
            if (!isMounted.current) return;
            
            const navDelay = setTimeout(() => { 
                if (isMounted.current) router.back(); 
            }, 100);
            timeoutRefs.current.push(navDelay);
            
        } catch (error: any) {
            if (isMounted.current) {
                console.error("Transfer Error:", error);
                Alert.alert('Error', error.message || 'Failed to execute transfer.');
                setIsSaving(false);
            }
        } finally {
            savingRef.current = false;
        }
    };

    const navigateSafely = (screenName: string) => {
        Keyboard.dismiss();
        const navDelay = setTimeout(() => { 
            if (isMounted.current) navigateToScreen(screenName); 
        }, 50);
        timeoutRefs.current.push(navDelay);
    };

    if (isLoading) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color={colors.primary} />
            </View>
        );
    }

    if (accounts.length < 2) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <HelperText type="error" visible={true} style={{ textAlign: 'center', fontSize: 16 }}>
                    You need at least two accounts to make a transfer.
                </HelperText>
                <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={() => navigateSafely('AddAccount')} style={{ marginTop: 20 }}>
                    Add Another Account
                </Button>
            </View>
        );
    }

    return (
        <>
            <KeyboardAwareScrollView 
                style={styles.container} 
                contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) + 64 }}
                showsVerticalScrollIndicator={false} 
                keyboardShouldPersistTaps="handled"
                bottomOffset={68}
            >
            {!editingTransfer && !isFromIouMode && !isToIouMode && !paramFromAccountId && !paramToAccountId && (
                <View style={{ marginBottom: 20, marginTop: 4 }}>
                    <NativeSegmentedControl
                        value="TRANSFER"
                        onValueChange={(nextVal) => {
                            if (nextVal === 'EXPENSE' || nextVal === 'INCOME') {
                                Keyboard.dismiss();
                                router.replace({
                                    pathname: APP_ROUTES.ADD_TRANSACTION,
                                    params: toRouteParams({
                                        type: nextVal,
                                        prefilledType: nextVal,
                                        amount: amount.trim() || undefined,
                                        title: title && title !== 'Account Transfer' ? title.trim() : undefined,
                                    }),
                                });
                            }
                        }}
                        options={[
                            {
                                value: 'EXPENSE',
                                label: t('addTransaction.expense'),
                                activeContainerColor: colors.error,
                                activeContentColor: '#ffffff',
                                disabled: isSaving || isLoading,
                            },
                            {
                                value: 'INCOME',
                                label: t('addTransaction.income'),
                                activeContainerColor: colors.success,
                                activeContentColor: '#ffffff',
                                disabled: isSaving || isLoading,
                            },
                            {
                                value: 'TRANSFER',
                                label: t('transfer.transferFunds'),
                                activeContainerColor: '#8b5cf6',
                                activeContentColor: '#ffffff',
                                disabled: isSaving || isLoading,
                            },
                        ]}
                    />
                </View>
            )}
            <View style={styles.formCard}>
                <GlassSheenOverlay borderRadius={16} variant="subtle" />
                <Card.Content style={{ gap: 16 }}>
                    <TextInput 
                        key={`transfer-amount-${amountKey}`}
                        label={t('transfer.amount') || "Transfer Amount"} 
                        defaultValue={amount} onChangeText={setAmount} 
                        keyboardType="numeric" mode="outlined" 
                        autoCorrect={false}
                        spellCheck={false}
                        left={<TextInput.Affix text={currencySymbol} />} 
                        textColor={colors.text}
                        outlineColor={colors.border}
                        activeOutlineColor={colors.primary}
                        style={{ backgroundColor: colors.surfaceVariant }}
                        disabled={isSaving}
                    />

                    {/* Dedicated IOU Settlement Banner & Quick Action */}
                    {activeIouAccount && (
                        <View style={[
                            styles.iouBannerCard,
                            {
                                backgroundColor: isDark ? 'rgba(99, 102, 241, 0.12)' : 'rgba(99, 102, 241, 0.08)',
                                borderColor: isDark ? 'rgba(129, 140, 248, 0.3)' : 'rgba(99, 102, 241, 0.25)',
                            }
                        ]}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, marginRight: 8 }}>
                                    <MaterialCommunityIcons name="account-cash" size={24} color={isDark ? '#818cf8' : '#4f46e5'} />
                                    <View style={{ flex: 1 }}>
                                        <Text style={{ fontWeight: 'bold', fontSize: 13, color: colors.text }} numberOfLines={1}>
                                            {activeIouAccount.name}
                                        </Text>
                                        <Text style={{ fontSize: 11, fontWeight: '600', color: activeIouAccount.balance > 0 ? colors.success : activeIouAccount.balance < 0 ? colors.error : colors.textMuted }}>
                                            {activeIouAccount.balance > 0 
                                                ? `${t('transfer.theyOweYou')}: ${currencySymbol}${iouOutstandingBalance}` 
                                                : activeIouAccount.balance < 0 
                                                ? `${t('transfer.youOweThem')}: ${currencySymbol}${iouOutstandingBalance}` 
                                                : t('transfer.allSettledUp')}
                                        </Text>
                                    </View>
                                </View>

                                {iouOutstandingBalance > 0 && (
                                    <TouchableOpacity
                                        onPress={handleSettleFull}
                                        disabled={isSaving}
                                        style={[
                                            styles.settleFullPill,
                                            {
                                                backgroundColor: isFullSettlementAmount ? colors.success : (isDark ? '#4338ca' : '#6366f1'),
                                            }
                                        ]}
                                    >
                                        <MaterialCommunityIcons 
                                            name={isFullSettlementAmount ? "check-circle" : "flash"} 
                                            size={14} 
                                            color="#fff" 
                                        />
                                        <Text style={styles.settleFullPillText}>
                                            {isFullSettlementAmount 
                                                ? t('transfer.settleFullActive') 
                                                : `${t('transfer.settleFull')} (${currencySymbol}${iouOutstandingBalance})`}
                                        </Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        </View>
                    )}

                    <Button 
                        mode="outlined" icon="calendar" 
                        onPress={() => { Keyboard.dismiss(); setShowDatePicker(true); }} 
                        textColor={colors.text} 
                        style={{ borderColor: colors.border, borderRadius: 8, paddingVertical: 4, backgroundColor: colors.surfaceVariant }}
                        disabled={isSaving}
                    >
                        {date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                    </Button>
                </Card.Content>
            </View>

            {showDatePicker && (
                <NativeDateTimePicker 
                    value={date} mode="date" display="default" 
                    onValueChange={(_event, selectedDate) => { 
                        setShowDatePicker(false); 
                        if (selectedDate) {
                            const newDate = new Date(selectedDate);
                            newDate.setHours(date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
                            setDate(newDate);
                        }
                    }}
                    onDismiss={() => setShowDatePicker(false)}
                />
            )}

            <View style={styles.routingContainer}>
                
                {/* --- FROM SECTION --- */}
                <View style={styles.routingBox}>
                    <GlassSheenOverlay borderRadius={16} variant="subtle" />
                    <View style={styles.headerRow}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <Text variant="labelMedium" style={{ color: colors.error, fontWeight: 'bold' }}>{t('transfer.from').toUpperCase()}</Text>
                            {fromAccountId !== null && toAccountId !== null && (
                                <TouchableOpacity 
                                    onPress={handleSwapAccounts} 
                                    disabled={isSaving}
                                    style={[styles.headerSwapPill, { borderColor: isDark ? colors.border : '#cbd5e1', backgroundColor: colors.surfaceVariant }]}
                                    accessibilityLabel="Swap Accounts"
                                >
                                    <MaterialCommunityIcons name="swap-vertical" size={13} color={colors.primary} />
                                    <Text style={{ fontSize: 11, fontWeight: 'bold', color: colors.primary }}>
                                        {t('transfer.swap') || 'Swap'}
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Text style={{ fontSize: 10, color: colors.textMuted, marginRight: 6, fontWeight: 'bold' }}>IOU MODE</Text>
                            <NativeSwitch value={isFromIouMode} onValueChange={handleFromIouToggle} color={colors.error} disabled={isSaving} />
                        </View>
                    </View>
                    
                    {fromVisibleAccounts.length === 0 ? (
                        <View style={styles.emptyBox}>
                            <Text style={{ color: colors.textSecondary, marginBottom: 8 }}>{isFromIouMode ? 'No IOU accounts found.' : 'No bank accounts found.'}</Text>
                            <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} compact onPress={() => navigateSafely('AddAccount')}>+ Create {isFromIouMode ? 'Person' : 'Account'}</Button>
                        </View>
                    ) : (
                        <>
                            <View style={styles.wrapContainer}>
                                {fromVisibleAccounts.map(acc => {
                                    const isSelected = fromAccountId === acc.id;
                                    const isSelectedInTo = toAccountId === acc.id;
                                    return (
                                        <Chip 
                                            key={acc.id} 
                                            selected={isSelected} 
                                            disabled={isSaving}
                                            onPress={() => handleSelectFromAccount(acc.id)} 
                                            style={[
                                                styles.gridChip, 
                                                { backgroundColor: colors.chipBg }, 
                                                isSelected && { 
                                                    backgroundColor: isDark ? '#dc2626' : colors.error,
                                                    borderColor: isDark ? '#f87171' : colors.error,
                                                    borderWidth: 1,
                                                },
                                                !isSelected && isSelectedInTo && {
                                                    borderColor: isDark ? '#f87171' : colors.error,
                                                    borderWidth: 1,
                                                    borderStyle: 'dashed',
                                                }
                                            ]} 
                                            showSelectedOverlay 
                                            textStyle={[
                                                styles.chipText, 
                                                { color: isSelected ? '#ffffff' : (isSelectedInTo ? colors.error : colors.chipText) }, 
                                                isSelected && { fontWeight: 'bold' }
                                            ]}
                                            icon={isSelectedInTo && !isSelected ? "swap-horizontal" : undefined}
                                        >
                                            {acc.name}{isSelectedInTo && !isSelected ? ` (${t('transfer.tapToSwap') || 'Tap to swap'})` : ''}
                                        </Chip>
                                    );
                                })}
                            </View>
                            <TouchableOpacity style={{ marginTop: 8 }} onPress={() => navigateSafely('AddAccount')} disabled={isSaving}>
                                <Text style={{ color: colors.primary, fontWeight: 'bold', fontSize: 12 }}>+ Add new {isFromIouMode ? 'person' : 'account'}</Text>
                            </TouchableOpacity>
                        </>
                    )}
                </View>

                {/* Interactive Swap Button */}
                <View style={styles.arrowDivider}>
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={handleSwapAccounts}
                        disabled={isSaving}
                        style={[
                            styles.swapButtonCircle,
                            {
                                backgroundColor: isDark ? colors.card : '#ffffff',
                                borderColor: isDark ? colors.border : '#e2e8f0',
                            }
                        ]}
                        accessibilityLabel="Swap From and To Accounts"
                        accessibilityRole="button"
                    >
                        <MaterialCommunityIcons name="swap-vertical" size={24} color={colors.primary} />
                    </TouchableOpacity>
                </View>

                {/* --- TO SECTION --- */}
                <View style={styles.routingBox}>
                    <GlassSheenOverlay borderRadius={16} variant="subtle" />
                    <View style={styles.headerRow}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <Text variant="labelMedium" style={{ color: colors.success, fontWeight: 'bold' }}>{t('transfer.to').toUpperCase()}</Text>
                            {fromAccountId !== null && toAccountId !== null && (
                                <TouchableOpacity 
                                    onPress={handleSwapAccounts} 
                                    disabled={isSaving}
                                    style={[styles.headerSwapPill, { borderColor: isDark ? colors.border : '#cbd5e1', backgroundColor: colors.surfaceVariant }]}
                                    accessibilityLabel="Swap Accounts"
                                >
                                    <MaterialCommunityIcons name="swap-vertical" size={13} color={colors.primary} />
                                    <Text style={{ fontSize: 11, fontWeight: 'bold', color: colors.primary }}>
                                        {t('transfer.swap') || 'Swap'}
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <Text style={{ fontSize: 10, color: colors.textMuted, marginRight: 6, fontWeight: 'bold' }}>IOU MODE</Text>
                            <NativeSwitch value={isToIouMode} onValueChange={handleToIouToggle} color={colors.success} disabled={isSaving} />
                        </View>
                    </View>
                    
                    {toVisibleAccounts.length === 0 ? (
                        <View style={styles.emptyBox}>
                            <Text style={{ color: colors.textSecondary, marginBottom: 8 }}>{isToIouMode ? 'No IOU accounts found.' : 'No bank accounts found.'}</Text>
                            <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} compact onPress={() => navigateSafely('AddAccount')}>+ Create {isToIouMode ? 'Person' : 'Account'}</Button>
                        </View>
                    ) : (
                        <>
                            <View style={styles.wrapContainer}>
                                {toVisibleAccounts.map(acc => {
                                    const isSelected = toAccountId === acc.id;
                                    const isSelectedInFrom = fromAccountId === acc.id;
                                    return (
                                        <Chip 
                                            key={acc.id} 
                                            selected={isSelected} 
                                            disabled={isSaving}
                                            onPress={() => handleSelectToAccount(acc.id)} 
                                            style={[
                                                styles.gridChip, 
                                                { backgroundColor: colors.chipBg }, 
                                                isSelected && { 
                                                    backgroundColor: isDark ? '#059669' : colors.success,
                                                    borderColor: isDark ? '#34d399' : colors.success,
                                                    borderWidth: 1,
                                                },
                                                !isSelected && isSelectedInFrom && {
                                                    borderColor: isDark ? '#34d399' : colors.success,
                                                    borderWidth: 1,
                                                    borderStyle: 'dashed',
                                                }
                                            ]} 
                                            showSelectedOverlay 
                                            textStyle={[
                                                styles.chipText, 
                                                { color: isSelected ? '#ffffff' : (isSelectedInFrom ? colors.success : colors.chipText) }, 
                                                isSelected && { fontWeight: 'bold' }
                                            ]}
                                            icon={isSelectedInFrom && !isSelected ? "swap-horizontal" : undefined}
                                        >
                                            {acc.name}{isSelectedInFrom && !isSelected ? ` (${t('transfer.tapToSwap') || 'Tap to swap'})` : ''}
                                        </Chip>
                                    );
                                })}
                            </View>
                            <TouchableOpacity style={{ marginTop: 8 }} onPress={() => navigateSafely('AddAccount')} disabled={isSaving}>
                                <Text style={{ color: colors.primary, fontWeight: 'bold', fontSize: 12 }}>+ Add new {isToIouMode ? 'person' : 'account'}</Text>
                            </TouchableOpacity>
                        </>
                    )}
                </View>

            </View>

            <View style={styles.formCard}>
                <GlassSheenOverlay borderRadius={16} variant="subtle" />
                <Card.Content style={{ gap: 16 }}>
                    <TextInput 
                        label={isFromIouMode || isToIouMode ? "Reason (e.g. Loan Repayment)" : "Transfer Title"} 
                        defaultValue={title} onChangeText={setTitle} 
                        mode="outlined" 
                        autoCorrect={false}
                        spellCheck={false}
                        textColor={colors.text}
                        outlineColor={colors.border}
                        activeOutlineColor={colors.primary}
                        style={{ backgroundColor: colors.surfaceVariant }}
                        disabled={isSaving} 
                    />
                    
                    <TextInput 
                        label="Internal Notes (Optional)" 
                        defaultValue={notes} onChangeText={setNotes} 
                        mode="outlined" multiline numberOfLines={3}
                        autoCorrect={false}
                        spellCheck={false}
                        textColor={colors.text}
                        outlineColor={colors.border}
                        activeOutlineColor={colors.primary}
                        placeholder="Add context to this transfer..."
                        placeholderTextColor={colors.textMuted}
                        style={{ backgroundColor: colors.surfaceVariant }}
                        disabled={isSaving} 
                    />
                </Card.Content>
            </View>

            <AffectBalanceToggleRow
                mode="transfer"
                value={affectsBalance}
                onChange={setAffectsBalance}
                isEditingExistingAffected={Boolean(editingTransfer && editingTransfer.affects_balance !== 0)}
                disabled={isSaving}
                containerStyle={{ marginTop: 0, marginBottom: 14 }}
            />

            <Button 
                mode="contained" 
                onPress={handleSave} 
                style={styles.button}
                buttonColor={activeIouAccount && isFullSettlementAmount ? colors.success : colors.primary}
                textColor={colors.onPrimary}
                loading={isSaving}
                disabled={isSaving} 
                icon={activeIouAccount && isFullSettlementAmount ? "check-all" : "swap-horizontal"}
            >
                {isSaving ? t('common.loading') : (
                    activeIouAccount && isFullSettlementAmount 
                        ? `${t('transfer.settleFull')} (${currencySymbol}${amount})`
                        : (editingTransfer ? t('transfer.transferFunds') : t('transfer.transferFunds'))
                )}
            </Button>
            {!editingTransfer && (
                <RelatedScreenLink
                    testID="add-transfer-fix-balance-link"
                    icon="scale-balance"
                    prompt="Fixing a wrong balance instead?"
                    actionLabel="Fix Balances"
                    onPress={() => router.push(APP_ROUTES.BALANCE_FIX)}
                    style={{ marginTop: 12 }}
                />
            )}
            
            <View style={{ height: Math.max(insets.bottom, 16) + 40 }} />
            </KeyboardAwareScrollView>
            {Platform.OS !== 'web' && <KeyboardToolbar insets={insets} />}
        </>
    );
}

const createStyles = (colors: AppColors, isDark: boolean, frostedGlass = true) => StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: colors.background },
    formCard: { marginBottom: 20, ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }) },
    
    iouBannerCard: {
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    settleFullPill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        gap: 4,
    },
    settleFullPillText: {
        color: '#fff',
        fontWeight: 'bold',
        fontSize: 11,
    },

    routingContainer: { marginBottom: 20 },
    routingBox: { padding: 16, ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }) },
    arrowDivider: { alignItems: 'center', marginVertical: -14, zIndex: 10 },
    swapButtonCircle: {
        width: 44,
        height: 44,
        borderRadius: 22,
        borderWidth: 1.5,
        justifyContent: 'center',
        alignItems: 'center',
        elevation: 3,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 3,
    },
    headerSwapPill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 12,
        borderWidth: 1,
        gap: 3,
    },

    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    wrapContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 4 },
    
    gridChip: { backgroundColor: colors.chipBg, borderRadius: 8 },
    chipText: { fontSize: 13 },
    
    emptyBox: { alignItems: 'center', backgroundColor: colors.surfaceVariant, padding: 16, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
    
    button: { paddingVertical: 8, borderRadius: 12 },
});
