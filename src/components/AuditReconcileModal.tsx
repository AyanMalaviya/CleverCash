// src/components/AuditReconcileModal.tsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Alert, Dimensions } from 'react-native';
import { Dialog, Portal, Text, Button, ActivityIndicator, TextInput as PaperInput } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { 
    auditAllAccounts, recalculateAndSetAccountBalance, AccountAuditSummary 
} from '../database/services';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { AppIcon3D } from './AppIcon3D';

export interface AuditReconcileModalProps {
    visible: boolean;
    onDismiss: () => void;
    onReconciled: () => Promise<void> | void;
}

export const AuditReconcileModal = React.memo(function AuditReconcileModal({
    visible,
    onDismiss,
    onReconciled,
}: AuditReconcileModalProps) {
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [summaries, setSummaries] = useState<AccountAuditSummary[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isReconciling, setIsReconciling] = useState(false);

    // Edit Opening Balance Modal
    const [editingInitialAcc, setEditingInitialAcc] = useState<AccountAuditSummary | null>(null);
    const [customInitialStr, setCustomInitialStr] = useState('');

    const runAudit = useCallback(async () => {
        setIsLoading(true);
        try {
            const results = await auditAllAccounts();
            setSummaries(results);
        } catch (e: any) {
            Alert.alert("Audit Error", e.message || "Could not complete balance audit.");
        } finally {
            setIsLoading(false);
        }
    }, []);

    useEffect(() => {
        if (visible) {
            runAudit();
        }
    }, [visible, runAudit]);

    const driftAccounts = useMemo(() => {
        return summaries.filter(s => s.hasDrift);
    }, [summaries]);

    const handleReconcileSingle = async (summary: AccountAuditSummary, customInit?: number) => {
        setIsReconciling(true);
        try {
            const res = await recalculateAndSetAccountBalance(summary.accountId, customInit);
            await runAudit();
            await onReconciled();
            Alert.alert(
                "Balance Reconciled ✅",
                `Updated "${summary.accountName}" balance from ${formatAmount(res.previousBalance)} to ${formatAmount(res.newBalance)} to match your transaction history.`
            );
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to reconcile balance.");
        } finally {
            setIsReconciling(false);
        }
    };

    const handleReconcileAll = async () => {
        if (driftAccounts.length === 0) return;
        setIsReconciling(true);
        try {
            for (const acc of driftAccounts) {
                await recalculateAndSetAccountBalance(acc.accountId);
            }
            await runAudit();
            await onReconciled();
            Alert.alert(
                "All Balances Reconciled! 🎉",
                `Fixed balances for ${driftAccounts.length} account(s) to match transaction history.`
            );
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to reconcile all accounts.");
        } finally {
            setIsReconciling(false);
        }
    };

    const handleSaveCustomInitial = async () => {
        if (!editingInitialAcc) return;
        const val = parseFloat(customInitialStr);
        if (isNaN(val)) {
            Alert.alert("Invalid Input", "Please enter a valid numeric opening balance.");
            return;
        }
        const acc = editingInitialAcc;
        setEditingInitialAcc(null);
        await handleReconcileSingle(acc, val);
    };

    return (
        <Portal>
            <Dialog visible={visible} onDismiss={onDismiss} style={styles.dialogCard}>
                <View style={styles.header}>
                    <View style={styles.headerTitleRow}>
                        <MaterialCommunityIcons name="scale-balance" size={24} color={colors.primary} />
                        <Text style={styles.title}>Balance Reconciliation</Text>
                    </View>
                    <Text style={styles.subtitle}>
                        Verify that current account balances mathematically match all recorded transactions.
                    </Text>
                </View>

                <Dialog.ScrollArea style={styles.scrollArea}>
                    {isLoading ? (
                        <View style={styles.centerContainer}>
                            <ActivityIndicator size="large" color={colors.primary} />
                            <Text style={styles.loadingText}>Auditing accounts & transaction records...</Text>
                        </View>
                    ) : (
                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 12 }}>
                            {/* Status Banner */}
                            {driftAccounts.length === 0 ? (
                                <View style={[styles.statusBanner, styles.bannerClean]}>
                                    <MaterialCommunityIcons name="check-circle" size={20} color={colors.success} />
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.bannerTitle, { color: colors.success }]}>
                                            All Balances Accurate
                                        </Text>
                                        <Text style={styles.bannerSubtitle}>
                                            Every account matches 100% of its recorded transactions.
                                        </Text>
                                    </View>
                                </View>
                            ) : (
                                <View style={[styles.statusBanner, styles.bannerDrift]}>
                                    <MaterialCommunityIcons name="alert-circle" size={20} color={colors.warning} />
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.bannerTitle, { color: isDark ? '#fbbf24' : '#b45309' }]}>
                                            Discrepancy Found in {driftAccounts.length} Account{driftAccounts.length > 1 ? 's' : ''}
                                        </Text>
                                        <Text style={styles.bannerSubtitle}>
                                            Stored balances differ from recorded transactions. Reconcile to fix.
                                        </Text>
                                    </View>
                                    <TouchableOpacity
                                        style={styles.reconcileAllBtn}
                                        onPress={handleReconcileAll}
                                        disabled={isReconciling}
                                    >
                                        <Text style={styles.reconcileAllText}>Fix All</Text>
                                    </TouchableOpacity>
                                </View>
                            )}

                            {/* Account Breakdown Cards */}
                            {summaries.map(s => {
                                const isDiscrepant = s.hasDrift;
                                return (
                                    <View 
                                        key={s.accountId} 
                                        style={[
                                            styles.accountCard, 
                                            isDiscrepant && styles.accountCardDrift
                                        ]}
                                    >
                                        {/* Header Row */}
                                        <View style={styles.accHeaderRow}>
                                            <View style={{ marginRight: 10 }}>
                                                <AppIcon3D
                                                    name={s.accountType === 'BANK' ? 'bank' : s.accountType === 'CREDIT' ? 'credit' : s.accountType === 'IOU' ? 'iou' : 'cash'}
                                                    size="small"
                                                />
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={styles.accName} numberOfLines={1}>{s.accountName}</Text>
                                                <Text style={styles.accType}>{s.accountType} • {s.transactionCount} transactions</Text>
                                            </View>

                                            {/* Status Badge */}
                                            <View style={[styles.badge, isDiscrepant ? styles.badgeDrift : styles.badgeClean]}>
                                                <Text style={[styles.badgeText, { color: isDiscrepant ? colors.error : colors.success }]}>
                                                    {isDiscrepant ? `Drift: ${s.drift > 0 ? '+' : ''}${formatAmount(s.drift)}` : 'In Sync ✅'}
                                                </Text>
                                            </View>
                                        </View>

                                        {/* Figures Grid */}
                                        <View style={styles.figuresGrid}>
                                            <View style={styles.figCol}>
                                                <Text style={styles.figLabel}>CURRENT STORED</Text>
                                                <Text style={[styles.figVal, { color: colors.text }]}>{formatAmount(s.storedBalance)}</Text>
                                            </View>
                                            <View style={styles.figCol}>
                                                <Text style={styles.figLabel}>TRANSACTION SUM</Text>
                                                <Text style={[styles.figVal, { color: s.netTransactionSum >= 0 ? colors.success : colors.error }]}>
                                                    {s.netTransactionSum > 0 ? '+' : ''}{formatAmount(s.netTransactionSum)}
                                                </Text>
                                            </View>
                                            <View style={styles.figCol}>
                                                <Text style={styles.figLabel}>EXPECTED BALANCE</Text>
                                                <Text style={[styles.figVal, { color: isDiscrepant ? colors.warning : colors.text, fontWeight: '800' }]}>
                                                    {formatAmount(s.expectedBalance)}
                                                </Text>
                                            </View>
                                        </View>

                                        {/* Detail & Action Row */}
                                        <View style={styles.accActionRow}>
                                            <TouchableOpacity 
                                                onPress={() => {
                                                    setEditingInitialAcc(s);
                                                    setCustomInitialStr(s.initialBalance.toString());
                                                }}
                                                style={styles.openBalBtn}
                                            >
                                                <MaterialCommunityIcons name="pencil-outline" size={13} color={colors.textSecondary} />
                                                <Text style={styles.openBalText}>
                                                    Opening Bal: {formatAmount(s.initialBalance)}
                                                </Text>
                                            </TouchableOpacity>

                                            {isDiscrepant && (
                                                <Button
                                                    mode="contained"
                                                    compact
                                                    buttonColor={colors.primary}
                                                    textColor="#fff"
                                                    onPress={() => handleReconcileSingle(s)}
                                                    loading={isReconciling}
                                                    disabled={isReconciling}
                                                    style={styles.singleReconcileBtn}
                                                    labelStyle={{ fontSize: 11, fontWeight: '700' }}
                                                >
                                                    Set to {formatAmount(s.expectedBalance)}
                                                </Button>
                                            )}
                                        </View>
                                    </View>
                                );
                            })}
                        </ScrollView>
                    )}
                </Dialog.ScrollArea>

                <Dialog.Actions style={styles.actions}>
                    <Button 
                        mode="text" 
                        onPress={runAudit} 
                        disabled={isLoading || isReconciling}
                        icon="refresh"
                    >
                        Re-scan
                    </Button>
                    <Button 
                        mode="contained" 
                        buttonColor={colors.primary}
                        textColor="#fff"
                        onPress={onDismiss}
                    >
                        Done
                    </Button>
                </Dialog.Actions>
            </Dialog>

            {/* Custom Opening Balance Modal */}
            {editingInitialAcc && (
                <Dialog visible={!!editingInitialAcc} onDismiss={() => setEditingInitialAcc(null)} style={styles.dialogCard}>
                    <Dialog.Title style={styles.title}>Opening Balance</Dialog.Title>
                    <Dialog.Content>
                        <Text style={{ fontSize: 13, color: colors.textSecondary, marginBottom: 12 }}>
                            {`Enter the starting balance for "${editingInitialAcc.accountName}" before any recorded transactions.`}
                        </Text>
                        <PaperInput
                            label="Opening Balance"
                            value={customInitialStr}
                            onChangeText={setCustomInitialStr}
                            keyboardType="numeric"
                            mode="outlined"
                            style={{ backgroundColor: colors.surfaceVariant }}
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setEditingInitialAcc(null)}>Cancel</Button>
                        <Button mode="contained" onPress={handleSaveCustomInitial}>Save & Reconcile</Button>
                    </Dialog.Actions>
                </Dialog>
            )}
        </Portal>
    );
});

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    dialogCard: {
        backgroundColor: colors.card,
        borderRadius: 24,
        maxHeight: '90%',
        marginHorizontal: 16,
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
    },
    header: {
        paddingHorizontal: 20,
        paddingTop: 18,
        paddingBottom: 8,
    },
    headerTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 4,
    },
    title: {
        fontSize: 18,
        fontWeight: 'bold',
        color: colors.text,
    },
    subtitle: {
        fontSize: 12,
        color: colors.textSecondary,
        lineHeight: 16,
    },
    scrollArea: {
        paddingHorizontal: 16,
        maxHeight: Dimensions.get('window').height * 0.65,
    },
    centerContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 36,
        gap: 12,
    },
    loadingText: {
        fontSize: 13,
        color: colors.textSecondary,
    },
    statusBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 14,
        gap: 10,
        marginBottom: 12,
    },
    bannerClean: {
        backgroundColor: isDark ? 'rgba(34, 197, 94, 0.15)' : '#ecfdf5',
        borderWidth: 1,
        borderColor: isDark ? 'rgba(34, 197, 94, 0.3)' : '#a7f3d0',
    },
    bannerDrift: {
        backgroundColor: isDark ? 'rgba(245, 158, 11, 0.15)' : '#fffbeb',
        borderWidth: 1,
        borderColor: isDark ? 'rgba(245, 158, 11, 0.3)' : '#fde68a',
    },
    bannerTitle: {
        fontSize: 13,
        fontWeight: 'bold',
    },
    bannerSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 1,
    },
    reconcileAllBtn: {
        backgroundColor: colors.primary,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    reconcileAllText: {
        color: '#fff',
        fontSize: 11,
        fontWeight: 'bold',
    },
    accountCard: {
        backgroundColor: colors.surfaceVariant,
        borderRadius: 16,
        padding: 12,
        marginBottom: 10,
        borderWidth: 1,
        borderColor: colors.border,
    },
    accountCardDrift: {
        borderColor: isDark ? 'rgba(239, 68, 68, 0.4)' : '#fca5a5',
        backgroundColor: isDark ? 'rgba(239, 68, 68, 0.06)' : '#fff5f5',
    },
    accHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 10,
    },
    accName: {
        fontSize: 14,
        fontWeight: 'bold',
        color: colors.text,
    },
    accType: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 1,
    },
    badge: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    badgeClean: {
        backgroundColor: isDark ? 'rgba(34, 197, 94, 0.2)' : '#dcfce7',
    },
    badgeDrift: {
        backgroundColor: isDark ? 'rgba(239, 68, 68, 0.2)' : '#fee2e2',
    },
    badgeText: {
        fontSize: 11,
        fontWeight: '800',
    },
    figuresGrid: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        backgroundColor: colors.card,
        padding: 8,
        borderRadius: 10,
        marginBottom: 8,
    },
    figCol: {
        flex: 1,
        alignItems: 'center',
    },
    figLabel: {
        fontSize: 9,
        fontWeight: '700',
        color: colors.textMuted,
        letterSpacing: 0.5,
        marginBottom: 2,
    },
    figVal: {
        fontSize: 12,
        fontWeight: '600',
    },
    accActionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 4,
    },
    openBalBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingVertical: 2,
    },
    openBalText: {
        fontSize: 11,
        color: colors.textSecondary,
        textDecorationLine: 'underline',
    },
    singleReconcileBtn: {
        borderRadius: 8,
    },
    actions: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        justifyContent: 'space-between',
    },
});
