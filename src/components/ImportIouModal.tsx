import React, { useMemo, useState } from 'react';
import {
    Modal,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Button, IconButton } from 'react-native-paper';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { Account } from '../types/database';
import {
    AccountAllocation,
    allocateSlicesAcrossAccounts,
    normalizeAllocations,
    validateAllocations,
} from '../utils/accountAllocations';
import {
    MultiAccountAllocationPicker,
    parseSplitAmountsToAllocations,
} from './MultiAccountAllocationPicker';
import { KeyboardModalContainer, NativeSwitch } from './ui';
import {
    findExactIouAccountMatch,
    getRankedIouSuggestions,
} from '../utils/iouMatching';

export interface ImportIouDebtItem {
    personName: string;
    amount: number;
    direction: 'THEY_OWE_YOU' | 'YOU_OWE_THEM';
    groupName?: string;
    memberId?: number;
    targetIouAccountId?: number | null;
}

export interface ImportIouConfirmResult {
    sourceAccountId: number | null;
    allocationsByDebtIndex: Record<number, AccountAllocation[]>;
    usedAccountIds: number[];
    targetIouAccountIdByDebtIndex?: Record<number, number | null>;
}

interface ImportIouModalProps {
    visible: boolean;
    debts: ImportIouDebtItem[];
    personalAccounts: Account[];
    /** Existing CleverCash IOU accounts to match/link against and prevent duplicate creation. */
    iouAccounts?: Account[];
    groupName?: string;
    defaultAccountId?: number | null;
    onClose: () => void;
    /** Called with chosen primary account ID (or `null` for IOU-only). */
    onConfirm: (sourceAccountId: number | null) => Promise<void> | void;
    /** Optional callback receiving full per-debt multi-account allocation details. */
    onConfirmAllocations?: (detail: ImportIouConfirmResult) => Promise<void> | void;
    /** Optional unimported personal share info when inside a LocalSplit group, to surface an optional jump link. */
    unimportedShareHint?: number;
    onOpenExportShare?: () => void;
}

type IouFundingMode = 'SINGLE' | 'PER_DEBT' | 'SPLIT_TOTAL';

