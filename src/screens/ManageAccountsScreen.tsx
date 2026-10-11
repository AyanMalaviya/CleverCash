// src/screens/ManageAccountsScreen.tsx
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { View, StyleSheet, Alert, Keyboard, TouchableOpacity } from 'react-native';
import { Card, Text, FAB, IconButton, Divider, Dialog, Portal, TextInput as PaperInput, Button, SegmentedButtons, ActivityIndicator, Switch } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DraggableFlatList, { ScaleDecorator } from 'react-native-draggable-flatlist';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { 
    getAccounts, updateAccount, deleteAccount, clearAccountTransactions, 
    getAccountDeletionInfo, AccountDeletionInfo,
    getAccountsByTypeSummary, purgeAccountsByType, AccountsByTypeSummary 
} from '../database/services';
import { Account, AccountType } from '../types/database';
import { useAppTheme, AppColors } from '../context/ThemeContext';

const EditAccountDialog = React.memo(function EditAccountDialog({ 
    visible, account, onDismiss, onSave, onDeleteRequest 
}: { 
    visible: boolean, 
    account: Account | null, 
    onDismiss: () => void, 
    onSave: (name: string, type: AccountType, balance: number) => Promise<void>,
    onDeleteRequest?: (account: Account) => void
}) {
    const { colors, isDark } = useAppTheme();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const [name, setName] = useState(account?.name ?? '');
    const [type, setType] = useState<AccountType>(account?.type ?? 'CASH');
    const [balance, setBalance] = useState(account ? account.balance.toString() : '');
    const [isProcessing, setIsProcessing] = useState(false);

    const handleSave = async () => {
        Keyboard.dismiss();
        if (!name.trim()) {
            Alert.alert("Error", "Account name cannot be empty");
            return;
        }
        setIsProcessing(true);
        const safeBalance = isNaN(parseFloat(balance)) ? 0 : parseFloat(balance);
        await onSave(name.trim(), type, safeBalance);
        setIsProcessing(false);
    };

    return (
        <Portal>
            <Dialog visible={visible} onDismiss={() => !isProcessing && onDismiss()} style={styles.dialogCard}>
                <Dialog.Title style={styles.dialogTitle}>Edit Account</Dialog.Title>
                <Dialog.Content>
                    <SegmentedButtons
                        value={type}
                        onValueChange={(val) => setType(val as AccountType)}
                        buttons={[
                            { value: 'CASH', label: 'Cash' },
                            { value: 'BANK', label: 'Bank' },
                            { value: 'CREDIT', label: 'Credit' },
                            { value: 'IOU', label: 'IOU' }
                        ]}
                        style={styles.dialogInput}
                        density="small"
                    />
                    <PaperInput 
                        label="Account Name" 
                        value={name} 
                        onChangeText={setName} 
                        mode="outlined" 
                        style={styles.dialogInput} 
                        disabled={isProcessing}
                        autoCorrect={false}
                        textColor={colors.text}
                        outlineColor={colors.border}
                        activeOutlineColor={colors.primary}
                    />
                    <PaperInput 
                        label="Current Balance (₹)" 
                        value={balance} 
                        onChangeText={setBalance} 
                        keyboardType="numeric" 
                        mode="outlined" 
                        disabled={isProcessing}
                        textColor={colors.text}
                        outlineColor={colors.border}
                        activeOutlineColor={colors.primary}
                    />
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
                </Dialog.Content>
                <Dialog.Actions>
                    <Button onPress={onDismiss} disabled={isProcessing} textColor={colors.textSecondary}>Cancel</Button>
                    <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={handleSave} loading={isProcessing} disabled={isProcessing} style={{ borderRadius: 8 }}>Save</Button>
                </Dialog.Actions>
            </Dialog>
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
                        <View style={styles.iconBox}>
                            <MaterialCommunityIcons
                                name={account.type === 'BANK' ? 'bank' : account.type === 'CREDIT' ? 'credit-card' : account.type === 'IOU' ? 'account' : 'cash'}
                                size={24}
                                color={colors.primary}
                            />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.delAccountName} numberOfLines={1}>{account.name}</Text>
                            <Text style={styles.delAccountMeta}>{account.type} • ₹{account.balance.toFixed(2)}</Text>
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
                                        <Switch
                                            value={rollbackOtherAccounts}
                                            onValueChange={setRollbackOtherAccounts}
                                            color={colors.primary}
                                            disabled={isExecuting}
                                        />
                                    </View>
                                </View>
                            )}

                            <Text style={styles.deleteExplanationText}>
                                • <Text style={{ fontWeight: 'bold' }}>Clear Data Only</Text>: Erases all transactions & schedules, resets balance to ₹0, but keeps the account.{'\n'}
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

