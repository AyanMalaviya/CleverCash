// src/screens/ManageAccountsScreen.tsx
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { View, StyleSheet, Alert, Keyboard, TouchableOpacity, Platform } from 'react-native';
import { Text, FAB, IconButton, Divider, Dialog, Portal, TextInput as PaperInput, Button, ActivityIndicator } from 'react-native-paper';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useFocusEffect, useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DraggableFlatList, { ScaleDecorator } from 'react-native-draggable-flatlist';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { 
    getAccounts, updateAccount, deleteAccount, clearAccountTransactions, 
    getAccountDeletionInfo, AccountDeletionInfo, getBalanceAdjustments, BalanceUpdateMode
} from '../database/services';
import { DeleteAccountDataDialog } from '../components/DeleteAccountDataDialog';
import { Account, AccountType } from '../types/database';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { AppIcon3D } from '../components/AppIcon3D';
import { ExportStatementModal } from '../components/ExportStatementModal';
import { NativeDateTimePicker, NativeSegmentedControl, NativeSwitch } from '../components/ui';
import { APP_ROUTES } from '../navigation/routes';

const EditAccountDialog = React.memo(function EditAccountDialog({ 
    visible, account, onDismiss, onSave, onDeleteRequest, onOpenPointBalance 
}: { 
    visible: boolean, 
    account: Account | null, 
    onDismiss: () => void, 
    onSave: (name: string, type: AccountType, balance: number, balanceUpdateMode: BalanceUpdateMode, adjustmentDate?: string, adjustmentNote?: string) => Promise<void>,
    onDeleteRequest?: (account: Account) => void,
    onOpenPointBalance?: (account: Account, tab: 'CALIBRATE' | 'ADJUSTMENTS') => void
}) {
    const { colors, isDark } = useAppTheme();
    const { currencySymbol } = useCurrency();
    const { t } = useLanguage();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const [name, setName] = useState(account?.name ?? '');
    const [type, setType] = useState<AccountType>(account?.type ?? 'CASH');
    const [balance, setBalance] = useState(account ? account.balance.toString() : '');
    const [hasTxHistory, setHasTxHistory] = useState(false);
    const [adjustmentCount, setAdjustmentCount] = useState(0);
    const [adjustmentDate, setAdjustmentDate] = useState<Date>(() => new Date());
    const [adjustmentNote, setAdjustmentNote] = useState('');
    const [showAdjDatePicker, setShowAdjDatePicker] = useState(false);
    const [showAdjTimePicker, setShowAdjTimePicker] = useState(false);
    const [isProcessing, setIsProcessing] = useState(false);

    useEffect(() => {
        if (!visible || !account) return;
        let isActive = true;
        Promise.all([
            getAccountDeletionInfo(account.id).catch(() => null),
            getBalanceAdjustments(account.id).catch(() => []),
        ]).then(([info, adjs]) => {
            if (!isActive) return;
            setHasTxHistory(((info?.totalTransactions ?? 0) > 0) || adjs.length > 0);
            setAdjustmentCount(adjs.length);
        });
        return () => {
            isActive = false;
        };
    }, [visible, account]);

    const parsedBalNum = parseFloat(balance);
    const safeParsedBal = isNaN(parsedBalNum) ? 0 : parsedBalNum;
    const balanceChanged = account ? Math.abs(safeParsedBal - account.balance) > 0.001 : false;

    const handleSave = async () => {
        Keyboard.dismiss();
        if (!name.trim()) {
            Alert.alert("Error", "Account name cannot be empty");
            return;
        }
        setIsProcessing(true);
        const safeBalance = isNaN(parseFloat(balance)) ? 0 : parseFloat(balance);
        await onSave(
            name.trim(),
            type,
            safeBalance,
            'ADJUSTMENT',
            adjustmentDate.toISOString(),
            adjustmentNote
        );
        setIsProcessing(false);
    };

    return (
        <Portal>
            <Dialog visible={visible} onDismiss={() => !isProcessing && onDismiss()} style={styles.dialogCard}>
                <Dialog.Title style={styles.dialogTitle}>{t('manageAccounts.editAccount')}</Dialog.Title>
                <Dialog.ScrollArea style={{ maxHeight: 440, paddingHorizontal: 0 }}>
                    <KeyboardAwareScrollView
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        enableOnAndroid={true}
                        extraScrollHeight={Platform.OS === 'ios' ? 40 : 25}
                        contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                    >
                        <NativeSegmentedControl
                            value={type}
                            onValueChange={setType}
                            options={[
                                { value: 'CASH', label: t('dashboard.cash') },
                                { value: 'BANK', label: t('dashboard.bank') },
                                { value: 'CREDIT', label: t('dashboard.credit') },
                                { value: 'IOU', label: 'IOU' },
                            ]}
                            style={styles.dialogInput}
                        />
                        <PaperInput 
                            label={t('manageAccounts.accountName')} 
                            defaultValue={account?.name ?? ''} 
                            onChangeText={setName} 
                            mode="outlined" 
                            style={styles.dialogInput} 
                            disabled={isProcessing}
                            autoCorrect={false}
                            spellCheck={false}
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary}
                        />
                        <PaperInput 
                            label={`Current Balance (${currencySymbol})`} 
                            defaultValue={account ? account.balance.toString() : ''} 
                            onChangeText={setBalance} 
                            keyboardType="numeric" 
                            mode="outlined" 
                            disabled={isProcessing}
                            autoCorrect={false}
                            spellCheck={false}
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary}
                        />
                        {hasTxHistory && balanceChanged && (
                            <View style={styles.balanceModeBox}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                    <MaterialCommunityIcons name="lock-clock" size={16} color={colors.primary} />
                                    <Text style={styles.balanceModeTitle}>Locked at Selected Time (Default)</Text>
                                </View>
                                <Text style={[styles.balanceModeOptDesc, { marginBottom: 6 }]}>
                                    Older transaction closing balances stay locked at what they were before this change. You can pick when this change happened below:
                                </Text>
                                <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
                                    <TouchableOpacity
                                        onPress={() => setShowAdjDatePicker(true)}
                                        style={{
                                            flex: 1,
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            gap: 5,
                                            paddingHorizontal: 8,
                                            paddingVertical: 6,
                                            borderRadius: 8,
                                            borderWidth: 1,
                                            borderColor: colors.border,
                                            backgroundColor: colors.card,
                                        }}
                                    >
                                        <MaterialCommunityIcons name="calendar" size={14} color={colors.primary} />
                                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.text }}>
                                            {adjustmentDate.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })}
                                        </Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        onPress={() => setShowAdjTimePicker(true)}
                                        style={{
                                            flex: 1,
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            gap: 5,
                                            paddingHorizontal: 8,
                                            paddingVertical: 6,
                                            borderRadius: 8,
                                            borderWidth: 1,
                                            borderColor: colors.border,
                                            backgroundColor: colors.card,
                                        }}
                                    >
                                        <MaterialCommunityIcons name="clock-outline" size={14} color={colors.primary} />
                                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.text }}>
                                            {adjustmentDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </Text>
                                    </TouchableOpacity>
                                </View>
                                <PaperInput
                                    label="Adjustment Note (Optional)"
                                    defaultValue={adjustmentNote}
                                    onChangeText={setAdjustmentNote}
                                    mode="outlined"
                                    dense
                                    textColor={colors.text}
                                    outlineColor={colors.border}
                                    activeOutlineColor={colors.primary}
                                    style={{ backgroundColor: colors.card, fontSize: 12 }}
                                />
                            </View>
                        )}
                        {account && (hasTxHistory || adjustmentCount > 0) && onOpenPointBalance && (
                            <Button
                                mode="outlined"
                                icon="scale-balance"
                                textColor={colors.primary}
                                onPress={() => {
                                    onDismiss();
                                    onOpenPointBalance(account, adjustmentCount > 0 ? 'ADJUSTMENTS' : 'CALIBRATE');
                                }}
                                style={{ marginTop: 10, borderColor: colors.primary + '66', borderRadius: 10 }}
                            >
                                {`Fix Balance History / Adjustments${adjustmentCount > 0 ? ` (${adjustmentCount})` : ''}`}
                            </Button>
                        )}
                        {account && onDeleteRequest && (
                            <Button 
                                mode="text" 
                                textColor={colors.error} 
                                icon="trash-can-outline" 
                                onPress={() => {
                                    onDismiss();
                                    onDeleteRequest(account);
                                }}
                                style={{ marginTop: 4 }}
                            >
                                Delete or Clear Account Data
                            </Button>
                        )}
                    </KeyboardAwareScrollView>
                </Dialog.ScrollArea>
                <Dialog.Actions>
                    <Button onPress={onDismiss} disabled={isProcessing} textColor={colors.textSecondary}>{t('common.cancel')}</Button>
                    <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={handleSave} loading={isProcessing} disabled={isProcessing} style={{ borderRadius: 8 }}>{t('common.save')}</Button>
                </Dialog.Actions>
            </Dialog>
            {showAdjDatePicker && (
                <NativeDateTimePicker
                    value={adjustmentDate}
                    mode="date"
                    display="default"
                    onValueChange={(_, selected) => {
                        setShowAdjDatePicker(false);
                        if (selected) {
                            const updated = new Date(selected);
                            updated.setHours(adjustmentDate.getHours(), adjustmentDate.getMinutes(), 0, 0);
                            setAdjustmentDate(updated);
                        }
                    }}
                    onDismiss={() => setShowAdjDatePicker(false)}
                />
            )}
            {showAdjTimePicker && (
                <NativeDateTimePicker
                    value={adjustmentDate}
                    mode="time"
                    display="default"
                    onValueChange={(_, selected) => {
                        setShowAdjTimePicker(false);
                        if (selected) {
                            const updated = new Date(adjustmentDate);
                            updated.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
                            setAdjustmentDate(updated);
                        }
                    }}
                    onDismiss={() => setShowAdjTimePicker(false)}
                />
            )}
        </Portal>
    );
});

