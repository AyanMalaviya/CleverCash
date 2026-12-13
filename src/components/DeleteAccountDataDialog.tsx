// src/components/DeleteAccountDataDialog.tsx
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { View, StyleSheet, TouchableOpacity, Alert, Keyboard, Platform, useWindowDimensions } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { Dialog, Portal, Text, Button, TextInput as PaperInput, ActivityIndicator, Divider } from 'react-native-paper';
import { NativeSwitch } from './ui';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { 
    getAccounts, getSelectedAccountsSummary, purgeSelectedAccounts, SelectedAccountsSummary 
} from '../database/services';
import { Account } from '../types/database';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';

export interface DeleteAccountDataDialogProps {
    visible: boolean;
    onDismiss: () => void;
    onComplete: () => Promise<void> | void;
    initialSelectedAccountId?: number;
}

export const DeleteAccountDataDialog = React.memo(function DeleteAccountDataDialog({
    visible,
    onDismiss,
    onComplete,
    initialSelectedAccountId,
}: DeleteAccountDataDialogProps) {
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();
    const { t } = useLanguage();
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [allAccounts, setAllAccounts] = useState<Account[]>([]);
    const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
    const [summary, setSummary] = useState<SelectedAccountsSummary | null>(null);
    const [isLoadingAccounts, setIsLoadingAccounts] = useState(true);
    const [isLoadingSummary, setIsLoadingSummary] = useState(false);

    const [deleteAccounts, setDeleteAccounts] = useState(false);
    const [rollbackOtherAccounts, setRollbackOtherAccounts] = useState(true);
    const [confirmText, setConfirmText] = useState('');
    const [isExecuting, setIsExecuting] = useState(false);

    // Load all accounts when dialog opens
    useEffect(() => {
        if (!visible) return;
        let isActive = true;
        setIsLoadingAccounts(true);
        setConfirmText('');
        setDeleteAccounts(false);
        setRollbackOtherAccounts(true);

        getAccounts()
            .then((accs) => {
                if (!isActive) return;
                setAllAccounts(accs);
                setIsLoadingAccounts(false);
                if (initialSelectedAccountId && accs.some(a => a.id === initialSelectedAccountId)) {
                    setSelectedIds(new Set([initialSelectedAccountId]));
                } else {
                    setSelectedIds(new Set());
                }
            })
            .catch((e) => {
                if (!isActive) return;
                console.error("Failed to load accounts for delete dialog:", e);
                setIsLoadingAccounts(false);
            });

        return () => {
            isActive = false;
        };
    }, [visible, initialSelectedAccountId]);

    // Fetch summary when selection changes
    useEffect(() => {
        if (!visible) return;
        let isActive = true;
        const ids = Array.from(selectedIds);
        if (ids.length === 0) {
            setSummary(null);
            return;
        }

        setIsLoadingSummary(true);
        getSelectedAccountsSummary(ids)
            .then((res) => {
                if (isActive) {
                    setSummary(res);
                    setIsLoadingSummary(false);
                }
            })
            .catch((e) => {
                if (isActive) {
                    console.error("Failed to fetch selected accounts summary:", e);
                    setIsLoadingSummary(false);
                }
            });

        return () => {
            isActive = false;
        };
    }, [visible, selectedIds]);

    const toggleSelectAccount = useCallback((id: number) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });
    }, []);

    const handleSelectAll = useCallback(() => {
        if (selectedIds.size === allAccounts.length) {
            setSelectedIds(new Set());
        } else {
            setSelectedIds(new Set(allAccounts.map(a => a.id)));
        }
    }, [allAccounts, selectedIds.size]);

    const isConfirmed = confirmText.trim().toLowerCase() === 'confirm';
    const canDelete = selectedIds.size > 0 && isConfirmed && !isExecuting && !isLoadingSummary;

    const handleExecute = async () => {
        if (!canDelete) return;
        Keyboard.dismiss();
        setIsExecuting(true);
        try {
            const ids = Array.from(selectedIds);
            const res = await purgeSelectedAccounts(ids, deleteAccounts, rollbackOtherAccounts);

            if (deleteAccounts) {
                const savedOrder = await AsyncStorage.getItem('@account_order');
                if (savedOrder) {
                    const orderedIds: number[] = JSON.parse(savedOrder);
                    const newOrder = orderedIds.filter(id => !ids.includes(id));
                    await AsyncStorage.setItem('@account_order', JSON.stringify(newOrder));
                }
            }

            onDismiss();
            await onComplete();
            Alert.alert(
                "Data Deleted",
                `Successfully deleted ${res.deletedTransactionsCount} transaction(s) across ${res.affectedAccountsCount} account(s).${rollbackOtherAccounts ? ' Connected transfer balances were rolled back.' : ''}`
            );
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to delete account data.");
        } finally {
            setIsExecuting(false);
        }
    };

    const getAccountIcon = (type: string) => {
        switch (type) {
            case 'BANK': return 'bank';
            case 'CREDIT': return 'credit-card';
            case 'IOU': return 'account';
            default: return 'cash';
        }
    };

    return (
        <Portal>
            <Dialog 
                visible={visible} 
                onDismiss={() => !isExecuting && onDismiss()} 
                style={[
                    styles.dialogCard,
                    {
                        maxHeight: Math.min(windowHeight * 0.85, 680),
                        width: Math.min(windowWidth - 28, 480),
                        alignSelf: 'center',
                    },
                ]}
            >
                <Dialog.Icon icon="delete-sweep-outline" color={colors.error} size={32} />
                <Dialog.Title style={[styles.dialogTitle, { textAlign: 'center' }]}>
                    {t('manageAccounts.deleteAccountDataTitle')}
                </Dialog.Title>

                <Dialog.ScrollArea style={styles.scrollArea}>
                    <KeyboardAwareScrollView 
                        showsVerticalScrollIndicator={true}
                        keyboardShouldPersistTaps="handled"
                        bottomOffset={Platform.OS === 'ios' ? 24 : 36}
                        contentContainerStyle={{ paddingVertical: 12 }}
                    >
                        {isLoadingAccounts ? (
                            <View style={{ paddingVertical: 32, alignItems: 'center' }}>
                                <ActivityIndicator size="small" color={colors.primary} />
                                <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 8 }}>
                                    {t('manageAccounts.loadingAccounts')}
                                </Text>
                            </View>
                        ) : allAccounts.length === 0 ? (
                            <View style={{ paddingVertical: 24, alignItems: 'center' }}>
                                <MaterialCommunityIcons name="information-outline" size={32} color={colors.textMuted} style={{ marginBottom: 8 }} />
                                <Text style={{ color: colors.textSecondary, textAlign: 'center' }}>
                                    {t('manageAccounts.noAccountsFound')}
                                </Text>
                            </View>
                        ) : (
                            <View>
                                {/* Account Selection Header */}
                                <View style={styles.selectionHeaderRow}>
                                    <Text style={styles.sectionLabel}>{t('manageAccounts.selectAccountsPrompt')}</Text>
                                    <TouchableOpacity onPress={handleSelectAll} disabled={isExecuting} activeOpacity={0.7}>
                                        <Text style={styles.selectAllBtnText}>
                                            {selectedIds.size === allAccounts.length ? t('common.deselectAll') : t('common.selectAll')}
                                        </Text>
                                    </TouchableOpacity>
                                </View>

                                {/* Accounts List */}
                                <View style={styles.accountsListBox}>
                                    {allAccounts.map((account, index) => {
                                        const isSelected = selectedIds.has(account.id);
                                        return (
                                            <View key={account.id}>
                                                <TouchableOpacity
                                                    style={[styles.accountRow, isSelected && styles.accountRowSelected]}
                                                    onPress={() => !isExecuting && toggleSelectAccount(account.id)}
                                                    activeOpacity={0.7}
                                                    disabled={isExecuting}
                                                >
                                                    <MaterialCommunityIcons
                                                        name={isSelected ? 'checkbox-marked' : 'checkbox-blank-outline'}
                                                        size={22}
                                                        color={isSelected ? colors.error : colors.textMuted}
                                                        style={{ marginRight: 10 }}
                                                    />
                                                    <View style={[styles.accountIconBox, isSelected && styles.accountIconBoxSelected]}>
                                                        <MaterialCommunityIcons
                                                            name={getAccountIcon(account.type)}
                                                            size={18}
                                                            color={isSelected ? colors.error : colors.primary}
                                                        />
                                                    </View>
                                                    <View style={{ flex: 1, marginRight: 8 }}>
                                                        <Text style={[styles.accountName, isSelected && { fontWeight: '700' }]} numberOfLines={1}>
                                                            {account.name}
                                                        </Text>
                                                        <Text style={styles.accountMeta}>
                                                            {account.type} • {formatAmount(account.balance, { forcedDecimals: 2 })}
                                                        </Text>
                                                    </View>
                                                </TouchableOpacity>
                                                {index !== allAccounts.length - 1 && <Divider style={{ backgroundColor: colors.divider }} />}
                                            </View>
                                        );
                                    })}
                                </View>

                                {/* Summary Box */}
                                {isLoadingSummary ? (
                                    <View style={{ paddingVertical: 14, alignItems: 'center' }}>
                                        <ActivityIndicator size="small" color={colors.warning} />
                                        <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 4 }}>{t('manageAccounts.calculatingRecords')}</Text>
                                    </View>
                                ) : selectedIds.size === 0 ? (
                                    <View style={styles.noSelectionBox}>
                                        <MaterialCommunityIcons name="gesture-tap" size={18} color={colors.textSecondary} style={{ marginRight: 6 }} />
                                        <Text style={styles.noSelectionText}>{t('manageAccounts.selectAtLeastOne')}</Text>
                                    </View>
                                ) : summary && (
                                    <View style={styles.summaryCard}>
                                        <View style={styles.summaryRow}>
                                            <View style={styles.summaryIconBadge}>
                                                <MaterialCommunityIcons name="receipt-text-outline" size={16} color={colors.primary} />
                                            </View>
                                            <Text style={styles.summaryRowText}>
                                                <Text style={{ fontWeight: '700', color: colors.text }}>{summary.totalTransactions}</Text>  {t('manageAccounts.willBePermanentlyDeleted')}
                                            </Text>
                                        </View>
                                        {summary.externalTransferCount > 0 && (
                                            <View style={[styles.summaryRow, { marginTop: 8 }]}>
                                                <View style={[styles.summaryIconBadge, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#e0e7ff' }]}>
                                                    <MaterialCommunityIcons name="swap-horizontal" size={16} color="#6366f1" />
                                                </View>
                                                <Text style={styles.summaryRowText}>
                                                    <Text style={{ fontWeight: '700', color: colors.text }}>{summary.externalTransferCount}</Text>  {t('manageAccounts.connectedTransfers')}  {summary.externalAccountNames.join(', ')}
                                                </Text>
                                            </View>
                                        )}
                                    </View>
                                )}

                                {/* Rollback Switch */}
                                {selectedIds.size > 0 && summary && summary.externalTransferCount > 0 && (
                                    <View style={styles.optionBox}>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <View style={{ flex: 1, paddingRight: 8 }}>
                                                <Text style={styles.optionTitle}>{t('manageAccounts.rollbackTitle')}</Text>
                                                <Text style={styles.optionSubtitle}>
                                                    {rollbackOtherAccounts 
                                                        ? t('manageAccounts.rollbackDescOn') 
                                                        : t('manageAccounts.rollbackDescOff')}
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

                                {/* Delete Accounts Switch */}
                                {selectedIds.size > 0 && (
                                    <View style={[styles.optionBox, { marginTop: 8 }]}>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <View style={{ flex: 1, paddingRight: 8 }}>
                                                <Text style={styles.optionTitle}>{t('manageAccounts.deleteAccountsTitle')}</Text>
                                                <Text style={styles.optionSubtitle}>
                                                    {deleteAccounts 
                                                        ? t('manageAccounts.deleteAccountsDescOn') 
                                                        : t('manageAccounts.deleteAccountsDescOff')}
                                                </Text>
                                            </View>
                                            <NativeSwitch 
                                                value={deleteAccounts} 
                                                onValueChange={setDeleteAccounts} 
                                                color={colors.error} 
                                                disabled={isExecuting}
                                            />
                                        </View>
                                    </View>
                                )}

                                {/* Confirm Input Step */}
                                {selectedIds.size > 0 && (
                                    <View style={styles.confirmBox}>
                                        <Text style={styles.confirmInstructionText}>
                                            To permanently delete this data, please type <Text style={{ fontWeight: '700', color: colors.error }}>confirm</Text> below:
                                        </Text>
                                        <PaperInput
                                            defaultValue=""
                                            onChangeText={setConfirmText}
                                            placeholder={t('manageAccounts.typeConfirmPlaceholder')}
                                            placeholderTextColor={colors.textMuted}
                                            mode="outlined"
                                            dense
                                            autoCapitalize="none"
                                            autoCorrect={false}
                                            spellCheck={false}
                                            disabled={isExecuting}
                                            style={styles.confirmInput}
                                            outlineColor={isConfirmed ? colors.error : colors.border}
                                            activeOutlineColor={colors.error}
                                            textColor={colors.text}
                                        />
                                    </View>
                                )}
                            </View>
                        )}
                    </KeyboardAwareScrollView>
                </Dialog.ScrollArea>

                <Dialog.Actions style={{ paddingHorizontal: 16, paddingBottom: 16 }}>
                    <Button 
                        icon="close"
                        onPress={onDismiss} 
                        disabled={isExecuting} 
                        textColor={colors.textSecondary}
                    >
                        {t('common.cancel')}
                    </Button>
                    <Button 
                        mode="contained" 
                        icon="trash-can-outline"
                        buttonColor={colors.error} 
                        textColor="#fff"
                        onPress={handleExecute} 
                        loading={isExecuting} 
                        disabled={!canDelete}
                        style={{ borderRadius: 8, opacity: canDelete ? 1 : 0.5 }}
                    >
                        {t('manageAccounts.deleteDataButton')}
                    </Button>
                </Dialog.Actions>
            </Dialog>
        </Portal>
    );
});

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    dialogCard: {
        backgroundColor: colors.surface,
        borderRadius: 16,
        marginHorizontal: 14,
        overflow: 'hidden',
    },
    dialogTitle: {
        fontSize: 18,
        fontWeight: '700',
        color: colors.error,
        paddingBottom: 4,
    },
    scrollArea: {
        paddingHorizontal: 16,
        flexShrink: 1,
    },
    selectionHeaderRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
    },
    sectionLabel: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.textSecondary,
        textTransform: 'uppercase',
    },
    selectAllBtnText: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.primary,
    },
    accountsListBox: {
        backgroundColor: colors.surfaceVariant,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        overflow: 'hidden',
        marginBottom: 10,
    },
    accountRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    accountRowSelected: {
        backgroundColor: isDark ? 'rgba(239, 68, 68, 0.1)' : '#fee2e2',
    },
    accountIconBox: {
        width: 32,
        height: 32,
        borderRadius: 8,
        backgroundColor: isDark ? colors.surfaceElevated : '#f0f2f5',
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 10,
    },
    accountIconBoxSelected: {
        backgroundColor: isDark ? 'rgba(239, 68, 68, 0.2)' : '#fecaca',
    },
    accountName: {
        fontSize: 13,
        fontWeight: '600',
        color: colors.text,
    },
    accountMeta: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 1,
    },
    noSelectionBox: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        backgroundColor: isDark ? colors.surfaceElevated : '#f8f9fa',
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: 10,
    },
    noSelectionText: {
        fontSize: 12,
        color: colors.textSecondary,
    },
    summaryCard: {
        backgroundColor: colors.surfaceVariant,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: 10,
    },
    summaryRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    summaryIconBadge: {
        width: 26,
        height: 26,
        borderRadius: 8,
        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.16)' : '#eef2ff',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 10,
        flexShrink: 0,
    },
    summaryRowText: {
        fontSize: 12,
        color: colors.textSecondary,
        flex: 1,
    },
    optionBox: {
        backgroundColor: isDark ? colors.surfaceElevated : '#f9fafb',
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
    },
    optionTitle: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.text,
        marginBottom: 2,
    },
    optionSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
        lineHeight: 15,
    },
    confirmBox: {
        marginTop: 12,
        paddingTop: 10,
        borderTopWidth: 1,
        borderTopColor: colors.divider,
    },
    confirmInstructionText: {
        fontSize: 12,
        color: colors.textSecondary,
        marginBottom: 8,
    },
    confirmInput: {
        backgroundColor: colors.surface,
        fontSize: 14,
    },
});