interface PurgeCashDialogProps {
    visible: boolean;
    onDismiss: () => void;
    onPurgeComplete: () => Promise<void>;
}

const PurgeCashDialog = React.memo(function PurgeCashDialog({
    visible,
    onDismiss,
    onPurgeComplete,
}: PurgeCashDialogProps) {
    const { colors, isDark } = useAppTheme();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const [summary, setSummary] = useState<AccountsByTypeSummary | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [deleteAccounts, setDeleteAccounts] = useState(false);
    const [rollbackOtherAccounts, setRollbackOtherAccounts] = useState(true);
    const [isExecuting, setIsExecuting] = useState(false);

    useEffect(() => {
        if (!visible) return;
        let isActive = true;
        getAccountsByTypeSummary('CASH')
            .then((res) => {
                if (isActive) {
                    setSummary(res);
                    setIsLoading(false);
                }
            })
            .catch((err) => {
                if (isActive) {
                    console.error('Error loading cash summary', err);
                    setIsLoading(false);
                }
            });
        return () => {
            isActive = false;
        };
    }, [visible]);

    const handlePurge = async () => {
        setIsExecuting(true);
        try {
            await purgeAccountsByType('CASH', deleteAccounts, rollbackOtherAccounts);
            if (deleteAccounts) {
                const savedOrder = await AsyncStorage.getItem('@account_order');
                if (savedOrder && summary) {
                    const deletedIds = summary.accounts.map(a => a.id);
                    const orderedIds: number[] = JSON.parse(savedOrder);
                    const newOrder = orderedIds.filter(id => !deletedIds.includes(id));
                    await AsyncStorage.setItem('@account_order', JSON.stringify(newOrder));
                }
            }
            onDismiss();
            await onPurgeComplete();
            Alert.alert("Success", "All cash transactions and data have been purged successfully.");
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to purge cash accounts.");
        } finally {
            setIsExecuting(false);
        }
    };

    return (
        <Portal>
            <Dialog visible={visible} onDismiss={() => !isExecuting && onDismiss()} style={styles.dialogCard}>
                <Dialog.Title style={[styles.dialogTitle, { color: colors.warning }]}>
                    Purge All Cash Data
                </Dialog.Title>
                <Dialog.Content>
                    {isLoading ? (
                        <View style={{ paddingVertical: 24, alignItems: 'center' }}>
                            <ActivityIndicator size="small" color={colors.warning} />
                            <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 8 }}>Scanning cash accounts...</Text>
                        </View>
                    ) : summary && summary.accounts.length === 0 ? (
                        <View style={{ paddingVertical: 16, alignItems: 'center' }}>
                            <MaterialCommunityIcons name="information-outline" size={32} color={colors.textMuted} style={{ marginBottom: 8 }} />
                            <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>No Cash accounts found in your database.</Text>
                        </View>
                    ) : (
                        <View style={{ marginTop: 4 }}>
                            <View style={styles.infoSummaryBox}>
                                <View style={styles.infoRow}>
                                    <MaterialCommunityIcons name="wallet" size={16} color={colors.textSecondary} style={{ marginRight: 6 }} />
                                    <Text style={styles.infoRowText}>
                                        <Text style={{ fontWeight: '700', color: colors.text }}>{summary?.accounts.length}</Text> Cash account{(summary?.accounts.length ?? 0) !== 1 ? 's' : ''} ({summary?.accounts.map(a => a.name).join(', ')})
                                    </Text>
                                </View>
                                <View style={[styles.infoRow, { marginTop: 6 }]}>
                                    <MaterialCommunityIcons name="receipt" size={16} color={colors.textSecondary} style={{ marginRight: 6 }} />
                                    <Text style={styles.infoRowText}>
                                        <Text style={{ fontWeight: '700', color: colors.text }}>{summary?.totalTransactions}</Text> cash transaction{(summary?.totalTransactions ?? 0) !== 1 ? 's' : ''} to delete
                                    </Text>
                                </View>
                                {(summary?.externalTransferCount ?? 0) > 0 && (
                                    <View style={[styles.infoRow, { marginTop: 6 }]}>
                                        <MaterialCommunityIcons name="swap-horizontal" size={16} color="#6366f1" style={{ marginRight: 6 }} />
                                        <Text style={styles.infoRowText}>
                                            <Text style={{ fontWeight: '700', color: colors.text }}>{summary?.externalTransferCount}</Text> transfer{(summary?.externalTransferCount ?? 0) !== 1 ? 's' : ''} connected with {summary?.externalAccountNames.join(', ')}
                                        </Text>
                                    </View>
                                )}
                            </View>

                            {(summary?.externalTransferCount ?? 0) > 0 && (
                                <View style={styles.rollbackOptionBox}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <View style={{ flex: 1, paddingRight: 8 }}>
                                            <Text style={styles.rollbackTitle}>Rollback Connected Accounts</Text>
                                            <Text style={styles.rollbackSubtitle}>
                                                {rollbackOtherAccounts 
                                                    ? 'Reverses transfers on connected accounts (e.g. restores Bank balances).' 
                                                    : 'Leaves other accounts unchanged.'}
                                            </Text>
                                        </View>
                                        <Switch 
                                            value={rollbackOtherAccounts} 
                                            onValueChange={setRollbackOtherAccounts} 
                                            color={colors.primary} 
                                            disabled={isExecuting}
                                        />
                                    </View>
                                </View>
                            )}

                            <View style={[styles.rollbackOptionBox, { marginTop: 10 }]}>
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                    <View style={{ flex: 1, paddingRight: 8 }}>
                                        <Text style={styles.rollbackTitle}>Delete Cash Accounts</Text>
                                        <Text style={styles.rollbackSubtitle}>
                                            {deleteAccounts 
                                                ? 'Permanently deletes cash account entries from database.' 
                                                : 'Keeps cash accounts, sets balance to ₹0, and deletes all transactions.'}
                                        </Text>
                                    </View>
                                    <Switch 
                                        value={deleteAccounts} 
                                        onValueChange={setDeleteAccounts} 
                                        color={colors.warning} 
                                        disabled={isExecuting}
                                    />
                                </View>
                            </View>
                        </View>
                    )}
                </Dialog.Content>
                <Dialog.Actions>
                    <Button onPress={onDismiss} disabled={isExecuting} textColor={colors.textSecondary}>Cancel</Button>
                    {summary && summary.accounts.length > 0 && (
                        <Button 
                            mode="contained" 
                            buttonColor={colors.warning} 
                            textColor="#fff"
                            onPress={handlePurge} 
                            loading={isExecuting} 
                            disabled={isExecuting || isLoading}
                            style={{ borderRadius: 8 }}
                        >
                            Purge Cash Data
                        </Button>
                    )}
                </Dialog.Actions>
            </Dialog>
        </Portal>
    );
});