export const ImportIouModal: React.FC<ImportIouModalProps> = ({
    visible,
    debts,
    personalAccounts,
    iouAccounts,
    groupName,
    defaultAccountId,
    onClose,
    onConfirm,
    onConfirmAllocations,
    unimportedShareHint = 0,
    onOpenExportShare,
}) => {
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const realAccounts = useMemo(
        () => personalAccounts.filter((a) => a.type !== 'IOU'),
        [personalAccounts]
    );
    const availableIouAccounts = useMemo(
        () =>
            iouAccounts !== undefined
                ? iouAccounts.filter((a) => a.type === 'IOU')
                : personalAccounts.filter((a) => a.type === 'IOU'),
        [iouAccounts, personalAccounts]
    );
    const owedToYouEntries = useMemo(
        () =>
            debts
                .map((debt, index) => ({ debt, index }))
                .filter(({ debt }) => debt.direction === 'THEY_OWE_YOU' && debt.amount > 0),
        [debts]
    );
    const totalOwedToYou = useMemo(
        () =>
            Math.round(
                owedToYouEntries.reduce((sum, entry) => sum + entry.debt.amount, 0) * 100
            ) / 100,
        [owedToYouEntries]
    );
    const hasReceivable = totalOwedToYou > 0;
    const hasMultipleReceivables = owedToYouEntries.length > 1;

    const [deductFromBank, setDeductFromBank] = useState<boolean>(hasReceivable && realAccounts.length > 0);
    const [fundingMode, setFundingMode] = useState<IouFundingMode>('SINGLE');
    const [selectedAccountId, setSelectedAccountId] = useState<number | null>(
        defaultAccountId || realAccounts[0]?.id || null
    );
    const [isTotalSplit, setIsTotalSplit] = useState(false);
    const [totalSplitAmounts, setTotalSplitAmounts] = useState<Record<number, string>>({});
    const [perDebtAccountId, setPerDebtAccountId] = useState<Record<number, number>>({});
    const [perDebtSplitMode, setPerDebtSplitMode] = useState<Record<number, boolean>>({});
    const [perDebtSplitAmounts, setPerDebtSplitAmounts] = useState<Record<number, Record<number, string>>>({});
    const [targetIouByIndex, setTargetIouByIndex] = useState<Record<number, number | null>>({});
    const [expandedIouPickerIdx, setExpandedIouPickerIdx] = useState<number | null>(null);
    const [wasVisible, setWasVisible] = useState<boolean>(visible);
    const [isSubmitting, setIsSubmitting] = useState(false);

    if (visible !== wasVisible) {
        setWasVisible(visible);
        if (visible) {
            const initialAcc =
                (defaultAccountId && realAccounts.some((a) => a.id === defaultAccountId)
                    ? defaultAccountId
                    : realAccounts[0]?.id) || null;
            setDeductFromBank(hasReceivable && realAccounts.length > 0);
            setFundingMode('SINGLE');
            setIsTotalSplit(false);
            setTotalSplitAmounts({});
            setPerDebtSplitMode({});
            setPerDebtSplitAmounts({});
            setExpandedIouPickerIdx(null);
            const nextTargets: Record<number, number | null> = {};
            debts.forEach((d, idx) => {
                if (
                    d.targetIouAccountId &&
                    availableIouAccounts.some((a) => a.id === d.targetIouAccountId)
                ) {
                    nextTargets[idx] = d.targetIouAccountId;
                } else {
                    const exactMatch = findExactIouAccountMatch(d.personName, availableIouAccounts);
                    nextTargets[idx] = exactMatch ? exactMatch.id : null;
                }
            });
            setTargetIouByIndex(nextTargets);
            setPerDebtAccountId(() => {
                const map: Record<number, number> = {};
                if (initialAcc) {
                    for (const { index } of owedToYouEntries) {
                        map[index] = initialAcc;
                    }
                }
                return map;
            });
            setSelectedAccountId((prev) => {
                if (prev && realAccounts.some((a) => a.id === prev)) return prev;
                return initialAcc;
            });
        }
    }

    const selectedAccount = useMemo(
        () => realAccounts.find((a) => a.id === selectedAccountId) || realAccounts[0] || null,
        [realAccounts, selectedAccountId]
    );

    const allocationSummary = useMemo(() => {
        if (!hasReceivable || !deductFromBank || realAccounts.length === 0) {
            return {
                valid: true,
                allocationsByDebtIndex: {} as Record<number, AccountAllocation[]>,
                usedAccountIds: [] as number[],
                primaryAccountId: null as number | null,
            };
        }

        const allocationsByDebtIndex: Record<number, AccountAllocation[]> = {};
        const usedSet = new Set<number>();

        if (fundingMode === 'PER_DEBT' && hasMultipleReceivables) {
            for (const { debt, index } of owedToYouEntries) {
                const isSplit = Boolean(perDebtSplitMode[index]) && realAccounts.length >= 2;
                if (isSplit) {
                    const parsed = parseSplitAmountsToAllocations(perDebtSplitAmounts[index] || {});
                    const check = validateAllocations(debt.amount, parsed);
                    if (!check.valid) {
                        return { valid: false, allocationsByDebtIndex, usedAccountIds: [], primaryAccountId: null };
                    }
                    const norm = normalizeAllocations(debt.amount, parsed);
                    allocationsByDebtIndex[index] = norm;
                    norm.forEach((a) => usedSet.add(a.accountId));
                } else {
                    const accId =
                        perDebtAccountId[index] && realAccounts.some((a) => a.id === perDebtAccountId[index])
                            ? perDebtAccountId[index]
                            : selectedAccount?.id;
                    if (!accId) {
                        return { valid: false, allocationsByDebtIndex, usedAccountIds: [], primaryAccountId: null };
                    }
                    allocationsByDebtIndex[index] = [{ accountId: accId, amount: debt.amount }];
                    usedSet.add(accId);
                }
            }
            const usedAccountIds = Array.from(usedSet);
            return {
                valid: true,
                allocationsByDebtIndex,
                usedAccountIds,
                primaryAccountId: usedAccountIds[0] ?? null,
            };
        }

        const useSplitPool =
            (fundingMode === 'SPLIT_TOTAL' || (!hasMultipleReceivables && isTotalSplit)) &&
            realAccounts.length >= 2;

        if (useSplitPool) {
            const parsed = parseSplitAmountsToAllocations(totalSplitAmounts);
            const check = validateAllocations(totalOwedToYou, parsed);
            if (!check.valid) {
                return { valid: false, allocationsByDebtIndex, usedAccountIds: [], primaryAccountId: null };
            }
            const pool = normalizeAllocations(totalOwedToYou, parsed);
            const dist = allocateSlicesAcrossAccounts(
                owedToYouEntries.map(({ debt, index }) => ({ key: String(index), amount: debt.amount })),
                pool
            );
            for (const { index } of owedToYouEntries) {
                const sliceList = dist.get(String(index)) || [];
                allocationsByDebtIndex[index] = sliceList;
                sliceList.forEach((a) => usedSet.add(a.accountId));
            }
            const usedAccountIds = Array.from(usedSet);
            return {
                valid: true,
                allocationsByDebtIndex,
                usedAccountIds,
                primaryAccountId: usedAccountIds[0] ?? null,
            };
        }

        if (!selectedAccount) {
            return { valid: false, allocationsByDebtIndex, usedAccountIds: [], primaryAccountId: null };
        }
        for (const { debt, index } of owedToYouEntries) {
            allocationsByDebtIndex[index] = [{ accountId: selectedAccount.id, amount: debt.amount }];
        }
        return {
            valid: true,
            allocationsByDebtIndex,
            usedAccountIds: [selectedAccount.id],
            primaryAccountId: selectedAccount.id,
        };
    }, [
        hasReceivable,
        deductFromBank,
        realAccounts,
        fundingMode,
        hasMultipleReceivables,
        owedToYouEntries,
        perDebtSplitMode,
        perDebtSplitAmounts,
        perDebtAccountId,
        isTotalSplit,
        totalSplitAmounts,
        totalOwedToYou,
        selectedAccount,
    ]);

    const handleConfirmPress = async () => {
        if (!allocationSummary.valid) return;
        setIsSubmitting(true);
        try {
            const detail: ImportIouConfirmResult = {
                sourceAccountId: allocationSummary.primaryAccountId,
                allocationsByDebtIndex: allocationSummary.allocationsByDebtIndex,
                usedAccountIds: allocationSummary.usedAccountIds,
                ...(iouAccounts !== undefined
                    ? { targetIouAccountIdByDebtIndex: targetIouByIndex }
                    : {}),
            };
            if (onConfirmAllocations) {
                await onConfirmAllocations(detail);
            } else {
                await onConfirm(allocationSummary.primaryAccountId);
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    const subtitleText = (() => {
        if (!deductFromBank) {
            return 'Personal bank & cash accounts will NOT be affected (IOU ledger only)';
        }
        if (fundingMode === 'PER_DEBT' && hasMultipleReceivables) {
            return `Transfer ${formatAmount(totalOwedToYou)} using per-person account selections`;
        }
        if (
            (fundingMode === 'SPLIT_TOTAL' || (!hasMultipleReceivables && isTotalSplit)) &&
            realAccounts.length >= 2
        ) {
            return `Split ${formatAmount(totalOwedToYou)} across multiple accounts to IOU ledger`;
        }
        if (selectedAccount) {
            return `Transfer ${formatAmount(totalOwedToYou)} from ${selectedAccount.name} to IOU ledger`;
        }
        return 'Choose source account(s) to transfer into IOU ledger';
    })();

    return (
        <Modal
            visible={visible}
            transparent
            animationType="slide"
            onRequestClose={() => !isSubmitting && onClose()}
        >
            <KeyboardModalContainer active={visible} style={styles.overlay}>
                <View style={[styles.card, { backgroundColor: colors.card }]}>
                    <View style={styles.header}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                            <MaterialCommunityIcons
                                name="account-arrow-right-outline"
                                size={22}
                                color={colors.primary}
                            />
                            <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
                                {debts.length > 1 ? `Import ${debts.length} IOUs` : 'Import to IOU Accounts'}
                            </Text>
                        </View>
                        <IconButton
                            icon="close"
                            size={20}
                            disabled={isSubmitting}
                            onPress={onClose}
                        />
                    </View>

                    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 16 }}>
                        {groupName ? (
                            <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 10 }}>
                                Group: <Text style={{ fontWeight: '700', color: colors.text }}>{groupName}</Text>
                            </Text>
                        ) : null}

                        <View style={styles.debtListBox}>
                            {debts.map((d, idx) => {
                                const isCredit = d.direction === 'THEY_OWE_YOU';
                                const selectedIouId = targetIouByIndex[idx] ?? null;
                                const selectedIouAcc =
                                    selectedIouId
                                        ? availableIouAccounts.find((a) => a.id === selectedIouId) || null
                                        : null;
                                const suggestions =
                                    !selectedIouAcc && availableIouAccounts.length > 0
                                        ? getRankedIouSuggestions(d.personName, availableIouAccounts)
                                        : [];
                                const isPickerOpen = expandedIouPickerIdx === idx;
                                const showIouLinkRow = iouAccounts !== undefined && availableIouAccounts.length > 0;

                                return (
                                    <View
                                        key={`${d.personName}-${idx}`}
                                        style={[
                                            styles.debtRowWrap,
                                            idx < debts.length - 1 && {
                                                borderBottomWidth: StyleSheet.hairlineWidth,
                                                borderBottomColor: colors.border,
                                            },
                                        ]}
                                    >
                                        <View style={styles.debtRow}>
                                            <View style={{ flex: 1 }}>
                                                <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
                                                    {isCredit ? `${d.personName} owes you` : `You owe ${d.personName}`}
                                                </Text>
                                                {d.groupName && debts.length > 1 ? (
                                                    <Text style={{ fontSize: 10.5, color: colors.textSecondary, marginTop: 1 }}>
                                                        From: {d.groupName}
                                                    </Text>
                                                ) : null}
                                            </View>
                                            <Text
                                                style={{
                                                    fontSize: 13,
                                                    fontWeight: '800',
                                                    color: isCredit ? '#10b981' : '#ef4444',
                                                }}
                                            >
                                                {formatAmount(d.amount)}
                                            </Text>
                                        </View>

                                        {showIouLinkRow && (
                                            <View style={{ marginTop: 6, gap: 6 }}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                                                    <View
                                                        testID={`import-iou-link-status-${idx}`}
                                                        style={{
                                                            flexDirection: 'row',
                                                            alignItems: 'center',
                                                            gap: 4,
                                                            paddingHorizontal: 8,
                                                            paddingVertical: 3,
                                                            borderRadius: 8,
                                                            backgroundColor: selectedIouAcc
                                                                ? (isDark ? 'rgba(99,102,241,0.22)' : '#eef2ff')
                                                                : (isDark ? 'rgba(245,158,11,0.18)' : '#fef3c7'),
                                                            flexShrink: 1,
                                                        }}
                                                    >
                                                        <MaterialCommunityIcons
                                                            name={selectedIouAcc ? 'link-variant' : 'account-plus-outline'}
                                                            size={12}
                                                            color={selectedIouAcc ? colors.primary : '#d97706'}
                                                        />
                                                        <Text
                                                            numberOfLines={1}
                                                            style={{
                                                                fontSize: 10.5,
                                                                fontWeight: '700',
                                                                color: selectedIouAcc
                                                                    ? (isDark ? '#c7d2fe' : '#3730a3')
                                                                    : (isDark ? '#fcd34d' : '#92400e'),
                                                            }}
                                                        >
                                                            {selectedIouAcc
                                                                ? `Existing IOU: ${selectedIouAcc.name}`
                                                                : `New IOU: ${d.personName}`}
                                                        </Text>
                                                    </View>

                                                    <TouchableOpacity
                                                        testID={`import-iou-link-change-${idx}`}
                                                        disabled={isSubmitting}
                                                        onPress={() => setExpandedIouPickerIdx(isPickerOpen ? null : idx)}
                                                    >
                                                        <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary }}>
                                                            {isPickerOpen ? 'Done' : 'Change'}
                                                        </Text>
                                                    </TouchableOpacity>
                                                </View>

                                                {!selectedIouAcc && !isPickerOpen && suggestions.length > 0 && (
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                                                        <Text style={{ fontSize: 10.5, color: colors.textSecondary }}>
                                                            Did you mean:
                                                        </Text>
                                                        {suggestions.slice(0, 2).map((acc) => (
                                                            <TouchableOpacity
                                                                key={acc.id}
                                                                testID={`import-iou-suggest-${idx}-${acc.id}`}
                                                                onPress={() =>
                                                                    setTargetIouByIndex((prev) => ({
                                                                        ...prev,
                                                                        [idx]: acc.id,
                                                                    }))
                                                                }
                                                                style={{
                                                                    paddingHorizontal: 8,
                                                                    paddingVertical: 3,
                                                                    borderRadius: 8,
                                                                    borderWidth: 1,
                                                                    borderColor: colors.primary,
                                                                    backgroundColor: isDark ? 'rgba(99,102,241,0.14)' : '#ffffff',
                                                                }}
                                                            >
                                                                <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.primary }}>
                                                                    Link {acc.name}
                                                                </Text>
                                                            </TouchableOpacity>
                                                        ))}
                                                    </View>
                                                )}

                                                {isPickerOpen && (
                                                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                                                        <TouchableOpacity
                                                            testID={`import-iou-link-new-${idx}`}
                                                            onPress={() => {
                                                                setTargetIouByIndex((prev) => ({ ...prev, [idx]: null }));
                                                                setExpandedIouPickerIdx(null);
                                                            }}
                                                            style={[
                                                                styles.accPill,
                                                                !selectedIouAcc && {
                                                                    backgroundColor: '#d97706',
                                                                    borderColor: '#d97706',
                                                                },
                                                            ]}
                                                        >
                                                            <Text
                                                                style={{
                                                                    fontSize: 11,
                                                                    fontWeight: '700',
                                                                    color: !selectedIouAcc ? '#ffffff' : colors.text,
                                                                }}
                                                            >
                                                                + New: {d.personName}
                                                            </Text>
                                                        </TouchableOpacity>
                                                        {availableIouAccounts.map((acc) => {
                                                            const active = selectedIouId === acc.id;
                                                            return (
                                                                <TouchableOpacity
                                                                    key={acc.id}
                                                                    testID={`import-iou-link-opt-${idx}-${acc.id}`}
                                                                    onPress={() => {
                                                                        setTargetIouByIndex((prev) => ({ ...prev, [idx]: acc.id }));
                                                                        setExpandedIouPickerIdx(null);
                                                                    }}
                                                                    style={[
                                                                        styles.accPill,
                                                                        active && {
                                                                            backgroundColor: colors.primary,
                                                                            borderColor: colors.primary,
                                                                        },
                                                                    ]}
                                                                >
                                                                    <Text
                                                                        style={{
                                                                            fontSize: 11,
                                                                            fontWeight: active ? '800' : '600',
                                                                            color: active ? '#ffffff' : colors.text,
                                                                        }}
                                                                    >
                                                                        {acc.name} ({formatAmount(acc.balance, { prefixSign: true })})
                                                                    </Text>
                                                                </TouchableOpacity>
                                                            );
                                                        })}
                                                    </View>
                                                )}
                                            </View>
                                        )}
                                    </View>
                                );
                            })}
                        </View>

                        {hasReceivable && realAccounts.length > 0 ? (
                            <View style={styles.integrationBox}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                    <View style={{ flex: 1, paddingRight: 10 }}>
                                        <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
                                            Deduct Lent Amount from Account
                                        </Text>
                                        <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                                            {subtitleText}
                                        </Text>
                                    </View>
                                    <NativeSwitch
                                        testID="import-iou-affect-bank-switch"
                                        value={deductFromBank}
                                        onValueChange={setDeductFromBank}
                                        color={colors.primary}
                                        disabled={isSubmitting}
                                    />
                                </View>

                                {deductFromBank && (
                                    <View style={{ marginTop: 12, gap: 10 }}>
                                        {hasMultipleReceivables && realAccounts.length >= 2 && (
                                            <View style={{ flexDirection: 'row', gap: 6 }}>
                                                {([
                                                    { key: 'SINGLE', label: 'One account' },
                                                    { key: 'PER_DEBT', label: 'Per person' },
                                                    { key: 'SPLIT_TOTAL', label: 'Split total' },
                                                ] as const).map((opt) => {
                                                    const active = fundingMode === opt.key;
                                                    return (
                                                        <TouchableOpacity
                                                            key={opt.key}
                                                            testID={`import-iou-mode-${opt.key}`}
                                                            disabled={isSubmitting}
                                                            onPress={() => {
                                                                setFundingMode(opt.key);
                                                                if (opt.key === 'SPLIT_TOTAL') {
                                                                    setIsTotalSplit(true);
                                                                } else if (opt.key === 'SINGLE') {
                                                                    setIsTotalSplit(false);
                                                                }
                                                            }}
                                                            style={[
                                                                styles.accPill,
                                                                { flex: 1, alignItems: 'center', paddingVertical: 6 },
                                                                active && {
                                                                    backgroundColor: colors.primary,
                                                                    borderColor: colors.primary,
                                                                },
                                                            ]}
                                                        >
                                                            <Text
                                                                style={{
                                                                    fontSize: 11,
                                                                    fontWeight: active ? '800' : '600',
                                                                    color: active ? '#ffffff' : colors.text,
                                                                }}
                                                            >
                                                                {opt.label}
                                                            </Text>
                                                        </TouchableOpacity>
                                                    );
                                                })}
                                            </View>
                                        )}

                                        {fundingMode === 'PER_DEBT' && hasMultipleReceivables ? (
                                            <View style={{ gap: 10 }}>
                                                {owedToYouEntries.map(({ debt, index }) => (
                                                    <View
                                                        key={`per-debt-${debt.personName}-${index}`}
                                                        style={{
                                                            padding: 10,
                                                            borderRadius: 12,
                                                            backgroundColor: isDark ? '#1e1e2b' : '#ffffff',
                                                            borderWidth: 1,
                                                            borderColor: colors.border,
                                                        }}
                                                    >
                                                        <MultiAccountAllocationPicker
                                                            accounts={realAccounts}
                                                            targetAmount={debt.amount}
                                                            label={`${debt.personName.toUpperCase()} (${formatAmount(debt.amount)})`}
                                                            selectedAccountId={
                                                                perDebtAccountId[index] || selectedAccount?.id || null
                                                            }
                                                            onSelectAccountId={(accId) =>
                                                                setPerDebtAccountId((prev) => ({ ...prev, [index]: accId }))
                                                            }
                                                            isSplitMode={Boolean(perDebtSplitMode[index])}
                                                            onToggleSplitMode={(next) =>
                                                                setPerDebtSplitMode((prev) => ({ ...prev, [index]: next }))
                                                            }
                                                            splitAmounts={perDebtSplitAmounts[index] || {}}
                                                            onChangeSplitAmounts={(next) =>
                                                                setPerDebtSplitAmounts((prev) => ({ ...prev, [index]: next }))
                                                            }
                                                            testIDPrefix={`import-iou-debt-${index}`}
                                                            disabled={isSubmitting}
                                                        />
                                                    </View>
                                                ))}
                                            </View>
                                        ) : fundingMode === 'SPLIT_TOTAL' && hasMultipleReceivables ? (
                                            <MultiAccountAllocationPicker
                                                accounts={realAccounts}
                                                targetAmount={totalOwedToYou}
                                                label={`SPLIT ${formatAmount(totalOwedToYou)} ACROSS ACCOUNTS`}
                                                selectedAccountId={selectedAccount?.id || null}
                                                onSelectAccountId={setSelectedAccountId}
                                                isSplitMode={true}
                                                onToggleSplitMode={(next) => {
                                                    setIsTotalSplit(next);
                                                    if (!next) setFundingMode('SINGLE');
                                                }}
                                                splitAmounts={totalSplitAmounts}
                                                onChangeSplitAmounts={setTotalSplitAmounts}
                                                testIDPrefix="import-iou-total"
                                                disabled={isSubmitting}
                                            />
                                        ) : (
                                            <MultiAccountAllocationPicker
                                                accounts={realAccounts}
                                                targetAmount={totalOwedToYou}
                                                label="CHOOSE SOURCE ACCOUNT"
                                                selectedAccountId={selectedAccount?.id || null}
                                                onSelectAccountId={setSelectedAccountId}
                                                isSplitMode={hasMultipleReceivables ? false : isTotalSplit}
                                                onToggleSplitMode={(next) => {
                                                    if (hasMultipleReceivables && next) {
                                                        setFundingMode('SPLIT_TOTAL');
                                                        setIsTotalSplit(true);
                                                    } else {
                                                        setIsTotalSplit(next);
                                                    }
                                                }}
                                                splitAmounts={totalSplitAmounts}
                                                onChangeSplitAmounts={setTotalSplitAmounts}
                                                testIDPrefix="import-iou-alloc"
                                                disabled={isSubmitting}
                                            />
                                        )}
                                    </View>
                                )}
                            </View>
                        ) : null}

                        {unimportedShareHint > 0 && onOpenExportShare ? (
                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={() => {
                                    onClose();
                                    onOpenExportShare();
                                }}
                                style={styles.hintBanner}
                            >
                                <MaterialCommunityIcons
                                    name="information-outline"
                                    size={16}
                                    color={colors.primary}
                                    style={{ marginTop: 1 }}
                                />
                                <Text style={{ flex: 1, fontSize: 11.5, color: colors.textSecondary, lineHeight: 16 }}>
                                    Also need to record your {formatAmount(unimportedShareHint)} consumed group share?{' '}
                                    <Text style={{ color: colors.primary, fontWeight: '800' }}>
                                        Use Export Share & Close →
                                    </Text>
                                </Text>
                            </TouchableOpacity>
                        ) : null}

                        <Button
                            testID="import-iou-confirm-btn"
                            mode="contained"
                            onPress={handleConfirmPress}
                            loading={isSubmitting}
                            disabled={isSubmitting || !allocationSummary.valid}
                            style={{ backgroundColor: colors.primary, borderRadius: 14, marginTop: 16 }}
                        >
                            {hasReceivable && deductFromBank && allocationSummary.valid
                                ? `Import & Transfer ${formatAmount(totalOwedToYou)}`
                                : 'Import to IOU Accounts'}
                        </Button>
                    </ScrollView>
                </View>
            </KeyboardModalContainer>
        </Modal>
    );
};

