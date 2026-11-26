// src/components/AuditReconcileModal.tsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Alert, Platform, useWindowDimensions } from 'react-native';
import { Dialog, Portal, Text, Button, ActivityIndicator, TextInput as PaperInput } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DateTimePicker from '@react-native-community/datetimepicker';
import {
    auditAllAccounts,
    recalculateAndSetAccountBalance,
    syncAccountOpeningFromCurrentBalance,
    AccountAuditSummary,
    AccountAuditFilterOptions,
} from '../database/services';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { AppIcon3D } from './AppIcon3D';

export interface AuditReconcileModalProps {
    visible: boolean;
    onDismiss: () => void;
    onReconciled?: () => void;
}

type AuditPeriodPreset = 'ALL' | '7D' | '30D' | '3M' | '6M' | 'CUSTOM';
type AuditStatusFilter = 'ALL' | 'MISMATCH' | 'IGNORED';

interface IgnoredAuditEntry {
    accountId: number;
    ignoredDrift: number;
    ignoredAt: string;
}

const AUDIT_IGNORED_STORAGE_KEY = '@balance_audit_ignored_accounts';

const PERIOD_OPTIONS: { id: AuditPeriodPreset; label: string }[] = [
    { id: 'ALL', label: 'All Time' },
    { id: '7D', label: 'Last 7 Days' },
    { id: '30D', label: 'Last 30 Days' },
    { id: '3M', label: '3 Months' },
    { id: '6M', label: '6 Months' },
    { id: 'CUSTOM', label: 'Custom' },
];

const startOfDay = (d: Date): Date => {
    const copy = new Date(d);
    copy.setHours(0, 0, 0, 0);
    return copy;
};

const endOfDay = (d: Date): Date => {
    const copy = new Date(d);
    copy.setHours(23, 59, 59, 999);
    return copy;
};

const formatShortDate = (d: Date): string =>
    d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

const buildFilterDates = (
    preset: AuditPeriodPreset,
    customStart: Date,
    customEnd: Date
): AccountAuditFilterOptions | undefined => {
    if (preset === 'ALL') return undefined;

    const now = new Date();
    const end = endOfDay(now);

    if (preset === '7D') {
        const start = startOfDay(now);
        start.setDate(start.getDate() - 6);
        return { startDate: start, endDate: end };
    }
    if (preset === '30D') {
        const start = startOfDay(now);
        start.setDate(start.getDate() - 29);
        return { startDate: start, endDate: end };
    }
    if (preset === '3M') {
        const start = startOfDay(now);
        start.setMonth(start.getMonth() - 3);
        return { startDate: start, endDate: end };
    }
    if (preset === '6M') {
        const start = startOfDay(now);
        start.setMonth(start.getMonth() - 6);
        return { startDate: start, endDate: end };
    }

    const s = startOfDay(customStart);
    const e = endOfDay(customEnd);
    return s.getTime() <= e.getTime() ? { startDate: s, endDate: e } : { startDate: startOfDay(customEnd), endDate: endOfDay(customStart) };
};

