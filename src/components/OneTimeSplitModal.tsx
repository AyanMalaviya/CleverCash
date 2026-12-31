// src/components/OneTimeSplitModal.tsx
import React, { useMemo, useState } from 'react';
import {
    Modal,
    ScrollView,
    Share,
    StyleSheet,
    TouchableOpacity,
    View,
    useWindowDimensions,
} from 'react-native';
import { Button, IconButton, Text } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Account } from '../types/database';
import { OneTimeSplitSettlement } from '../database/services';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { KeyboardModalContainer } from './ui';
import { UpiQrDisplayModal } from './UpiQrDisplayModal';
import { toMinorUnits, fromMinorUnits } from '../utils/moneyMath';

export interface OneTimeSplitFriendDraft {
    id: string;
    name: string;
    amount: number;
    existingIouAccountId?: number | null;
}

export interface OneTimeSplitResolution {
    id: string;
    name: string;
    amount: number;
    existingIouAccountId?: number | null;
    settlement: OneTimeSplitSettlement;
    receivedAccountId: number | null;
}

export interface OneTimeSplitModalProps {
    visible: boolean;
    title: string;
    totalAmount: number;
    yourShare: number;
    sourceAccount: Account | null;
    realAccounts: Account[];
    friends: OneTimeSplitFriendDraft[];
    categoryName?: string | null;
    userUpiId: string;
    onSaveUpiId?: (newUpiId: string) => Promise<void> | void;
    isSaving?: boolean;
    onClose: () => void;
    onConfirm: (resolutions: OneTimeSplitResolution[]) => void | Promise<void>;
}