const createStyles = (colors: AppColors, isDark: boolean) =>
    StyleSheet.create({
        overlay: {
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.5)',
            justifyContent: 'flex-end',
        },
        card: {
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            padding: 20,
            maxHeight: '85%',
        },
        header: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
        },
        title: {
            fontSize: 17,
            fontWeight: '800',
        },
        debtListBox: {
            borderRadius: 14,
            paddingHorizontal: 12,
            paddingVertical: 4,
            backgroundColor: isDark ? '#1a1a24' : '#f8fafc',
            borderWidth: 1,
            borderColor: colors.border,
        },
        debtRowWrap: {
            paddingVertical: 10,
        },
        debtRow: {
            flexDirection: 'row',
            alignItems: 'center',
        },
        integrationBox: {
            marginTop: 14,
            padding: 12,
            borderRadius: 14,
            backgroundColor: isDark ? '#161622' : '#f1f5f9',
            borderWidth: 1,
            borderColor: colors.border,
        },
        label: {
            fontSize: 10,
            fontWeight: '800',
            letterSpacing: 0.6,
            color: colors.textSecondary,
            marginBottom: 8,
        },
        accPill: {
            paddingHorizontal: 12,
            paddingVertical: 7,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: isDark ? '#272732' : '#ffffff',
        },
        hintBanner: {
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 8,
            marginTop: 12,
            padding: 10,
            borderRadius: 12,
            backgroundColor: isDark ? 'rgba(99,102,241,0.12)' : '#eef2ff',
            borderWidth: 1,
            borderColor: isDark ? 'rgba(99,102,241,0.3)' : '#c7d2fe',
        },
    });