interface DeleteAccountDialogProps {
    visible: boolean;
    account: Account | null;
    onDismiss: () => void;
    onDeleteAccount: (id: number, rollback: boolean) => Promise<void>;
    onClearTransactions: (id: number, rollback: boolean) => Promise<void>;
}

const DeleteAccountDialog = React.memo(function DeleteAccountDialog({
    visible,
    account,
    onDismiss,
    onDeleteAccount,
    onClearTransactions,
}: DeleteAccountDialogProps) {
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const [info, setInfo] = useState<AccountDeletionInfo | null>(null);
    const [isLoadingInfo, setIsLoadingInfo] = useState(true);
    const [rollbackOtherAccounts, setRollbackOtherAccounts] = useState(true);
    const [isExecuting, setIsExecuting] = useState(false);

    useEffect(() => {
        if (!visible || !account) return;
        let isActive = true;
        getAccountDeletionInfo(account.id)
            .then((res) => {
                if (isActive) {
                    setInfo(res);
                    setIsLoadingInfo(false);
                }
            })
            .catch((err) => {
                if (isActive) {
                    console.error('Error loading account deletion info', err);
                    setIsLoadingInfo(false);
                }
            });
        return () => {
            isActive = false;
        };
    }, [visible, account]);

    if (!account) return null;

    return (
        <Portal>
            <Dialog visible={visible} onDismiss={() => !isExecuting && onDismiss()} style={styles.dialogCard}>
                <Dialog.Title style={[styles.dialogTitle, { color: colors.error }]}>
                    Delete or Clear Account
                </Dialog.Title>
                <Dialog.Content>
                    <View style={styles.delAccountHeader}>
                        <View style={{ marginRight: 12 }}>
                            <AppIcon3D
                                name={account.type === 'BANK' ? 'bank' : account.type === 'CREDIT' ? 'credit' : account.type === 'IOU' ? 'iou' : 'cash'}
                                size="small"
                            />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.delAccountName} numberOfLines={1}>{account.name}</Text>
                            <Text style={styles.delAccountMeta}>{account.type} • {formatAmount(account.balance, { forcedDecimals: 2 })}</Text>
                        </View>
                    </View>

                    {isLoadingInfo ? (
                        <View style={{ paddingVertical: 24, alignItems: 'center' }}>
                            <ActivityIndicator size="small" color={colors.primary} />
                            <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 8 }}>Checking transactions and transfers...</Text>
                        </View>
                    ) : (
                        <View style={{ marginTop: 4 }}>
                            <View style={styles.infoSummaryBox}>
                                <View style={styles.infoRow}>
                                    <MaterialCommunityIcons name="receipt" size={16} color={colors.textSecondary} style={{ marginRight: 6 }} />
                                    <Text style={styles.infoRowText}>
                                        <Text style={{ fontWeight: '700', color: colors.text }}>{info?.totalTransactions ?? 0}</Text> transaction{(info?.totalTransactions ?? 0) !== 1 ? 's' : ''} attached
                                    </Text>
                                </View>
                                {(info?.transferCount ?? 0) > 0 && (
                                    <View style={[styles.infoRow, { marginTop: 6 }]}>
                                        <MaterialCommunityIcons name="swap-horizontal" size={16} color="#6366f1" style={{ marginRight: 6 }} />
                                        <Text style={styles.infoRowText}>
                                            <Text style={{ fontWeight: '700', color: colors.text }}>{info?.transferCount}</Text> transfer{(info?.transferCount ?? 0) !== 1 ? 's' : ''} with {info?.affectedOtherAccountNames.join(', ')}
                                        </Text>
                                    </View>
                                )}
                            </View>

                            {(info?.transferCount ?? 0) > 0 && (
                                <View style={styles.rollbackOptionBox}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <View style={{ flex: 1, paddingRight: 8 }}>
                                            <Text style={styles.rollbackTitle}>Rollback Connected Accounts</Text>
                                            <Text style={styles.rollbackSubtitle}>
                                                {rollbackOtherAccounts
                                                    ? 'Reverses transfers on connected accounts (e.g. restores deducted funds to Bank).'
                                                    : 'Leaves other accounts unchanged (does not restore transferred funds).'}
                                            </Text>
                                        </View>
                                        <NativeSwitch
                                            value={rollbackOtherAccounts}
                                            onValueChange={setRollbackOtherAccounts}
                                            color={colors.primary}
                                            disabled={isExecuting}
                                        />
                                    </View>
                                </View>
                            )}

                            <Text style={styles.deleteExplanationText}>
                                • <Text style={{ fontWeight: 'bold' }}>Clear Data Only</Text>: Erases all transactions & schedules, resets balance to {formatAmount(0)}, but keeps the account.{'\n'}
                                • <Text style={{ fontWeight: 'bold' }}>Delete Account</Text>: Permanently deletes the account and all associated data.
                            </Text>
                        </View>
                    )}
                </Dialog.Content>
                <Dialog.Actions style={{ flexDirection: 'column', gap: 8, paddingHorizontal: 16, paddingBottom: 16 }}>
                    <View style={{ flexDirection: 'row', gap: 8, width: '100%' }}>
                        <Button
                            mode="outlined"
                            textColor={colors.warning}
                            style={{ flex: 1, borderColor: colors.warning, borderRadius: 8 }}
                            onPress={async () => {
                                setIsExecuting(true);
                                try {
                                    await onClearTransactions(account.id, rollbackOtherAccounts);
                                } finally {
                                    setIsExecuting(false);
                                }
                            }}
                            loading={isExecuting}
                            disabled={isExecuting || isLoadingInfo}
                        >
                            Clear Data
                        </Button>
                        <Button
                            mode="contained"
                            buttonColor={colors.error}
                            textColor="#fff"
                            style={{ flex: 1, borderRadius: 8 }}
                            onPress={async () => {
                                setIsExecuting(true);
                                try {
                                    await onDeleteAccount(account.id, rollbackOtherAccounts);
                                } finally {
                                    setIsExecuting(false);
                                }
                            }}
                            loading={isExecuting}
                            disabled={isExecuting || isLoadingInfo}
                        >
                            Delete
                        </Button>
                    </View>
                    <Button
                        mode="text"
                        textColor={colors.textSecondary}
                        onPress={onDismiss}
                        disabled={isExecuting}
                        style={{ width: '100%' }}
                    >
                        Cancel
                    </Button>
                </Dialog.Actions>
            </Dialog>
        </Portal>
    );
});



