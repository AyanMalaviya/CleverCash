import React, { useMemo, useState } from 'react';
import {
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { Account } from '../types/database';
import { AccountAllocation, validateAllocations } from '../utils/accountAllocations';
import { fromMinorUnits, roundMoney, toMinorUnits } from '../utils/moneyMath';

interface MultiAccountAllocationPickerProps {
    accounts: Account[];
    targetAmount: number;
    label?: string;
    selectedAccountId: number | null;
    onSelectAccountId: (accountId: number) => void;
    isSplitMode: boolean;
    onToggleSplitMode: (next: boolean) => void;
    splitAmounts: Record<number, string>;
    onChangeSplitAmounts: (next: Record<number, string>) => void;
    testIDPrefix?: string;
    disabled?: boolean;
    accentColor?: string;
}

/** Converts a map of `{ accountId: rawText }` into positive numeric `AccountAllocation[]`. */
export function parseSplitAmountsToAllocations(
    splitAmounts: Record<number, string>
): AccountAllocation[] {
    const list: AccountAllocation[] = [];
    for (const [idStr, raw] of Object.entries(splitAmounts)) {
        const accountId = Number(idStr);
        const parsed = parseFloat(String(raw || '').replace(/,/g, '').trim());
        if (Number.isFinite(accountId) && accountId > 0 && Number.isFinite(parsed) && parsed > 0) {
            list.push({ accountId, amount: roundMoney(parsed) });
        }
    }
    return list;
}

export const MultiAccountAllocationPicker: React.FC<MultiAccountAllocationPickerProps> = ({
    accounts,
    targetAmount,
    label = 'CHOOSE ACCOUNT',
    selectedAccountId,
    onSelectAccountId,
    isSplitMode,
    onToggleSplitMode,
    splitAmounts,
    onChangeSplitAmounts,
    testIDPrefix = 'account-alloc',
    disabled = false,
    accentColor,
}) => {
    const { colors, isDark } = useAppTheme();
    const { formatAmount, currencySymbol } = useCurrency();
    const activeAccent = accentColor || colors.primary;
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const [inputResetKey, setInputResetKey] = useState(0);

    const parsedAllocations = useMemo(
        () => parseSplitAmountsToAllocations(splitAmounts),
        [splitAmounts]
    );
    const validation = useMemo(
        () => validateAllocations(targetAmount, parsedAllocations),
        [targetAmount, parsedAllocations]
    );

    const canSplit = accounts.length >= 2 && targetAmount > 0.005;

    const handleToggle = () => {
        if (disabled) return;
        const next = !isSplitMode;
        if (next) {
            const hasAny = parsedAllocations.length > 0;
            if (!hasAny) {
                const defaultAccId =
                    selectedAccountId && accounts.some((a) => a.id === selectedAccountId)
                        ? selectedAccountId
                        : accounts[0]?.id;
                const seeded: Record<number, string> = {};
                if (defaultAccId) {
                    seeded[defaultAccId] = roundMoney(targetAmount).toFixed(2);
                }
                onChangeSplitAmounts(seeded);
            }
            setInputResetKey((k) => k + 1);
        }
        onToggleSplitMode(next);
    };

    const handleFillRemaining = (accountId: number) => {
        if (disabled) return;
        const targetMinor = toMinorUnits(Math.max(0, targetAmount));
        let otherMinor = 0;
        for (const [idStr, raw] of Object.entries(splitAmounts)) {
            if (Number(idStr) === accountId) continue;
            const parsed = parseFloat(String(raw || '').replace(/,/g, '').trim());
            if (Number.isFinite(parsed) && parsed > 0) {
                otherMinor += toMinorUnits(parsed);
            }
        }
        const fillMinor = Math.max(0, targetMinor - otherMinor);
        onChangeSplitAmounts({
            ...splitAmounts,
            [accountId]: fillMinor > 0 ? fromMinorUnits(fillMinor).toFixed(2) : '',
        });
        setInputResetKey((k) => k + 1);
    };

    return (
        <View>
            <View style={styles.headerRow}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>
                {canSplit && (
                    <TouchableOpacity
                        testID={`${testIDPrefix}-split-toggle`}
                        activeOpacity={0.8}
                        disabled={disabled}
                        onPress={handleToggle}
                        style={[
                            styles.splitToggleChip,
                            {
                                borderColor: isSplitMode ? activeAccent : colors.border,
                                backgroundColor: isSplitMode
                                    ? (isDark ? 'rgba(99, 102, 241, 0.2)' : '#eef2ff')
                                    : (isDark ? '#272732' : '#ffffff'),
                            },
                        ]}
                    >
                        <MaterialCommunityIcons
                            name={isSplitMode ? 'account-arrow-left' : 'call-split'}
                            size={13}
                            color={isSplitMode ? activeAccent : colors.textSecondary}
                        />
                        <Text
                            style={[
                                styles.splitToggleText,
                                { color: isSplitMode ? activeAccent : colors.text },
                            ]}
                        >
                            {isSplitMode ? 'Single account' : 'Split across accounts'}
                        </Text>
                    </TouchableOpacity>
                )}
            </View>

            {!isSplitMode || !canSplit ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 2 }}>
                        {accounts.map((acc) => {
                            const isSelected = selectedAccountId === acc.id;
                            return (
                                <TouchableOpacity
                                    key={acc.id}
                                    testID={`${testIDPrefix}-pill-${acc.id}`}
                                    disabled={disabled}
                                    onPress={() => onSelectAccountId(acc.id)}
                                    style={[
                                        styles.accPill,
                                        isSelected && {
                                            backgroundColor: activeAccent,
                                            borderColor: activeAccent,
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
                                        size={14}
                                        color={isSelected ? '#ffffff' : activeAccent}
                                    />
                                    <Text
                                        style={[
                                            styles.accPillText,
                                            { color: isSelected ? '#ffffff' : colors.text },
                                            isSelected && { fontWeight: '800' },
                                        ]}
                                    >
                                        {acc.name} ({formatAmount(acc.balance)})
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </ScrollView>
            ) : (
                <View style={styles.splitContainer}>
                    {accounts.map((acc) => {
                        const rawVal = splitAmounts[acc.id] ?? '';
                        const parsed = parseFloat(String(rawVal || '').replace(/,/g, '').trim());
                        const hasPositive = Number.isFinite(parsed) && parsed > 0;
                        return (
                            <View
                                key={acc.id}
                                style={[
                                    styles.splitRow,
                                    {
                                        borderColor: hasPositive ? activeAccent : colors.border,
                                        backgroundColor: isDark ? '#1e1e2a' : '#ffffff',
                                    },
                                ]}
                            >
                                <View style={{ flex: 1, paddingRight: 8 }}>
                                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                                        {acc.name}
                                    </Text>
                                    <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                        Bal: {formatAmount(acc.balance)}
                                    </Text>
                                </View>
                                <TouchableOpacity
                                    testID={`${testIDPrefix}-fill-${acc.id}`}
                                    disabled={disabled}
                                    onPress={() => handleFillRemaining(acc.id)}
                                    style={[
                                        styles.fillBtn,
                                        {
                                            backgroundColor: isDark ? '#27273a' : '#eef2ff',
                                        },
                                    ]}
                                >
                                    <Text style={{ fontSize: 10.5, fontWeight: '800', color: activeAccent }}>
                                        Fill
                                    </Text>
                                </TouchableOpacity>
                                <View style={[styles.amountInputWrap, { borderColor: colors.border }]}>
                                    <Text style={{ fontSize: 12, color: colors.textSecondary, fontWeight: '700' }}>
                                        {currencySymbol}
                                    </Text>
                                    <TextInput
                                        key={`${testIDPrefix}-inp-${acc.id}-${inputResetKey}`}
                                        testID={`${testIDPrefix}-amount-${acc.id}`}
                                        style={[styles.amountInput, { color: colors.text }]}
                                        keyboardType="numeric"
                                        placeholder="0.00"
                                        placeholderTextColor={colors.textMuted}
                                        defaultValue={rawVal}
                                        editable={!disabled}
                                        onChangeText={(txt) =>
                                            onChangeSplitAmounts({
                                                ...splitAmounts,
                                                [acc.id]: txt,
                                            })
                                        }
                                        autoCorrect={false}
                                        spellCheck={false}
                                    />
                                </View>
                            </View>
                        );
                    })}

                    <View
                        testID={`${testIDPrefix}-status`}
                        style={[
                            styles.statusBox,
                            {
                                backgroundColor: validation.valid
                                    ? (isDark ? 'rgba(16, 185, 129, 0.14)' : '#ecfdf5')
                                    : validation.remaining > 0
                                        ? (isDark ? 'rgba(245, 158, 11, 0.14)' : '#fffbeb')
                                        : (isDark ? 'rgba(239, 68, 68, 0.14)' : '#fef2f2'),
                            },
                        ]}
                    >
                        <Text
                            style={{
                                fontSize: 11.5,
                                fontWeight: '700',
                                color: validation.valid
                                    ? (isDark ? '#6ee7b7' : '#065f46')
                                    : validation.remaining > 0
                                        ? (isDark ? '#fcd34d' : '#92400e')
                                        : colors.error,
                            }}
                        >
                            {validation.valid
                                ? `✓ Allocated ${formatAmount(validation.totalAllocated)} / ${formatAmount(targetAmount)}`
                                : validation.remaining > 0
                                    ? `Remaining: ${formatAmount(validation.remaining)} to allocate (of ${formatAmount(targetAmount)})`
                                    : `Over-allocated by ${formatAmount(Math.abs(validation.remaining))}`}
                        </Text>
                    </View>
                </View>
            )}
        </View>
    );
};

const createStyles = (colors: AppColors, isDark: boolean) =>
    StyleSheet.create({
        headerRow: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
            gap: 8,
        },
        label: {
            fontSize: 11,
            fontWeight: '800',
            letterSpacing: 0.5,
        },
        splitToggleChip: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 9,
            paddingVertical: 4,
            borderRadius: 999,
            borderWidth: 1,
        },
        splitToggleText: {
            fontSize: 10.5,
            fontWeight: '700',
        },
        accPill: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 5,
            paddingHorizontal: 12,
            paddingVertical: 7,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: isDark ? '#272732' : '#ffffff',
        },
        accPillText: {
            fontSize: 12,
            fontWeight: '600',
        },
        splitContainer: {
            gap: 8,
        },
        splitRow: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 10,
            paddingVertical: 8,
            borderRadius: 11,
            borderWidth: 1,
            gap: 8,
        },
        fillBtn: {
            paddingHorizontal: 8,
            paddingVertical: 5,
            borderRadius: 8,
        },
        amountInputWrap: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 3,
            borderWidth: 1,
            borderRadius: 9,
            paddingHorizontal: 8,
            minWidth: 92,
            height: 36,
        },
        amountInput: {
            flex: 1,
            fontSize: 13,
            fontWeight: '800',
            paddingVertical: 0,
            textAlign: 'right',
        },
        statusBox: {
            paddingHorizontal: 10,
            paddingVertical: 7,
            borderRadius: 9,
        },
    });