export const AuditReconcileModal = React.memo(function AuditReconcileModal({
    visible,
    onDismiss,
    onReconciled,
}: AuditReconcileModalProps) {
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();

    const styles = useMemo(
        () => createStyles(colors, isDark, windowWidth, windowHeight),
        [colors, isDark, windowWidth, windowHeight]
    );

    const [summaries, setSummaries] = useState<AccountAuditSummary[]>([]);
    const [loading, setLoading] = useState(true);
    const [reconcilingId, setReconcilingId] = useState<number | null>(null);
    const [isReconcilingAll, setIsReconcilingAll] = useState(false);

    // Date & Status filters
    const [periodPreset, setPeriodPreset] = useState<AuditPeriodPreset>('ALL');
    const [statusFilter, setStatusFilter] = useState<AuditStatusFilter>('ALL');
    const [ignoredMap, setIgnoredMap] = useState<Record<string, IgnoredAuditEntry>>({});
    const [customStart, setCustomStart] = useState<Date>(() => {
        const d = new Date();
        d.setDate(d.getDate() - 30);
        return startOfDay(d);
    });
    const [customEnd, setCustomEnd] = useState<Date>(() => endOfDay(new Date()));
    const [showStartPicker, setShowStartPicker] = useState(false);
    const [showEndPicker, setShowEndPicker] = useState(false);

    // Edit Opening Balance Modal & Bulk Fix Choice Modal
    const [editingInitialAcc, setEditingInitialAcc] = useState<AccountAuditSummary | null>(null);
    const [customInitialStr, setCustomInitialStr] = useState('');
    const [showBulkFixDialog, setShowBulkFixDialog] = useState(false);

    const activeFilter = useMemo(
        () => buildFilterDates(periodPreset, customStart, customEnd),
        [periodPreset, customStart, customEnd]
    );

    const saveIgnoredMap = useCallback(async (nextMap: Record<string, IgnoredAuditEntry>) => {
        setIgnoredMap(nextMap);
        try {
            await AsyncStorage.setItem(AUDIT_IGNORED_STORAGE_KEY, JSON.stringify(nextMap));
        } catch (err) {
            console.warn('Failed to persist ignored balance checks:', err);
        }
    }, []);

    const runAudit = useCallback(async () => {
        setLoading(true);
        try {
            const [results, rawIgnored] = await Promise.all([
                auditAllAccounts(activeFilter),
                AsyncStorage.getItem(AUDIT_IGNORED_STORAGE_KEY).catch(() => null),
            ]);
            setSummaries(results);
            if (rawIgnored) {
                try {
                    const parsed = JSON.parse(rawIgnored);
                    if (parsed && typeof parsed === 'object') {
                        setIgnoredMap(parsed);
                    }
                } catch {
                    // Ignore malformed storage entry
                }
            }
        } catch (err) {
            console.error('Balance audit failed:', err);
        } finally {
            setLoading(false);
        }
    }, [activeFilter]);

    useEffect(() => {
        if (visible) {
            runAudit();
        }
    }, [visible, runAudit]);

    const handleUseTransactionTotal = async (summary: AccountAuditSummary) => {
        Alert.alert(
            'Recalculate Stored Balance?',
            `Set "${summary.accountName}" balance to ${formatAmount(summary.expectedBalance)} based on opening balance (${formatAmount(summary.initialBalance)}) + all transactions?\n\nPrevious balance: ${formatAmount(summary.storedBalance)}`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Update Balance',
                    onPress: async () => {
                        setReconcilingId(summary.accountId);
                        try {
                            await recalculateAndSetAccountBalance(summary.accountId);
                            await runAudit();
                            onReconciled?.();
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Could not update account balance.');
                        } finally {
                            setReconcilingId(null);
                        }
                    },
                },
            ]
        );
    };

    const handleSyncOpeningToCurrent = async (summary: AccountAuditSummary) => {
        const impliedOpening = Math.round((summary.storedBalance - summary.allTimeNet - summary.totalAdjustments) * 100) / 100;
        Alert.alert(
            'Trust Current Balance?',
            `Keep "${summary.accountName}" at its current balance of ${formatAmount(summary.storedBalance)} and adjust its starting/opening balance (before transactions) from ${formatAmount(summary.initialBalance)} to ${formatAmount(impliedOpening)}?\n\nChoose this if the account already had money when you started or if you directly edited its balance.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Trust Current Balance',
                    onPress: async () => {
                        setReconcilingId(summary.accountId);
                        try {
                            await syncAccountOpeningFromCurrentBalance(summary.accountId);
                            await runAudit();
                            onReconciled?.();
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Could not sync opening balance.');
                        } finally {
                            setReconcilingId(null);
                        }
                    },
                },
            ]
        );
    };

    const handleIgnoreSingle = async (summary: AccountAuditSummary) => {
        const nextMap: Record<string, IgnoredAuditEntry> = {
            ...ignoredMap,
            [String(summary.accountId)]: {
                accountId: summary.accountId,
                ignoredDrift: summary.drift,
                ignoredAt: new Date().toISOString(),
            },
        };
        await saveIgnoredMap(nextMap);
    };

    const handleUnignoreSingle = async (accountId: number) => {
        const nextMap = { ...ignoredMap };
        delete nextMap[String(accountId)];
        await saveIgnoredMap(nextMap);
    };

    const handleIgnoreAll = async () => {
        const activeDrifted = summaries.filter((s) => s.hasDrift && !ignoredMap[String(s.accountId)]);
        if (activeDrifted.length === 0) return;

        Alert.alert(
            'Ignore All Balance Differences?',
            `Keep all ${activeDrifted.length} account balance(s) exactly as they are and ignore these differences for now?\n\nNo balances will be modified. You can review or restore checks anytime from the "Ignored" filter.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Ignore All',
                    onPress: async () => {
                        const nowIso = new Date().toISOString();
                        const nextMap = { ...ignoredMap };
                        for (const acc of activeDrifted) {
                            nextMap[String(acc.accountId)] = {
                                accountId: acc.accountId,
                                ignoredDrift: acc.drift,
                                ignoredAt: nowIso,
                            };
                        }
                        await saveIgnoredMap(nextMap);
                        if (statusFilter === 'MISMATCH') {
                            setStatusFilter('ALL');
                        }
                    },
                },
            ]
        );
    };

    const handleUnignoreAll = async () => {
        await saveIgnoredMap({});
        if (statusFilter === 'IGNORED') {
            setStatusFilter('ALL');
        }
    };

    const executeBulkRecalculateStored = async () => {
        const drifted = summaries.filter((s) => s.hasDrift && !ignoredMap[String(s.accountId)]);
        if (drifted.length === 0) return;

        setIsReconcilingAll(true);
        try {
            for (const acc of drifted) {
                await recalculateAndSetAccountBalance(acc.accountId);
            }
            setShowBulkFixDialog(false);
            await runAudit();
            onReconciled?.();
            Alert.alert('Stored Balances Updated ✅', `Updated stored balances for ${drifted.length} account(s) to match recorded transactions.`);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to update stored balances.');
        } finally {
            setIsReconcilingAll(false);
        }
    };

    const executeBulkSyncOpening = async () => {
        const drifted = summaries.filter((s) => s.hasDrift && !ignoredMap[String(s.accountId)]);
        if (drifted.length === 0) return;

        setIsReconcilingAll(true);
        try {
            for (const acc of drifted) {
                await syncAccountOpeningFromCurrentBalance(acc.accountId);
            }
            setShowBulkFixDialog(false);
            await runAudit();
            onReconciled?.();
            Alert.alert('Starting Balances Synced ✅', `Kept all ${drifted.length} current stored balance(s) unchanged and updated their opening balances.`);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to sync starting balances.');
        } finally {
            setIsReconcilingAll(false);
        }
    };

    const handleReconcileAll = () => {
        const drifted = summaries.filter((s) => s.hasDrift && !ignoredMap[String(s.accountId)]);
        if (drifted.length === 0) return;
        setShowBulkFixDialog(true);
    };

    const handleSaveCustomInitial = async () => {
        if (!editingInitialAcc) return;
        const parsed = parseFloat(customInitialStr);
        if (isNaN(parsed)) {
            Alert.alert('Invalid Amount', 'Please enter a valid number for the starting balance.');
            return;
        }
        setReconcilingId(editingInitialAcc.accountId);
        try {
            await recalculateAndSetAccountBalance(editingInitialAcc.accountId, parsed);
            setEditingInitialAcc(null);
            await runAudit();
            onReconciled?.();
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to update starting balance.');
        } finally {
            setReconcilingId(null);
        }
    };

    const activeMismatches = useMemo(
        () => summaries.filter((s) => s.hasDrift && !ignoredMap[String(s.accountId)]),
        [summaries, ignoredMap]
    );
    const ignoredMismatches = useMemo(
        () => summaries.filter((s) => s.hasDrift && !!ignoredMap[String(s.accountId)]),
        [summaries, ignoredMap]
    );
    const mismatchCount = activeMismatches.length;
    const ignoredCount = ignoredMismatches.length;

    const displayedSummaries = useMemo(() => {
        if (statusFilter === 'MISMATCH') {
            return activeMismatches;
        }
        if (statusFilter === 'IGNORED') {
            return ignoredMismatches;
        }
        return summaries;
    }, [summaries, activeMismatches, ignoredMismatches, statusFilter]);

    const rangeLabelText = useMemo(() => {
        if (!activeFilter?.startDate || !activeFilter?.endDate) {
            return 'All time ledger history';
        }
        return `${formatShortDate(activeFilter.startDate)} – ${formatShortDate(activeFilter.endDate)}`;
    }, [activeFilter]);

    const signedAmount = (val: number) => `${val > 0 ? '+' : val < 0 ? '-' : ''}${formatAmount(Math.abs(val))}`;

    return (
        <Portal>
            <Dialog visible={visible} onDismiss={onDismiss} style={styles.dialogCard}>
                <View style={styles.headerContainer}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <AppIcon3D name="analytics" size="small" />
                        <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.title}>Balance Verification</Text>
                            <Text style={styles.subtitle}>
                                {loading
                                    ? 'Auditing all accounts...'
                                    : mismatchCount === 0 && ignoredCount === 0
                                        ? 'All accounts are 100% balanced'
                                        : mismatchCount === 0
                                            ? `All active accounts verified • ${ignoredCount} ignored`
                                            : `${mismatchCount} ${mismatchCount === 1 ? 'account has' : 'accounts have'} a difference${ignoredCount > 0 ? ` • ${ignoredCount} ignored` : ''}`}
                            </Text>
                        </View>
                    </View>

                    {/* Period Filter Pills */}
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.filterPillsRow}
                    >
                        {PERIOD_OPTIONS.map((opt) => {
                            const active = periodPreset === opt.id;
                            return (
                                <TouchableOpacity
                                    key={opt.id}
                                    onPress={() => setPeriodPreset(opt.id)}
                                    style={[styles.filterPill, active && styles.filterPillActive]}
                                    activeOpacity={0.75}
                                >
                                    <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                                        {opt.label}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>

                    {/* Custom Date Range Pickers */}
                    {periodPreset === 'CUSTOM' && (
                        <View style={styles.customRangeRow}>
                            <TouchableOpacity
                                style={styles.customDateBtn}
                                onPress={() => setShowStartPicker(true)}
                                activeOpacity={0.75}
                            >
                                <MaterialCommunityIcons name="calendar-start" size={14} color={colors.primary} />
                                <Text style={styles.customDateBtnText} numberOfLines={1}>
                                    From: {formatShortDate(customStart)}
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.customDateBtn}
                                onPress={() => setShowEndPicker(true)}
                                activeOpacity={0.75}
                            >
                                <MaterialCommunityIcons name="calendar-end" size={14} color={colors.primary} />
                                <Text style={styles.customDateBtnText} numberOfLines={1}>
                                    To: {formatShortDate(customEnd)}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    )}

                    {/* Date Range + Mismatch / Ignored Filter Summary Bar */}
                    <View style={styles.rangeMetaRow}>
                        <Text style={styles.rangeLabel} numberOfLines={1}>
                            {rangeLabelText}
                        </Text>
                        {!loading && (mismatchCount > 0 || ignoredCount > 0) && (
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                                {mismatchCount > 0 && (
                                    <TouchableOpacity
                                        onPress={() => setStatusFilter((prev) => (prev === 'MISMATCH' ? 'ALL' : 'MISMATCH'))}
                                        style={[
                                            styles.mismatchFilterChip,
                                            statusFilter === 'MISMATCH' && styles.mismatchFilterChipActive,
                                        ]}
                                    >
                                        <Text
                                            style={[
                                                styles.mismatchFilterText,
                                                statusFilter === 'MISMATCH' && styles.mismatchFilterTextActive,
                                            ]}
                                        >
                                            {statusFilter === 'MISMATCH' ? 'Show All' : `Only Diffs (${mismatchCount})`}
                                        </Text>
                                    </TouchableOpacity>
                                )}
                                {ignoredCount > 0 && (
                                    <TouchableOpacity
                                        onPress={() => setStatusFilter((prev) => (prev === 'IGNORED' ? 'ALL' : 'IGNORED'))}
                                        style={[
                                            styles.ignoredFilterChip,
                                            statusFilter === 'IGNORED' && styles.ignoredFilterChipActive,
                                        ]}
                                    >
                                        <Text
                                            style={[
                                                styles.ignoredFilterText,
                                                statusFilter === 'IGNORED' && styles.ignoredFilterTextActive,
                                            ]}
                                        >
                                            {statusFilter === 'IGNORED' ? 'Show All' : `Ignored (${ignoredCount})`}
                                        </Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        )}
                    </View>
                </View>

                <Dialog.ScrollArea style={styles.scrollArea}>
                    {loading ? (
                        <View style={styles.loadingBox}>
                            <ActivityIndicator size="large" color={colors.primary} />
                            <Text style={{ marginTop: 12, color: colors.textSecondary, fontSize: 13 }}>
                                Checking balances & ledger math...
                            </Text>
                        </View>
                    ) : displayedSummaries.length === 0 ? (
                        <View style={styles.emptyBox}>
                            <MaterialCommunityIcons name="check-decagram" size={40} color={colors.success} />
                            <Text style={{ marginTop: 8, color: colors.textSecondary, textAlign: 'center', fontSize: 13 }}>
                                {summaries.length === 0
                                    ? 'No accounts found.'
                                    : 'No mismatched accounts in this view.'}
                            </Text>
                        </View>
                    ) : (
                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingVertical: 8 }}>
                            {mismatchCount > 0 && statusFilter !== 'IGNORED' && (
                                <View style={styles.legendBanner}>
                                    <MaterialCommunityIcons name="information-outline" size={14} color={colors.primary} style={{ marginTop: 1 }} />
                                    <Text style={styles.legendBannerText}>
                                        <Text style={{ fontWeight: '700', color: colors.text }}>Fix All</Text> lets you either{' '}
                                        <Text style={{ fontWeight: '700', color: colors.error }}>change stored balances</Text> to match transactions or{' '}
                                        <Text style={{ fontWeight: '700', color: colors.primary }}>keep current balances</Text> &amp; sync starting balances. Or tap <Text style={{ fontWeight: '700', color: colors.text }}>Ignore</Text>.
                                    </Text>
                                </View>
                            )}
                            {displayedSummaries.map((item) => {
                                const isBusy = reconcilingId === item.accountId;
                                const isFiltered = item.isFiltered;
                                const isIgnored = item.hasDrift && !!ignoredMap[String(item.accountId)];
                                const isActiveDrift = item.hasDrift && !isIgnored;
                                return (
                                    <View
                                        key={item.accountId}
                                        style={[
                                            styles.accCard,
                                            isActiveDrift && {
                                                borderColor: colors.error,
                                                backgroundColor: isDark ? 'rgba(239, 68, 68, 0.08)' : '#fff5f5',
                                            },
                                            isIgnored && {
                                                borderColor: colors.border,
                                                borderStyle: 'dashed',
                                                opacity: 0.9,
                                            },
                                        ]}
                                    >
                                        <View style={styles.accHeader}>
                                            <View style={styles.accTitleRow}>
                                                <AppIcon3D
                                                    name={
                                                        item.accountType === 'BANK'
                                                            ? 'bank'
                                                            : item.accountType === 'CASH'
                                                                ? 'cash'
                                                                : item.accountType === 'CREDIT'
                                                                    ? 'credit'
                                                                    : 'person'
                                                    }
                                                    size="xsmall"
                                                />
                                                <View style={{ flex: 1, minWidth: 0 }}>
                                                    <Text style={styles.accName} numberOfLines={1}>
                                                        {item.accountName}
                                                    </Text>
                                                    <Text style={styles.accType}>
                                                        {item.accountType} • {item.transactionCount} tx
                                                        {isFiltered ? ` (of ${item.allTimeTransactionCount} total)` : ''}
                                                    </Text>
                                                </View>
                                            </View>

                                            {isActiveDrift ? (
                                                <View style={styles.driftBadge}>
                                                    <MaterialCommunityIcons name="alert-circle" size={12} color={colors.error} />
                                                    <Text style={styles.driftBadgeText}>
                                                        Diff: {item.drift > 0 ? '+' : ''}
                                                        {formatAmount(item.drift)}
                                                    </Text>
                                                </View>
                                            ) : isIgnored ? (
                                                <View style={styles.ignoredBadge}>
                                                    <MaterialCommunityIcons name="eye-off-outline" size={12} color={colors.textSecondary} />
                                                    <Text style={styles.ignoredBadgeText}>
                                                        Ignored ({item.drift > 0 ? '+' : ''}{formatAmount(item.drift)})
                                                    </Text>
                                                </View>
                                            ) : (
                                                <View style={styles.okBadge}>
                                                    <MaterialCommunityIcons name="check-circle" size={12} color={colors.success} />
                                                    <Text style={styles.okBadgeText}>Verified</Text>
                                                </View>
                                            )}
                                        </View>

                                        {item.inferredInitialBalance && !isFiltered && (
                                            <View style={styles.infoBannerRow}>
                                                <MaterialCommunityIcons name="information-outline" size={13} color={colors.primary} />
                                                <Text style={styles.infoBannerText}>
                                                    Starting/direct balance matched with {item.allTimeTransactionCount === 0 ? 'no transactions' : 'account baseline'}.
                                                </Text>
                                            </View>
                                        )}

                                        <View style={styles.breakdownBox}>
                                            {/* Opening / Start Balance Row */}
                                            <View style={styles.rowItem}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1, minWidth: 0 }}>
                                                    <Text style={styles.rowLabel} numberOfLines={1}>
                                                        {isFiltered ? 'Balance at Period Start' : 'Starting Balance'}
                                                    </Text>
                                                    {!isFiltered && (
                                                        <TouchableOpacity
                                                            onPress={() => {
                                                                setEditingInitialAcc(item);
                                                                setCustomInitialStr(String(item.initialBalance));
                                                            }}
                                                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                                        >
                                                            <MaterialCommunityIcons name="pencil" size={13} color={colors.primary} />
                                                        </TouchableOpacity>
                                                    )}
                                                </View>
                                                <Text style={styles.rowVal}>{formatAmount(isFiltered ? item.periodOpeningBalance : item.initialBalance)}</Text>
                                            </View>

                                            {/* Period Inflows */}
                                            <View style={styles.rowItem}>
                                                <Text style={styles.rowLabel}>
                                                    {item.accountType === 'IOU'
                                                        ? (isFiltered ? 'Lent / Synced In Range (+)' : 'Lent / Added (+)')
                                                        : (isFiltered ? 'Income & Transfers In (+)' : 'Income & Transfers In (+)')}
                                                </Text>
                                                <Text style={[styles.rowVal, { color: colors.success }]}>
                                                    +{formatAmount(item.totalIncome + item.totalTransferIn)}
                                                </Text>
                                            </View>

                                            {/* Period Outflows */}
                                            <View style={styles.rowItem}>
                                                <Text style={styles.rowLabel}>
                                                    {item.accountType === 'IOU'
                                                        ? (isFiltered ? 'Settled / Borrowed In Range (-)' : 'Settled / Borrowed (-)')
                                                        : 'Expenses & Transfers Out (-)'}
                                                </Text>
                                                <Text style={[styles.rowVal, { color: colors.error }]}>
                                                    -{formatAmount(item.totalExpense + item.totalTransferOut)}
                                                </Text>
                                            </View>

                                            {/* Period Net */}
                                            <View style={styles.rowItem}>
                                                <Text style={styles.rowLabel}>
                                                    {isFiltered ? 'Net Change In Period' : 'All-Time Ledger Net'}
                                                </Text>
                                                <Text style={[styles.rowVal, { fontWeight: '700' }]}>
                                                    {signedAmount(item.netTransactionSum)}
                                                </Text>
                                            </View>

                                            {Math.abs(isFiltered ? item.periodAdjustments : item.totalAdjustments) > 0.009 && (
                                                <View style={styles.rowItem}>
                                                    <Text style={styles.rowLabel}>
                                                        {isFiltered ? 'Manual Adjustments In Period' : 'Manual Balance Adjustments'}
                                                    </Text>
                                                    <Text style={[styles.rowVal, { fontWeight: '600', color: colors.primary }]}>
                                                        {signedAmount(isFiltered ? item.periodAdjustments : item.totalAdjustments)}
                                                    </Text>
                                                </View>
                                            )}

                                            {isFiltered && (
                                                <View style={styles.rowItem}>
                                                    <Text style={styles.rowLabel}>Expected at Period End</Text>
                                                    <Text style={[styles.rowVal, { fontWeight: '800', color: colors.primary }]}>
                                                        {formatAmount(item.periodClosingBalance)}
                                                    </Text>
                                                </View>
                                            )}

                                            {isFiltered && item.afterTransactionCount > 0 && (
                                                <View style={styles.rowItem}>
                                                    <Text style={styles.rowLabel}>
                                                        After Period ({item.afterTransactionCount} tx)
                                                    </Text>
                                                    <Text style={styles.rowVal}>
                                                        {signedAmount(item.afterPeriodNet)}
                                                    </Text>
                                                </View>
                                            )}

                                            <View style={styles.divider} />

                                            <View style={styles.rowItem}>
                                                <Text style={[styles.rowLabel, { fontWeight: '700', color: colors.text }]}>
                                                    {isFiltered ? 'Expected Now (All-Time)' : 'Expected Balance'}
                                                </Text>
                                                <Text style={[styles.rowVal, { fontWeight: '800', color: colors.primary }]}>
                                                    {formatAmount(item.expectedBalance)}
                                                </Text>
                                            </View>

                                            <View style={styles.rowItem}>
                                                <Text style={[styles.rowLabel, { fontWeight: '700', color: colors.text }]}>
                                                    Current Stored Balance
                                                </Text>
                                                <Text
                                                    style={[
                                                        styles.rowVal,
                                                        { fontWeight: '800', color: isActiveDrift ? colors.error : colors.text },
                                                    ]}
                                                >
                                                    {formatAmount(item.storedBalance)}
                                                </Text>
                                            </View>
                                        </View>

                                        {isActiveDrift && (
                                            <View style={styles.driftActionsWrap}>
                                                <TouchableOpacity
                                                    style={[styles.ignoreBtn, { borderColor: colors.border }]}
                                                    onPress={() => handleIgnoreSingle(item)}
                                                    disabled={isBusy}
                                                    activeOpacity={0.75}
                                                >
                                                    <MaterialCommunityIcons name="eye-off-outline" size={14} color={colors.textSecondary} />
                                                    <Text style={[styles.ignoreBtnText, { color: colors.textSecondary }]} numberOfLines={1}>
                                                        Ignore
                                                    </Text>
                                                </TouchableOpacity>

                                                <TouchableOpacity
                                                    style={[styles.secondaryActionBtn, { borderColor: colors.primary }]}
                                                    onPress={() => handleSyncOpeningToCurrent(item)}
                                                    disabled={isBusy}
                                                    activeOpacity={0.75}
                                                >
                                                    <MaterialCommunityIcons name="check-bold" size={14} color={colors.primary} />
                                                    <Text style={[styles.secondaryActionText, { color: colors.primary }]} numberOfLines={1}>
                                                        Trust Current ({formatAmount(item.storedBalance)})
                                                    </Text>
                                                </TouchableOpacity>

                                                <Button
                                                    mode="contained"
                                                    buttonColor={colors.error}
                                                    textColor="#fff"
                                                    compact
                                                    loading={isBusy}
                                                    disabled={isBusy}
                                                    onPress={() => handleUseTransactionTotal(item)}
                                                    style={styles.fixBtn}
                                                    labelStyle={{ fontSize: 11.5, fontWeight: '700' }}
                                                >
                                                    Set Bal to {formatAmount(item.expectedBalance)}
                                                </Button>
                                            </View>
                                        )}

                                        {isIgnored && (
                                            <View style={styles.driftActionsWrap}>
                                                <TouchableOpacity
                                                    style={[styles.ignoreBtn, { borderColor: colors.border }]}
                                                    onPress={() => handleUnignoreSingle(item.accountId)}
                                                    activeOpacity={0.75}
                                                >
                                                    <MaterialCommunityIcons name="eye-outline" size={14} color={colors.primary} />
                                                    <Text style={[styles.ignoreBtnText, { color: colors.primary }]} numberOfLines={1}>
                                                        Restore Check (Unignore)
                                                    </Text>
                                                </TouchableOpacity>
                                            </View>
                                        )}
                                    </View>
                                );
                            })}
                        </ScrollView>
                    )}
                </Dialog.ScrollArea>

                <Dialog.Actions style={styles.actions}>
                    <Button onPress={onDismiss} textColor={colors.textSecondary} compact>
                        Close
                    </Button>
                    {ignoredCount > 0 && !loading && (mismatchCount === 0 || statusFilter === 'IGNORED') && (
                        <Button
                            mode="outlined"
                            textColor={colors.primary}
                            onPress={handleUnignoreAll}
                            style={{ borderRadius: 10, borderColor: colors.border }}
                            compact
                        >
                            Unignore All ({ignoredCount})
                        </Button>
                    )}
                    {mismatchCount > 0 && !loading && (
                        <>
                            <Button
                                mode="outlined"
                                textColor={colors.textSecondary}
                                onPress={handleIgnoreAll}
                                disabled={isReconcilingAll}
                                style={{ borderRadius: 10, borderColor: colors.border }}
                                compact
                            >
                                Ignore All ({mismatchCount})
                            </Button>
                            <Button
                                mode="contained"
                                buttonColor={colors.primary}
                                textColor={colors.onPrimary}
                                onPress={handleReconcileAll}
                                loading={isReconcilingAll}
                                disabled={isReconcilingAll}
                                style={{ borderRadius: 10 }}
                                compact
                            >
                                Fix All ({mismatchCount})
                            </Button>
                        </>
                    )}
                </Dialog.Actions>
            </Dialog>

            {/* Bulk Fix Options Choice Modal */}
            <Dialog
                visible={showBulkFixDialog}
                onDismiss={() => !isReconcilingAll && setShowBulkFixDialog(false)}
                style={styles.subDialogCard}
            >
                <Dialog.Title style={styles.title}>Fix All ({mismatchCount})</Dialog.Title>
                <Dialog.Content>
                    <Text style={{ fontSize: 12.5, color: colors.textSecondary, marginBottom: 12, lineHeight: 18 }}>
                        Choose how to handle these {mismatchCount} unignored account(s). Ignored accounts will not be changed:
                    </Text>

                    <TouchableOpacity
                        activeOpacity={0.75}
                        disabled={isReconcilingAll}
                        onPress={executeBulkSyncOpening}
                        style={[styles.bulkOptionCard, { borderColor: colors.primary }]}
                    >
                        <View style={styles.bulkOptionHeader}>
                            <MaterialCommunityIcons name="check-decagram" size={18} color={colors.primary} />
                            <Text style={[styles.bulkOptionTitle, { color: colors.primary }]}>
                                Keep Current Balances (Sync Start)
                            </Text>
                        </View>
                        <Text style={styles.bulkOptionDesc}>
                            Keeps every current stored balance unchanged and updates each account&apos;s starting balance before transactions.
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.75}
                        disabled={isReconcilingAll}
                        onPress={executeBulkRecalculateStored}
                        style={[
                            styles.bulkOptionCard,
                            {
                                borderColor: colors.error,
                                backgroundColor: isDark ? 'rgba(239, 68, 68, 0.1)' : '#fff5f5',
                            },
                        ]}
                    >
                        <View style={styles.bulkOptionHeader}>
                            <MaterialCommunityIcons name="alert-circle-outline" size={18} color={colors.error} />
                            <Text style={[styles.bulkOptionTitle, { color: colors.error }]}>
                                Change Stored Balances (Use Tx Total)
                            </Text>
                        </View>
                        <Text style={styles.bulkOptionDesc}>
                            Warning: This WILL overwrite your current stored account balances to match recorded transaction totals.
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.75}
                        disabled={isReconcilingAll}
                        onPress={() => {
                            setShowBulkFixDialog(false);
                            handleIgnoreAll();
                        }}
                        style={[styles.bulkOptionCard, { borderColor: colors.border, marginBottom: 0 }]}
                    >
                        <View style={styles.bulkOptionHeader}>
                            <MaterialCommunityIcons name="eye-off-outline" size={18} color={colors.textSecondary} />
                            <Text style={[styles.bulkOptionTitle, { color: colors.text }]}>
                                Ignore All Without Changing
                            </Text>
                        </View>
                        <Text style={styles.bulkOptionDesc}>
                            Leaves all balances untouched and hides these difference warnings until unignored.
                        </Text>
                    </TouchableOpacity>
                </Dialog.Content>
                <Dialog.Actions>
                    <Button onPress={() => setShowBulkFixDialog(false)} disabled={isReconcilingAll}>
                        Cancel
                    </Button>
                </Dialog.Actions>
            </Dialog>

            {/* Custom Opening Balance Modal */}
            <Dialog visible={!!editingInitialAcc} onDismiss={() => setEditingInitialAcc(null)} style={styles.subDialogCard}>
                <Dialog.Title style={styles.title}>Starting Balance</Dialog.Title>
                <Dialog.Content>
                    <Text style={{ fontSize: 12.5, color: colors.textSecondary, marginBottom: 12, lineHeight: 18 }}>
                        Set the opening balance of &quot;{editingInitialAcc?.accountName}&quot; before any transactions took place:
                    </Text>
                    <PaperInput
                        key={editingInitialAcc ? `init-${editingInitialAcc.accountId}` : 'init-closed'}
                        label="Starting Balance"
                        defaultValue={customInitialStr}
                        onChangeText={setCustomInitialStr}
                        keyboardType="numeric"
                        mode="outlined"
                        autoCorrect={false}
                        spellCheck={false}
                        autoFocus
                    />
                </Dialog.Content>
                <Dialog.Actions>
                    <Button onPress={() => setEditingInitialAcc(null)}>Cancel</Button>
                    <Button mode="contained" onPress={handleSaveCustomInitial}>
                        Save & Update
                    </Button>
                </Dialog.Actions>
            </Dialog>

            {showStartPicker && (
                <DateTimePicker
                    value={customStart}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    maximumDate={customEnd}
                    onChange={(_e, date) => {
                        setShowStartPicker(false);
                        if (date) setCustomStart(startOfDay(date));
                    }}
                />
            )}

            {showEndPicker && (
                <DateTimePicker
                    value={customEnd}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    minimumDate={customStart}
                    onChange={(_e, date) => {
                        setShowEndPicker(false);
                        if (date) setCustomEnd(endOfDay(date));
                    }}
                />
            )}
        </Portal>
    );
});