export default function ManageAccountsScreen() {
    const router = useRouter();
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    
    const [isDialogVisible, setIsDialogVisible] = useState(false);
    const [editingAccount, setEditingAccount] = useState<Account | null>(null);

    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [accountToDelete, setAccountToDelete] = useState<Account | null>(null);

    const [isDeleteAccountDataVisible, setIsDeleteAccountDataVisible] = useState(false);
    const [isExportModalVisible, setIsExportModalVisible] = useState(false);
    const [exportAccount, setExportAccount] = useState<Account | null>(null);
    const [isProcessing, setIsProcessing] = useState(false);

    // --- OPTIMIZATION: Track mounted state ---
    const isMounted = useRef(true);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    // --- NEW: Custom Sort Logic ---
    const sortAccounts = useCallback(async (rawAccounts: Account[]) => {
        try {
            const savedOrder = await AsyncStorage.getItem('@account_order');
            if (savedOrder) {
                const orderedIds: number[] = JSON.parse(savedOrder);
                return [...rawAccounts].sort((a, b) => {
                    const indexA = orderedIds.indexOf(a.id);
                    const indexB = orderedIds.indexOf(b.id);
                    // If ID isn't in the saved order (new account), push it to the end
                    if (indexA === -1) return 1;
                    if (indexB === -1) return -1;
                    return indexA - indexB;
                });
            }
        } catch (e) {
            console.error("Failed to load account order", e);
        }
        return rawAccounts;
    }, []);

    const loadData = useCallback(async () => {
        try {
            const fetched = await getAccounts();
            const sorted = await sortAccounts(fetched);
            if (isMounted.current) setAccounts(sorted);
        } catch (e) {
            if (isMounted.current) console.error("Error loading accounts", e);
        } finally {
            if (isMounted.current) setIsLoading(false);
        }
    }, [sortAccounts]);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            if (isActive) loadData();
            return () => { isActive = false; };
        }, [loadData])
    );

    // --- NEW: Save Dragged Order ---
    const handleDragEnd = useCallback(async (newData: Account[]) => {
        setAccounts(newData); // Update UI Instantly
        try {
            const orderedIds = newData.map(acc => acc.id);
            await AsyncStorage.setItem('@account_order', JSON.stringify(orderedIds));
        } catch (e) {
            console.error("Failed to save new order", e);
        }
    }, []);

    const openEditDialog = useCallback((account: Account) => {
        setEditingAccount(account);
        setIsDialogVisible(true);
    }, []);

    const handleSaveEdit = useCallback(async (
        name: string,
        type: AccountType,
        balance: number,
        balanceUpdateMode: BalanceUpdateMode = 'ADJUSTMENT',
        adjustmentDate?: string,
        adjustmentNote?: string
    ) => {
        if (!editingAccount) return;
        setIsProcessing(true);
        try {
            await updateAccount(editingAccount.id, name, type, balance, undefined, balanceUpdateMode, adjustmentDate, adjustmentNote);
            if (isMounted.current) {
                setIsDialogVisible(false);
                await loadData();
            }
        } catch (e: any) {
            if (isMounted.current) Alert.alert("Error", e.message || "Failed to update account");
        } finally {
            if (isMounted.current) setIsProcessing(false);
        }
    }, [editingAccount, loadData]);

    const handleDeleteAccount = useCallback(async (id: number, rollback: boolean) => {
        try {
            await deleteAccount(id, rollback);
            
            // Remove from saved order
            const savedOrder = await AsyncStorage.getItem('@account_order');
            if (savedOrder) {
                const orderedIds: number[] = JSON.parse(savedOrder);
                const newOrder = orderedIds.filter(savedId => savedId !== id);
                await AsyncStorage.setItem('@account_order', JSON.stringify(newOrder));
            }

            if (isMounted.current) {
                setIsDeleteDialogOpen(false);
                setAccountToDelete(null);
                await loadData();
            }
        } catch (e: any) {
            if (isMounted.current) Alert.alert("Error", e.message || "Failed to delete account.");
        }
    }, [loadData]);

    const handleClearTransactions = useCallback(async (id: number, rollback: boolean) => {
        try {
            await clearAccountTransactions(id, rollback);
            if (isMounted.current) {
                setIsDeleteDialogOpen(false);
                setAccountToDelete(null);
                await loadData();
                Alert.alert("Success", `All transactions cleared and balance reset to ${formatAmount(0)}.`);
            }
        } catch (e: any) {
            if (isMounted.current) Alert.alert("Error", e.message || "Failed to clear transactions.");
        }
    }, [loadData]);

    if (isLoading) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color={colors.primary} />
            </View>
        );
    }

    return (
        <GestureHandlerRootView style={styles.container}>
            <View style={styles.subHeaderArea}>
                <Text style={styles.subHeaderText}>Drag handles to prioritize</Text>
                <View style={styles.subHeaderActions}>
                    {accounts.length > 0 && (
                        <TouchableOpacity 
                            style={styles.fixBalancesHeaderBtn} 
                            onPress={() => router.push(APP_ROUTES.BALANCE_FIX)}
                            activeOpacity={0.7}
                        >
                            <MaterialCommunityIcons name="scale-balance" size={14} color={colors.primary} />
                            <Text style={styles.fixBalancesHeaderText}>Fix Balances</Text>
                        </TouchableOpacity>
                    )}
                    {accounts.length > 0 && (
                        <TouchableOpacity 
                            style={styles.deleteAccountDataHeaderBtn} 
                            onPress={() => setIsDeleteAccountDataVisible(true)}
                            activeOpacity={0.7}
                        >
                            <MaterialCommunityIcons name="delete-sweep-outline" size={14} color={colors.error} />
                            <Text style={styles.deleteAccountDataHeaderText}>Delete Data</Text>
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            <View style={styles.card}>
                {accounts.length === 0 ? (
                    <View style={{ padding: 20 }}>
                        <Text variant="bodyMedium" style={styles.noDataText}>No accounts found.</Text>
                    </View>
                ) : (
                    <View style={{ flex: 1 }}>
                        <DraggableFlatList
                            data={accounts}
                            onDragEnd={({ data }) => handleDragEnd(data)}
                            keyExtractor={(item) => item.id.toString()}
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 80 }}
                            renderItem={({ item, drag, isActive, getIndex }) => {
                                const index = getIndex();
                                const isDefault = index === 0;

                                return (
                                    <ScaleDecorator>
                                        <View style={[styles.itemContainer, isActive && styles.activeItem]}>
                                            <TouchableOpacity onLongPress={drag} style={styles.dragHandle}>
                                                <MaterialCommunityIcons name="drag-horizontal" size={24} color={colors.textMuted} />
                                            </TouchableOpacity>
                                            
                                            <View style={{ marginRight: 12 }}>
                                                <AppIcon3D 
                                                    name={item.type === 'BANK' ? 'bank' : item.type === 'CREDIT' ? 'credit' : item.type === 'IOU' ? 'iou' : 'cash'} 
                                                    size="small" 
                                                />
                                            </View>

                                            <View style={styles.textContainer}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                                    <Text style={styles.accountName} numberOfLines={1}>{item.name}</Text>
                                                    {/* --- NEW: Default Tag --- */}
                                                    {isDefault && (
                                                        <View style={styles.defaultTag}>
                                                            <Text style={styles.defaultTagText}>DEFAULT</Text>
                                                        </View>
                                                    )}
                                                </View>
                                                <Text style={styles.accountDesc}>{item.type} • {formatAmount(item.balance, { forcedDecimals: 2 })}</Text>
                                            </View>

                                            <View style={styles.actionRow}>
                                                <IconButton 
                                                    icon="file-document-outline" 
                                                    iconColor={colors.primary} 
                                                    size={20} 
                                                    onPress={() => {
                                                        setExportAccount(item);
                                                        setIsExportModalVisible(true);
                                                    }} 
                                                    disabled={isProcessing} 
                                                    style={{ margin: 0 }} 
                                                />
                                                <IconButton icon="pencil-outline" iconColor={colors.primary} size={20} onPress={() => openEditDialog(item)} disabled={isProcessing} style={{ margin: 0 }} />
                                                <IconButton 
                                                    icon="trash-can-outline" 
                                                    iconColor={colors.error} 
                                                    size={20} 
                                                    onPress={() => {
                                                        setAccountToDelete(item);
                                                        setIsDeleteDialogOpen(true);
                                                    }} 
                                                    disabled={isProcessing} 
                                                    style={{ margin: 0 }} 
                                                />
                                            </View>
                                        </View>
                                        {index !== accounts.length - 1 && <Divider style={{ marginLeft: 64, backgroundColor: colors.divider }} />}
                                    </ScaleDecorator>
                                );
                            }}
                        />
                    </View>
                )}
            </View>

            <FAB icon="plus" style={[styles.fab, { bottom: Math.max(insets.bottom, 16) }]} onPress={() => router.push(APP_ROUTES.ADD_ACCOUNT)} label="Add Account" color={colors.fabIcon} />

            {isDialogVisible && editingAccount && (
                <EditAccountDialog 
                    key={editingAccount.id}
                    visible={isDialogVisible}
                    account={editingAccount}
                    onDismiss={() => setIsDialogVisible(false)}
                    onSave={handleSaveEdit}
                    onOpenPointBalance={(acc, tab) => {
                        router.push({
                            pathname: APP_ROUTES.BALANCE_FIX,
                            params: {
                                accountId: String(acc.id),
                                initialTab: tab === 'ADJUSTMENTS' ? 'ADJUSTMENTS' : 'TIMELINE',
                            },
                        });
                    }}
                    onDeleteRequest={(acc) => {
                        setAccountToDelete(acc);
                        setIsDeleteDialogOpen(true);
                    }}
                />
            )}

            {isDeleteDialogOpen && accountToDelete && (
                <DeleteAccountDialog
                    key={accountToDelete.id}
                    visible={isDeleteDialogOpen}
                    account={accountToDelete}
                    onDismiss={() => {
                        setIsDeleteDialogOpen(false);
                        setAccountToDelete(null);
                    }}
                    onDeleteAccount={handleDeleteAccount}
                    onClearTransactions={handleClearTransactions}
                />
            )}

            {isDeleteAccountDataVisible && (
                <DeleteAccountDataDialog
                    visible={isDeleteAccountDataVisible}
                    onDismiss={() => setIsDeleteAccountDataVisible(false)}
                    onComplete={loadData}
                />
            )}

            <ExportStatementModal
                visible={isExportModalVisible}
                onClose={() => {
                    setIsExportModalVisible(false);
                    setExportAccount(null);
                }}
                initialType="ACCOUNT_STATEMENT"
                initialAccount={exportAccount}
            />
        </GestureHandlerRootView>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    subHeaderArea: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    subHeaderText: { color: colors.textMuted, fontWeight: 'bold', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, flexShrink: 1 },
    subHeaderActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    fixBalancesHeaderBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eef2ff', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, borderWidth: 1, borderColor: isDark ? 'rgba(99, 102, 241, 0.3)' : '#c7d2fe' },
    fixBalancesHeaderText: { fontSize: 11, fontWeight: '700', color: colors.primary, marginLeft: 4 },
    deleteAccountDataHeaderBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, borderWidth: 1, borderColor: isDark ? 'rgba(239, 68, 68, 0.3)' : '#fecaca' },
    deleteAccountDataHeaderText: { fontSize: 11, fontWeight: '700', color: colors.error, marginLeft: 4 },
    
    card: { flex: 1, marginHorizontal: 16, marginBottom: 16, backgroundColor: colors.card, borderRadius: 20, elevation: 1, overflow: 'hidden', borderWidth: isDark ? 1 : 0, borderColor: colors.cardBorder },
    noDataText: { color: colors.textMuted, fontStyle: 'italic', textAlign: 'center', marginVertical: 20 },
    
    itemContainer: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 8, backgroundColor: colors.card },
    activeItem: { backgroundColor: colors.surfaceVariant, elevation: 2 },
    
    dragHandle: { paddingRight: 8, paddingVertical: 8, justifyContent: 'center' },
    iconBox: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
    
    textContainer: { flex: 1, justifyContent: 'center' },
    accountName: { fontSize: 15, fontWeight: '700', color: colors.text, flexShrink: 1 },
    accountDesc: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
    
    defaultTag: { backgroundColor: colors.successLight, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, marginLeft: 8, flexShrink: 0 },
    defaultTagText: { color: colors.success, fontSize: 9, fontWeight: 'bold', letterSpacing: 0.5 },

    actionRow: { flexDirection: 'row', alignItems: 'center', flexShrink: 0 },
    
    dialogCard: { backgroundColor: colors.card, borderRadius: 24, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    dialogTitle: { fontWeight: 'bold', color: colors.text },
    dialogInput: { marginBottom: 12, backgroundColor: colors.surfaceVariant },
    balanceModeBox: { marginTop: 12, padding: 10, borderRadius: 12, backgroundColor: colors.surfaceVariant, borderWidth: 1, borderColor: colors.border, gap: 6 },
    balanceModeTitle: { fontSize: 11.5, fontWeight: '700', color: colors.textSecondary, marginBottom: 2 },
    balanceModeOption: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 8, borderRadius: 10, borderWidth: 1, borderColor: 'transparent' },
    balanceModeOptionActive: { borderColor: colors.primary, backgroundColor: isDark ? 'rgba(99,102,241,0.12)' : '#eef2ff' },
    balanceModeOptTitle: { fontSize: 12.5, fontWeight: '700', color: colors.text },
    balanceModeOptDesc: { fontSize: 11, color: colors.textSecondary, marginTop: 1 },
    
    delAccountHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
    delAccountName: { fontSize: 16, fontWeight: '700', color: colors.text },
    delAccountMeta: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
    infoSummaryBox: { backgroundColor: colors.surfaceVariant, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, marginBottom: 12 },
    infoRow: { flexDirection: 'row', alignItems: 'center' },
    infoRowText: { fontSize: 13, color: colors.textSecondary, flex: 1 },
    rollbackOptionBox: { backgroundColor: isDark ? colors.surfaceElevated : '#f0f4ff', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: isDark ? colors.border : '#d0dcff', marginBottom: 12 },
    rollbackTitle: { fontSize: 13, fontWeight: '700', color: colors.text, marginBottom: 2 },
    rollbackSubtitle: { fontSize: 11, color: colors.textSecondary, lineHeight: 15 },
    deleteExplanationText: { fontSize: 11, color: colors.textMuted, lineHeight: 16, marginTop: 4 },

    fab: { position: 'absolute', margin: 16, right: 0, bottom: 0, backgroundColor: colors.fabBg, borderRadius: 16 }
});