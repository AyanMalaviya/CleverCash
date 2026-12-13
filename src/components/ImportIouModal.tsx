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
import { KeyboardModalContainer, NativeSwitch } from './ui';

export interface ImportIouDebtItem {
    personName: string;
    amount: number;
    direction: 'THEY_OWE_YOU' | 'YOU_OWE_THEM';
}

interface ImportIouModalProps {
    visible: boolean;
    debts: ImportIouDebtItem[];
    personalAccounts: Account[];
    groupName?: string;
    defaultAccountId?: number | null;
    onClose: () => void;
    /** Called with chosen bank/cash account ID (or `null` if user opted for IOU-only without deducting bank). */
    onConfirm: (sourceAccountId: number | null) => Promise<void> | void;
    /** Optional unimported personal share info when inside a LocalSplit group, to surface an optional jump link. */
    unimportedShareHint?: number;
    onOpenExportShare?: () => void;
}

export const ImportIouModal: React.FC<ImportIouModalProps> = ({
    visible,
    debts,
    personalAccounts,
    groupName,
    defaultAccountId,
    onClose,
    onConfirm,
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
    const owedToYouDebts = useMemo(
        () => debts.filter((d) => d.direction === 'THEY_OWE_YOU' && d.amount > 0),
        [debts]
    );
    const totalOwedToYou = useMemo(
        () => Math.round(owedToYouDebts.reduce((sum, d) => sum + d.amount, 0) * 100) / 100,
        [owedToYouDebts]
    );
    const hasReceivable = totalOwedToYou > 0;

    const [deductFromBank, setDeductFromBank] = useState<boolean>(hasReceivable && realAccounts.length > 0);
    const [selectedAccountId, setSelectedAccountId] = useState<number | null>(
        defaultAccountId || realAccounts[0]?.id || null
    );
    const [wasVisible, setWasVisible] = useState<boolean>(visible);
    const [isSubmitting, setIsSubmitting] = useState(false);

    if (visible !== wasVisible) {
        setWasVisible(visible);
        if (visible) {
            setDeductFromBank(hasReceivable && realAccounts.length > 0);
            setSelectedAccountId((prev) => {
                if (prev && realAccounts.some((a) => a.id === prev)) return prev;
                if (defaultAccountId && realAccounts.some((a) => a.id === defaultAccountId)) {
                    return defaultAccountId;
                }
                return realAccounts[0]?.id || null;
            });
        }
    }

    const selectedAccount = useMemo(
        () => realAccounts.find((a) => a.id === selectedAccountId) || realAccounts[0] || null,
        [realAccounts, selectedAccountId]
    );

    const handleConfirmPress = async () => {
        setIsSubmitting(true);
        try {
            const sourceId =
                hasReceivable && deductFromBank && selectedAccount ? selectedAccount.id : null;
            await onConfirm(sourceId);
        } finally {
            setIsSubmitting(false);
        }
    };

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
                                return (
                                    <View
                                        key={`${d.personName}-${idx}`}
                                        style={[
                                            styles.debtRow,
                                            idx < debts.length - 1 && {
                                                borderBottomWidth: StyleSheet.hairlineWidth,
                                                borderBottomColor: colors.border,
                                            },
                                        ]}
                                    >
                                        <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.text }}>
                                            {isCredit ? `${d.personName} owes you` : `You owe ${d.personName}`}
                                        </Text>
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
                                            {deductFromBank && selectedAccount
                                                ? `Transfer ${formatAmount(totalOwedToYou)} from ${selectedAccount.name} to IOU ledger`
                                                : 'Personal bank & cash accounts will NOT be affected (IOU ledger only)'}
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
                                    <View style={{ marginTop: 12 }}>
                                        <Text style={styles.label}>CHOOSE SOURCE ACCOUNT</Text>
                                        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                                {realAccounts.map((acc) => {
                                                    const isSelected = selectedAccount?.id === acc.id;
                                                    return (
                                                        <TouchableOpacity
                                                            key={acc.id}
                                                            onPress={() => setSelectedAccountId(acc.id)}
                                                            style={[
                                                                styles.accPill,
                                                                isSelected && {
                                                                    backgroundColor: colors.primary,
                                                                    borderColor: colors.primary,
                                                                },
                                                            ]}
                                                        >
                                                            <Text
                                                                style={{
                                                                    fontSize: 12,
                                                                    fontWeight: isSelected ? '800' : '600',
                                                                    color: isSelected ? '#ffffff' : colors.text,
                                                                }}
                                                            >
                                                                {acc.name}
                                                            </Text>
                                                        </TouchableOpacity>
                                                    );
                                                })}
                                            </View>
                                        </ScrollView>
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
                            disabled={isSubmitting}
                            style={{ backgroundColor: colors.primary, borderRadius: 14, marginTop: 16 }}
                        >
                            {hasReceivable && deductFromBank && selectedAccount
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
        debtRow: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingVertical: 10,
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