export default function ManageAccountsScreen({ navigation }: any) {
    const { colors, isDark } = useAppTheme();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    
    const [isDialogVisible, setIsDialogVisible] = useState(false);
    const [editingAccount, setEditingAccount] = useState<Account | null>(null);

    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
    const [accountToDelete, setAccountToDelete] = useState<Account | null>(null);

    const [isPurgeCashVisible, setIsPurgeCashVisible] = useState(false);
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

    const handleSaveEdit = useCallback(async (name: string, type: AccountType, balance: number) => {
        if (!editingAccount) return;
        setIsProcessing(true);
        try {
            await updateAccount(editingAccount.id, name, type, balance);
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
                Alert.alert("Success", "All transactions cleared and balance reset to ₹0.");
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
                {accounts.some(a => a.type === 'CASH') && (
                    <TouchableOpacity 
                        style={styles.purgeCashHeaderBtn} 
                        onPress={() => setIsPurgeCashVisible(true)}
                        activeOpacity={0.7}
                    >
                        <MaterialCommunityIcons name="cash-remove" size={14} color={colors.warning} />
                        <Text style={styles.purgeCashHeaderText}>Purge Cash Data</Text>
                    </TouchableOpacity>
                )}
            </View>

            <Card style={styles.card}>
                {accounts.length === 0 ? (
                    <Card.Content>
                        <Text variant="bodyMedium" style={styles.noDataText}>No accounts found.</Text>
                    </Card.Content>
                ) : (
                    <View style={{ height: '90%' }}>
                        <DraggableFlatList
                            data={accounts}
                            onDragEnd={({ data }) => handleDragEnd(data)}
                            keyExtractor={(item) => item.id.toString()}
                            showsVerticalScrollIndicator={false}
                            renderItem={({ item, drag, isActive, getIndex }) => {
                                const index = getIndex();
                                const isDefault = index === 0;

                                return (
                                    <ScaleDecorator>
                                        <View style={[styles.itemContainer, isActive && styles.activeItem]}>
                                            <TouchableOpacity onLongPress={drag} style={styles.dragHandle}>
                                                <MaterialCommunityIcons name="drag-horizontal" size={24} color={colors.textMuted} />
                                            </TouchableOpacity>
                                            
                                            <View style={styles.iconBox}>
                                                <MaterialCommunityIcons 
                                                    name={item.type === 'BANK' ? 'bank' : item.type === 'CREDIT' ? 'credit-card' : item.type === 'IOU' ? 'account' : 'cash'} 
                                                    size={24} 
                                                    color={colors.primary} 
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
                                                <Text style={styles.accountDesc}>{item.type} • ₹{item.balance.toFixed(2)}</Text>
                                            </View>

                                            <View style={styles.actionRow}>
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
            </Card>

            <FAB icon="plus" style={styles.fab} onPress={() => navigation.navigate('AddAccount')} label="Add Account" color={colors.onPrimary} />

            {isDialogVisible && editingAccount && (
                <EditAccountDialog 
                    key={editingAccount.id}
                    visible={isDialogVisible}
                    account={editingAccount}
                    onDismiss={() => setIsDialogVisible(false)}
                    onSave={handleSaveEdit}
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

            {isPurgeCashVisible && (
                <PurgeCashDialog
                    key={isPurgeCashVisible ? 'open' : 'closed'}
                    visible={isPurgeCashVisible}
                    onDismiss={() => setIsPurgeCashVisible(false)}
                    onPurgeComplete={loadData}
                />
            )}
        </GestureHandlerRootView>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    subHeaderArea: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    subHeaderText: { color: colors.textMuted, fontWeight: 'bold', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1 },
    purgeCashHeaderBtn: { flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? colors.surfaceElevated : '#fff3e0', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, borderWidth: 1, borderColor: isDark ? colors.border : '#ffe0b2' },
    purgeCashHeaderText: { fontSize: 11, fontWeight: '700', color: colors.warning, marginLeft: 4 },
    
    card: { marginHorizontal: 16, marginBottom: 16, backgroundColor: colors.card, borderRadius: 20, elevation: 1, overflow: 'hidden', borderWidth: isDark ? 1 : 0, borderColor: colors.cardBorder },
    noDataText: { color: colors.textMuted, fontStyle: 'italic', textAlign: 'center', marginVertical: 20 },
    
    itemContainer: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 8, backgroundColor: colors.card },
    activeItem: { backgroundColor: colors.surfaceVariant, elevation: 2 },
    
    dragHandle: { paddingRight: 8, paddingVertical: 8, justifyContent: 'center' },
    iconBox: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
    
    textContainer: { flex: 1, justifyContent: 'center' },
    accountName: { fontSize: 15, fontWeight: '700', color: colors.text },
    accountDesc: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
    
    defaultTag: { backgroundColor: colors.successLight, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, marginLeft: 8 },
    defaultTagText: { color: colors.success, fontSize: 9, fontWeight: 'bold', letterSpacing: 0.5 },

    actionRow: { flexDirection: 'row', alignItems: 'center' },
    
    dialogCard: { backgroundColor: colors.card, borderRadius: 24, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    dialogTitle: { fontWeight: 'bold', color: colors.text },
    dialogInput: { marginBottom: 12, backgroundColor: colors.surfaceVariant },
    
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

    fab: { position: 'absolute', margin: 16, right: 0, bottom: 0, backgroundColor: colors.primary, borderRadius: 16 }
});