const createStyles = (colors: AppColors, isDark: boolean, windowWidth: number, windowHeight: number) =>
    StyleSheet.create({
        dialogCard: {
            backgroundColor: colors.card,
            borderRadius: 24,
            borderWidth: 1,
            borderColor: colors.border,
            maxHeight: Math.min(windowHeight * 0.9, 760),
            width: Math.min(windowWidth - 24, 520),
            alignSelf: 'center',
            overflow: 'hidden',
        },
        subDialogCard: {
            backgroundColor: colors.card,
            borderRadius: 20,
            borderWidth: 1,
            borderColor: colors.border,
            width: Math.min(windowWidth - 40, 400),
            alignSelf: 'center',
        },
        headerContainer: {
            paddingHorizontal: 18,
            paddingTop: 16,
            paddingBottom: 8,
            borderBottomWidth: 1,
            borderBottomColor: colors.divider,
        },
        title: {
            fontSize: 17,
            fontWeight: '800',
            color: colors.text,
        },
        subtitle: {
            fontSize: 12,
            color: colors.textSecondary,
            marginTop: 2,
        },
        filterPillsRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingTop: 10,
            paddingBottom: 6,
        },
        filterPill: {
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surfaceVariant,
        },
        filterPillActive: {
            backgroundColor: colors.primary,
            borderColor: colors.primary,
        },
        filterPillText: {
            fontSize: 11,
            fontWeight: '700',
            color: colors.textSecondary,
        },
        filterPillTextActive: {
            color: '#ffffff',
        },
        customRangeRow: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
            marginTop: 4,
            marginBottom: 4,
        },
        customDateBtn: {
            flexGrow: 1,
            flexBasis: 130,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surfaceVariant,
        },
        customDateBtnText: {
            fontSize: 11.5,
            fontWeight: '700',
            color: colors.text,
            flexShrink: 1,
        },
        rangeMetaRow: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            marginTop: 4,
        },
        rangeLabel: {
            fontSize: 11,
            color: colors.textMuted,
            fontWeight: '600',
            flexShrink: 1,
        },
        mismatchFilterChip: {
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.error,
        },
        mismatchFilterChipActive: {
            backgroundColor: colors.error,
        },
        mismatchFilterText: {
            fontSize: 10.5,
            fontWeight: '700',
            color: colors.error,
        },
        mismatchFilterTextActive: {
            color: '#ffffff',
        },
        ignoredFilterChip: {
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surfaceVariant,
        },
        ignoredFilterChipActive: {
            backgroundColor: colors.primary,
            borderColor: colors.primary,
        },
        ignoredFilterText: {
            fontSize: 10.5,
            fontWeight: '700',
            color: colors.textSecondary,
        },
        ignoredFilterTextActive: {
            color: '#ffffff',
        },
        scrollArea: {
            maxHeight: Math.max(180, Math.min(windowHeight * 0.56, 520)),
            paddingHorizontal: 14,
            borderTopWidth: 0,
            borderBottomWidth: 0,
        },
        loadingBox: {
            padding: 36,
            alignItems: 'center',
            justifyContent: 'center',
        },
        emptyBox: {
            padding: 32,
            alignItems: 'center',
            justifyContent: 'center',
        },
        accCard: {
            backgroundColor: colors.surfaceVariant,
            borderRadius: 16,
            padding: 12,
            marginBottom: 10,
            borderWidth: 1,
            borderColor: colors.border,
        },
        accHeader: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            marginBottom: 8,
        },
        accTitleRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            flex: 1,
            minWidth: 140,
        },
        accName: {
            fontSize: 14.5,
            fontWeight: '800',
            color: colors.text,
        },
        accType: {
            fontSize: 11,
            color: colors.textMuted,
            fontWeight: '600',
        },
        driftBadge: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            backgroundColor: isDark ? 'rgba(239, 68, 68, 0.2)' : '#fee2e2',
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 10,
            flexShrink: 0,
        },
        driftBadgeText: {
            fontSize: 11,
            fontWeight: '800',
            color: colors.error,
        },
        ignoredBadge: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 10,
            flexShrink: 0,
        },
        ignoredBadgeText: {
            fontSize: 11,
            fontWeight: '700',
            color: colors.textSecondary,
        },
        okBadge: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#d1fae5',
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 10,
            flexShrink: 0,
        },
        okBadgeText: {
            fontSize: 11,
            fontWeight: '800',
            color: colors.success,
        },
        infoBannerRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            marginBottom: 8,
            paddingHorizontal: 8,
            paddingVertical: 5,
            borderRadius: 8,
            backgroundColor: isDark ? 'rgba(99, 102, 241, 0.14)' : '#eef2ff',
        },
        infoBannerText: {
            flex: 1,
            fontSize: 11,
            color: colors.textSecondary,
        },
        breakdownBox: {
            backgroundColor: colors.card,
            borderRadius: 12,
            padding: 10,
            gap: 5,
        },
        rowItem: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
        },
        rowLabel: {
            fontSize: 12,
            color: colors.textSecondary,
            flexShrink: 1,
        },
        rowVal: {
            fontSize: 12,
            fontWeight: '600',
            color: colors.text,
            flexShrink: 0,
        },
        divider: {
            height: 1,
            backgroundColor: colors.divider,
            marginVertical: 3,
        },
        driftActionsWrap: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
            marginTop: 10,
        },
        ignoreBtn: {
            flexGrow: 0.7,
            flexBasis: 90,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5,
            paddingVertical: 8,
            paddingHorizontal: 10,
            borderRadius: 10,
            borderWidth: 1,
            backgroundColor: colors.card,
        },
        ignoreBtnText: {
            fontSize: 11.5,
            fontWeight: '700',
        },
        secondaryActionBtn: {
            flexGrow: 1,
            flexBasis: 140,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5,
            paddingVertical: 8,
            paddingHorizontal: 10,
            borderRadius: 10,
            borderWidth: 1.2,
            backgroundColor: colors.card,
        },
        secondaryActionText: {
            fontSize: 11.5,
            fontWeight: '800',
        },
        fixBtn: {
            flexGrow: 1,
            flexBasis: 140,
            borderRadius: 10,
            justifyContent: 'center',
        },
        actions: {
            flexWrap: 'wrap',
            justifyContent: 'flex-end',
            gap: 6,
            paddingHorizontal: 16,
            paddingBottom: 14,
            paddingTop: 6,
        },
        legendBanner: {
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 6,
            padding: 10,
            marginBottom: 10,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: isDark ? 'rgba(99, 102, 241, 0.1)' : '#f8fafc',
        },
        legendBannerText: {
            flex: 1,
            fontSize: 11,
            lineHeight: 16,
            color: colors.textSecondary,
        },
        bulkOptionCard: {
            padding: 12,
            borderRadius: 14,
            borderWidth: 1.2,
            backgroundColor: colors.surfaceVariant,
            marginBottom: 10,
        },
        bulkOptionHeader: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            marginBottom: 4,
        },
        bulkOptionTitle: {
            fontSize: 13,
            fontWeight: '800',
            flexShrink: 1,
        },
        bulkOptionDesc: {
            fontSize: 11.5,
            lineHeight: 16,
            color: colors.textSecondary,
        },
    });