export const OneTimeSplitModal: React.FC<OneTimeSplitModalProps> = ({
    visible,
    title,
    totalAmount,
    yourShare,
    sourceAccount,
    realAccounts,
    friends,
    categoryName,
    userUpiId,
    onSaveUpiId,
    isSaving = false,
    onClose,
    onConfirm,
}) => {
    const { colors, isDark } = useAppTheme();
    const { formatAmount, currencySymbol } = useCurrency();
    const { height: windowHeight } = useWindowDimensions();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const openSig = visible
        ? `${sourceAccount?.id ?? 0}|${friends.map((f) => `${f.id}:${f.amount}`).join(',')}`
        : 'closed';

    const [prevOpenSig, setPrevOpenSig] = useState('closed');
    const [settlementMap, setSettlementMap] = useState<Record<string, OneTimeSplitSettlement>>({});
    const [receivedAccMap, setReceivedAccMap] = useState<Record<string, number>>({});
    const [qrTarget, setQrTarget] = useState<{ name: string; amount: number } | null>(null);
    const [savedUpiLocal, setSavedUpiLocal] = useState<string>(userUpiId || '');
    const [prevUpiProp, setPrevUpiProp] = useState<string>(userUpiId || '');

    if (prevUpiProp !== (userUpiId || '')) {
        setPrevUpiProp(userUpiId || '');
        setSavedUpiLocal(userUpiId || '');
    }

    if (prevOpenSig !== openSig) {
        setPrevOpenSig(openSig);
        if (visible) {
            const defaultReceivedId = sourceAccount?.id ?? realAccounts[0]?.id ?? 0;
            const nextSettlements: Record<string, OneTimeSplitSettlement> = {};
            const nextReceived: Record<string, number> = {};
            for (const f of friends) {
                nextSettlements[f.id] = 'IOU';
                nextReceived[f.id] = defaultReceivedId;
            }
            setSettlementMap(nextSettlements);
            setReceivedAccMap(nextReceived);
            setQrTarget(null);
        }
    }

    const summary = useMemo(() => {
        let iouCount = 0;
        let iouMinor = 0;
        let paidNowCount = 0;
        let paidNowMinor = 0;
        let paidNowOtherCount = 0;

        for (const f of friends) {
            const mode = settlementMap[f.id] || 'IOU';
            const minor = toMinorUnits(f.amount);
            if (mode === 'IOU') {
                iouCount += 1;
                iouMinor += minor;
            } else {
                paidNowCount += 1;
                paidNowMinor += minor;
                const recId = receivedAccMap[f.id] ?? sourceAccount?.id ?? null;
                if (recId && sourceAccount?.id && recId !== sourceAccount.id) {
                    paidNowOtherCount += 1;
                }
            }
        }

        return {
            iouCount,
            iouTotal: fromMinorUnits(iouMinor),
            paidNowCount,
            paidNowTotal: fromMinorUnits(paidNowMinor),
            paidNowOtherCount,
            friendsTotal: fromMinorUnits(iouMinor + paidNowMinor),
        };
    }, [friends, settlementMap, receivedAccMap, sourceAccount]);

    const handleShareSummary = async () => {
        const lines: string[] = [
            `Split Bill: ${title.trim() || 'Shared Expense'}`,
            `Total: ${formatAmount(totalAmount)}${sourceAccount ? ` (paid by me via ${sourceAccount.name})` : ''}`,
        ];
        if (yourShare > 0) {
            lines.push(`• Me: ${formatAmount(yourShare)}`);
        }
        for (const f of friends) {
            const mode = settlementMap[f.id] || 'IOU';
            lines.push(`• ${f.name}: ${formatAmount(f.amount)}${mode === 'PAID_NOW' ? ' (Paid)' : ' (Pending)'}`);
        }
        const activeUpi = savedUpiLocal.trim();
        if (activeUpi) {
            lines.push('', `Pay via UPI: ${activeUpi}`);
        }
        try {
            await Share.share({
                title: `Split Bill: ${title.trim() || 'Expense'}`,
                message: lines.join('\n'),
            });
        } catch {
            // User cancelled share sheet
        }
    };

    const handleConfirm = () => {
        const defaultReceivedId = sourceAccount?.id ?? realAccounts[0]?.id ?? null;
        const resolutions: OneTimeSplitResolution[] = friends.map((f) => {
            const settlement = settlementMap[f.id] || 'IOU';
            return {
                id: f.id,
                name: f.name,
                amount: f.amount,
                existingIouAccountId: f.existingIouAccountId ?? null,
                settlement,
                receivedAccountId: settlement === 'PAID_NOW' ? (receivedAccMap[f.id] ?? defaultReceivedId) : null,
            };
        });
        onConfirm(resolutions);
    };

    const handleSaveUpi = async (newUpi: string) => {
        const cleaned = newUpi.trim();
        setSavedUpiLocal(cleaned);
        if (onSaveUpiId) {
            await onSaveUpiId(cleaned);
        }
    };

    const primaryLabel = summary.iouCount > 0
        ? `Settle Later & Save (${summary.iouCount} IOU)`
        : 'Save Split to Ledger';

    return (
        <>
            <Modal
                visible={visible && !qrTarget}
                transparent
                animationType="fade"
                onRequestClose={() => {
                    if (!isSaving) onClose();
                }}
            >
                <View style={styles.overlay}>
                    <KeyboardModalContainer
                        active={visible && !qrTarget}
                        style={{ width: '100%', alignItems: 'center', justifyContent: 'center' }}
                    >
                        <View
                            style={[
                                styles.card,
                                { maxHeight: Math.min(windowHeight * 0.9, 760) },
                            ]}
                        >
                            {/* Header */}
                            <View style={styles.header}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.headerTitle}>Split & Collect</Text>
                                    <Text style={styles.headerSubtitle} numberOfLines={1}>
                                        {title.trim() || 'Shared Expense'}
                                        {categoryName ? ` • ${categoryName}` : ''}
                                    </Text>
                                </View>
                                <IconButton
                                    icon="close"
                                    size={22}
                                    iconColor={colors.textSecondary}
                                    onPress={onClose}
                                    disabled={isSaving}
                                />
                            </View>

                            <ScrollView
                                style={{ width: '100%' }}
                                contentContainerStyle={{ paddingBottom: 12, gap: 12 }}
                                showsVerticalScrollIndicator={false}
                                keyboardShouldPersistTaps="handled"
                            >
                                {/* Bill Summary */}
                                <View style={styles.summaryBox}>
                                    <View style={styles.summaryRow}>
                                        <View>
                                            <Text style={styles.summaryLabel}>TOTAL BILL</Text>
                                            <Text style={styles.summaryTotal}>{formatAmount(totalAmount)}</Text>
                                        </View>
                                        <View style={{ alignItems: 'flex-end' }}>
                                            <Text style={styles.summaryLabel}>PAID FROM</Text>
                                            <Text style={styles.summaryAccount}>{sourceAccount?.name || 'Account'}</Text>
                                        </View>
                                    </View>
                                    <View style={styles.summaryDivider} />
                                    <View style={styles.summaryMetrics}>
                                        <View style={styles.metricPill}>
                                            <Text style={styles.metricLabel}>Your expense</Text>
                                            <Text style={[styles.metricValue, { color: yourShare > 0 ? colors.error : colors.textSecondary }]}>
                                                {formatAmount(yourShare)}
                                            </Text>
                                        </View>
                                        <View style={styles.metricPill}>
                                            <Text style={styles.metricLabel}>Friends share</Text>
                                            <Text style={[styles.metricValue, { color: '#6366f1' }]}>
                                                {formatAmount(summary.friendsTotal)}
                                            </Text>
                                        </View>
                                    </View>
                                </View>

                                {/* Friend Cards */}
                                {friends.map((friend) => {
                                    const mode = settlementMap[friend.id] || 'IOU';
                                    const isPaidNow = mode === 'PAID_NOW';
                                    const selectedReceivedId = receivedAccMap[friend.id] ?? sourceAccount?.id ?? realAccounts[0]?.id ?? null;

                                    return (
                                        <View key={friend.id} style={styles.friendCard} testID={`one-time-split-friend-${friend.id}`}>
                                            <View style={styles.friendTopRow}>
                                                <View style={{ flex: 1 }}>
                                                    <View style={styles.friendNameRow}>
                                                        <Text style={styles.friendName} numberOfLines={1}>
                                                            {friend.name}
                                                        </Text>
                                                        <View
                                                            style={[
                                                                styles.iouTag,
                                                                {
                                                                    backgroundColor: isPaidNow
                                                                        ? (isDark ? 'rgba(16,185,129,0.2)' : '#dcfce7')
                                                                        : (isDark ? 'rgba(99,102,241,0.2)' : '#eef2ff'),
                                                                },
                                                            ]}
                                                        >
                                                            <Text
                                                                style={{
                                                                    fontSize: 10,
                                                                    fontWeight: '700',
                                                                    color: isPaidNow ? '#10b981' : '#6366f1',
                                                                }}
                                                            >
                                                                {isPaidNow
                                                                    ? 'Paid Now'
                                                                    : friend.existingIouAccountId
                                                                    ? 'Existing IOU'
                                                                    : 'New IOU'}
                                                            </Text>
                                                        </View>
                                                    </View>
                                                    <Text style={styles.friendAmount}>{formatAmount(friend.amount)}</Text>
                                                </View>

                                                <TouchableOpacity
                                                    testID={`one-time-split-qr-${friend.id}`}
                                                    activeOpacity={0.8}
                                                    onPress={() => setQrTarget({ name: friend.name, amount: friend.amount })}
                                                    style={styles.qrBtn}
                                                >
                                                    <MaterialCommunityIcons name="qrcode" size={16} color={colors.primary} />
                                                    <Text style={styles.qrBtnText}>Show QR</Text>
                                                </TouchableOpacity>
                                            </View>

                                            {/* Settle Later (IOU) vs Paid Now */}
                                            <View style={styles.toggleRow}>
                                                <TouchableOpacity
                                                    testID={`one-time-split-iou-${friend.id}`}
                                                    activeOpacity={0.8}
                                                    disabled={isSaving}
                                                    onPress={() => setSettlementMap((prev) => ({ ...prev, [friend.id]: 'IOU' }))}
                                                    style={[
                                                        styles.modePill,
                                                        !isPaidNow && styles.modePillIouActive,
                                                    ]}
                                                >
                                                    <MaterialCommunityIcons
                                                        name="handshake-outline"
                                                        size={14}
                                                        color={!isPaidNow ? '#ffffff' : colors.textSecondary}
                                                    />
                                                    <Text style={[styles.modePillText, !isPaidNow && { color: '#ffffff' }]}>
                                                        Settle Later (IOU)
                                                    </Text>
                                                </TouchableOpacity>

                                                <TouchableOpacity
                                                    testID={`one-time-split-paid-${friend.id}`}
                                                    activeOpacity={0.8}
                                                    disabled={isSaving}
                                                    onPress={() => setSettlementMap((prev) => ({ ...prev, [friend.id]: 'PAID_NOW' }))}
                                                    style={[
                                                        styles.modePill,
                                                        isPaidNow && styles.modePillPaidActive,
                                                    ]}
                                                >
                                                    <MaterialCommunityIcons
                                                        name="check-circle-outline"
                                                        size={14}
                                                        color={isPaidNow ? '#ffffff' : colors.textSecondary}
                                                    />
                                                    <Text style={[styles.modePillText, isPaidNow && { color: '#ffffff' }]}>
                                                        Paid Now
                                                    </Text>
                                                </TouchableOpacity>
                                            </View>

                                            {/* Receiving account picker for Paid Now */}
                                            {isPaidNow && realAccounts.length > 0 && (
                                                <View style={styles.receivedBox}>
                                                    <Text style={styles.receivedLabel}>Received into:</Text>
                                                    <ScrollView
                                                        horizontal
                                                        showsHorizontalScrollIndicator={false}
                                                        contentContainerStyle={{ gap: 6 }}
                                                    >
                                                        {realAccounts.map((acc) => {
                                                            const isSelected = selectedReceivedId === acc.id;
                                                            return (
                                                                <TouchableOpacity
                                                                    key={acc.id}
                                                                    testID={`one-time-split-rec-${friend.id}-${acc.id}`}
                                                                    activeOpacity={0.8}
                                                                    disabled={isSaving}
                                                                    onPress={() =>
                                                                        setReceivedAccMap((prev) => ({
                                                                            ...prev,
                                                                            [friend.id]: acc.id,
                                                                        }))
                                                                    }
                                                                    style={[
                                                                        styles.accChip,
                                                                        isSelected && styles.accChipActive,
                                                                    ]}
                                                                >
                                                                    <Text
                                                                        style={[
                                                                            styles.accChipText,
                                                                            isSelected && { color: '#ffffff', fontWeight: '700' },
                                                                        ]}
                                                                    >
                                                                        {acc.name}
                                                                    </Text>
                                                                </TouchableOpacity>
                                                            );
                                                        })}
                                                    </ScrollView>
                                                    <Text style={styles.receivedHint}>
                                                        {selectedReceivedId === sourceAccount?.id
                                                            ? `Same account as paid from — only your net share is deducted.`
                                                            : `Recorded as a transfer from ${sourceAccount?.name || 'source'} into your receiving account (no fake income).`}
                                                    </Text>
                                                </View>
                                            )}
                                        </View>
                                    );
                                })}

                                {/* Share Summary + Ledger Preview */}
                                <TouchableOpacity
                                    testID="one-time-split-share-btn"
                                    activeOpacity={0.8}
                                    onPress={handleShareSummary}
                                    disabled={isSaving}
                                    style={styles.shareBtn}
                                >
                                    <MaterialCommunityIcons name="share-variant-outline" size={16} color={colors.primary} />
                                    <Text style={styles.shareBtnText}>Share Bill Breakdown</Text>
                                </TouchableOpacity>

                                <View style={styles.ledgerNote}>
                                    <MaterialCommunityIcons name="book-check-outline" size={16} color={colors.primary} />
                                    <Text style={styles.ledgerNoteText}>
                                        Ledger writes: {yourShare > 0 ? `1 Expense (${formatAmount(yourShare)})` : '0 Expenses'}
                                        {summary.iouCount > 0 ? ` • ${summary.iouCount} IOU transfer${summary.iouCount > 1 ? 's' : ''} (${formatAmount(summary.iouTotal)})` : ''}
                                        {summary.paidNowOtherCount > 0 ? ` • ${summary.paidNowOtherCount} repaid transfer${summary.paidNowOtherCount > 1 ? 's' : ''}` : ''}
                                        {summary.paidNowCount - summary.paidNowOtherCount > 0
                                            ? ` • ${summary.paidNowCount - summary.paidNowOtherCount} already netted`
                                            : ''}
                                    </Text>
                                </View>
                            </ScrollView>

                            {/* Actions */}
                            <View style={styles.footer}>
                                <Button
                                    testID="one-time-split-confirm-btn"
                                    mode="contained"
                                    onPress={handleConfirm}
                                    loading={isSaving}
                                    disabled={isSaving || friends.length === 0}
                                    style={[
                                        styles.confirmBtn,
                                        { backgroundColor: summary.iouCount > 0 ? '#6366f1' : '#10b981' },
                                    ]}
                                    textColor="#ffffff"
                                >
                                    {primaryLabel}
                                </Button>
                                <Button
                                    mode="text"
                                    onPress={onClose}
                                    disabled={isSaving}
                                    textColor={colors.textSecondary}
                                    compact
                                >
                                    Back & Edit
                                </Button>
                            </View>
                        </View>
                    </KeyboardModalContainer>
                </View>
            </Modal>

            <UpiQrDisplayModal
                visible={visible && Boolean(qrTarget)}
                onClose={() => setQrTarget(null)}
                upiId={savedUpiLocal}
                amount={qrTarget?.amount ?? 0}
                payeeName="You"
                groupName={
                    qrTarget
                        ? `${title.trim() || 'Split Bill'} (${qrTarget.name})`
                        : title.trim() || 'Split Bill'
                }
                currencySymbol={currencySymbol}
                onSaveUpiId={handleSaveUpi}
            />
        </>
    );
};

const createStyles = (colors: AppColors, isDark: boolean) =>
    StyleSheet.create({
        overlay: {
            flex: 1,
            backgroundColor: 'rgba(0,0,0,0.72)',
            justifyContent: 'center',
            alignItems: 'center',
            padding: 16,
        },
        card: {
            width: '100%',
            maxWidth: 420,
            backgroundColor: isDark ? '#1c1c24' : '#ffffff',
            borderRadius: 24,
            padding: 18,
            elevation: 10,
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.28,
            shadowRadius: 12,
        },
        header: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 10,
        },
        headerTitle: {
            fontSize: 18,
            fontWeight: '800',
            color: colors.text,
        },
        headerSubtitle: {
            fontSize: 12,
            color: colors.textSecondary,
            marginTop: 2,
        },
        summaryBox: {
            backgroundColor: isDark ? '#252532' : '#f8fafc',
            borderRadius: 16,
            padding: 14,
            borderWidth: 1,
            borderColor: isDark ? '#343448' : '#e2e8f0',
        },
        summaryRow: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
        },
        summaryLabel: {
            fontSize: 10,
            fontWeight: '800',
            letterSpacing: 0.8,
            color: colors.textMuted,
        },
        summaryTotal: {
            fontSize: 22,
            fontWeight: '900',
            color: colors.text,
            marginTop: 2,
        },
        summaryAccount: {
            fontSize: 14,
            fontWeight: '700',
            color: colors.text,
            marginTop: 4,
        },
        summaryDivider: {
            height: 1,
            backgroundColor: isDark ? '#343448' : '#e2e8f0',
            marginVertical: 10,
        },
        summaryMetrics: {
            flexDirection: 'row',
            gap: 10,
        },
        metricPill: {
            flex: 1,
            backgroundColor: isDark ? '#1c1c24' : '#ffffff',
            borderRadius: 10,
            paddingVertical: 8,
            paddingHorizontal: 10,
            borderWidth: 1,
            borderColor: isDark ? '#343448' : '#e2e8f0',
        },
        metricLabel: {
            fontSize: 11,
            color: colors.textSecondary,
        },
        metricValue: {
            fontSize: 15,
            fontWeight: '800',
            marginTop: 2,
        },
        friendCard: {
            backgroundColor: isDark ? '#252532' : '#ffffff',
            borderRadius: 14,
            padding: 12,
            borderWidth: 1,
            borderColor: isDark ? '#343448' : '#e2e8f0',
            gap: 10,
        },
        friendTopRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
        },
        friendNameRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            flexWrap: 'wrap',
        },
        friendName: {
            fontSize: 15,
            fontWeight: '800',
            color: colors.text,
        },
        iouTag: {
            paddingHorizontal: 7,
            paddingVertical: 2,
            borderRadius: 8,
        },
        friendAmount: {
            fontSize: 16,
            fontWeight: '900',
            color: colors.text,
            marginTop: 2,
        },
        qrBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 5,
            paddingHorizontal: 10,
            paddingVertical: 8,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.primary,
            backgroundColor: isDark ? 'rgba(99,102,241,0.12)' : '#eef2ff',
        },
        qrBtnText: {
            fontSize: 12,
            fontWeight: '700',
            color: colors.primary,
        },
        toggleRow: {
            flexDirection: 'row',
            gap: 8,
        },
        modePill: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5,
            paddingVertical: 8,
            borderRadius: 10,
            backgroundColor: isDark ? '#1c1c24' : '#f1f5f9',
            borderWidth: 1,
            borderColor: isDark ? '#343448' : '#cbd5e1',
        },
        modePillIouActive: {
            backgroundColor: '#6366f1',
            borderColor: '#6366f1',
        },
        modePillPaidActive: {
            backgroundColor: '#10b981',
            borderColor: '#10b981',
        },
        modePillText: {
            fontSize: 12,
            fontWeight: '700',
            color: colors.textSecondary,
        },
        receivedBox: {
            backgroundColor: isDark ? '#1c1c24' : '#f8fafc',
            borderRadius: 10,
            padding: 10,
            gap: 6,
        },
        receivedLabel: {
            fontSize: 11,
            fontWeight: '700',
            color: colors.textSecondary,
        },
        accChip: {
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 8,
            borderWidth: 1,
            borderColor: isDark ? '#343448' : '#cbd5e1',
            backgroundColor: isDark ? '#252532' : '#ffffff',
        },
        accChipActive: {
            backgroundColor: '#10b981',
            borderColor: '#10b981',
        },
        accChipText: {
            fontSize: 12,
            color: colors.text,
            fontWeight: '600',
        },
        receivedHint: {
            fontSize: 11,
            color: colors.textSecondary,
            lineHeight: 15,
        },
        shareBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingVertical: 10,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.primary,
            backgroundColor: isDark ? 'rgba(99,102,241,0.1)' : '#f5f3ff',
        },
        shareBtnText: {
            fontSize: 13,
            fontWeight: '700',
            color: colors.primary,
        },
        ledgerNote: {
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 8,
            padding: 10,
            borderRadius: 12,
            backgroundColor: isDark ? '#202033' : '#eef2ff',
        },
        ledgerNoteText: {
            flex: 1,
            fontSize: 11,
            lineHeight: 16,
            color: isDark ? '#c7d2fe' : '#3730a3',
            fontWeight: '600',
        },
        footer: {
            width: '100%',
            paddingTop: 10,
            gap: 4,
            borderTopWidth: 1,
            borderTopColor: isDark ? '#343448' : '#e2e8f0',
        },
        confirmBtn: {
            borderRadius: 12,
            paddingVertical: 4,
        },
    });
