// src/components/LocalSplitGroupDetailView.tsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
    View, StyleSheet, ScrollView, TouchableOpacity, Alert,
    Modal, TextInput, Share, Platform, ToastAndroid,
} from 'react-native';
import { Text, FAB, Button, IconButton, Switch, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { formatTxDateTime } from '../utils/dateUtils';
import CategoryIcon from './CategoryIcon';
import { UpiQrDisplayModal } from './UpiQrDisplayModal';
import {
    LocalSplitGroup, LocalSplitMember, LocalSplitExpense,
    LocalMemberBalance, LocalSimplifiedDebt,
    getLocalGroupMembers, getLocalGroupExpenses,
    getLocalGroupById,
    calculateLocalGroupBalances, addLocalExpense,
    deleteLocalExpense, recordLocalSettlement,
    addLocalMember, deleteLocalGroup,
    formatWhatsAppSettlementSummary,
} from '../services/LocalSplitService';
import { getAccounts, getCategories } from '../database/services';
import { Account, Category } from '../types/database';
import { launchUpiPaymentWithApp } from '../services/UpiService';

interface LocalSplitGroupDetailViewProps {
    groupId: number;
    onBack: () => void;
    userUpiId?: string | null;
}

export const LocalSplitGroupDetailView: React.FC<LocalSplitGroupDetailViewProps> = ({
    groupId,
    onBack,
    userUpiId,
}) => {
    const { colors, isDark } = useAppTheme();
    const { formatAmount, currencySymbol } = useCurrency();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    // Data state
    const [loading, setLoading] = useState(true);
    const [group, setGroup] = useState<LocalSplitGroup | null>(null);
    const [members, setMembers] = useState<LocalSplitMember[]>([]);
    const [expenses, setExpenses] = useState<LocalSplitExpense[]>([]);
    const [memberBalances, setMemberBalances] = useState<LocalMemberBalance[]>([]);
    const [simplifiedDebts, setSimplifiedDebts] = useState<LocalSimplifiedDebt[]>([]);
    const [totalSpent, setTotalSpent] = useState(0);
    const [yourBalance, setYourBalance] = useState(0);

    // Active sub-tab: 'expenses' | 'balances' | 'settle'
    const [activeTab, setActiveTab] = useState<'expenses' | 'balances' | 'settle'>('expenses');

    // Modals
    const [showAddExpenseModal, setShowAddExpenseModal] = useState(false);
    const [showAddMemberModal, setShowAddMemberModal] = useState(false);
    const [showSettlementModal, setShowSettlementModal] = useState(false);
    const [qrModalData, setQrModalData] = useState<{
        visible: boolean;
        upiId: string;
        amount: number;
        payeeName: string;
    }>({ visible: false, upiId: '', amount: 0, payeeName: '' });

    // Settlement prefill
    const [settlePayerId, setSettlePayerId] = useState<number | null>(null);
    const [settlePayeeId, setSettlePayeeId] = useState<number | null>(null);
    const [settleAmount, setSettleAmount] = useState<string>('');
    const [settleMethod, setSettleMethod] = useState<'CASH' | 'UPI' | 'OTHER'>('CASH');

    // Personal finance integration accounts & categories
    const [personalAccounts, setPersonalAccounts] = useState<Account[]>([]);
    const [personalCategories, setPersonalCategories] = useState<Category[]>([]);

    // Load group data
    const loadGroupData = useCallback(async () => {
        try {
            const groupInfo = await getLocalGroupById(groupId);
            if (groupInfo) setGroup(groupInfo);

            const membersData = await getLocalGroupMembers(groupId);
            setMembers(membersData);

            const expensesData = await getLocalGroupExpenses(groupId);
            setExpenses(expensesData);

            const calcResult = await calculateLocalGroupBalances(groupId);
            setTotalSpent(calcResult.totalGroupSpent);
            setYourBalance(calcResult.yourBalance);
            setMemberBalances(calcResult.memberBalances);
            setSimplifiedDebts(calcResult.simplifiedDebts);

            const accs = await getAccounts();
            setPersonalAccounts(accs);
            const cats = await getCategories();
            setPersonalCategories(cats);
        } catch (e) {
            console.warn('Failed to load local group data:', e);
        } finally {
            setLoading(false);
        }
    }, [groupId]);

    useEffect(() => {
        let isMounted = true;
        (async () => {
            if (!isMounted) return;
            await loadGroupData();
        })();
        return () => {
            isMounted = false;
        };
    }, [loadGroupData]);

    const youMember = useMemo(() => members.find(m => m.is_you === 1), [members]);

    // Handle Share WhatsApp summary
    const handleShareWhatsApp = async () => {
        try {
            const summaryText = formatWhatsAppSettlementSummary(
                group?.name || 'Group',
                currencySymbol,
                totalSpent,
                simplifiedDebts,
                userUpiId || youMember?.upi_id
            );
            await Share.share({
                title: `${group?.name} Settlement Summary`,
                message: summaryText,
            });
        } catch (e) {
            console.warn('Share error:', e);
        }
    };

    // Fast-settle button press from debt card
    const handleInitiateSettle = (debt: LocalSimplifiedDebt) => {
        setSettlePayerId(debt.fromMemberId);
        setSettlePayeeId(debt.toMemberId);
        setSettleAmount(debt.amount.toString());
        setSettleMethod(debt.toUpiId ? 'UPI' : 'CASH');
        setShowSettlementModal(true);
    };

    // Open QR Code modal
    const handleOpenQrForDebt = (debt: LocalSimplifiedDebt) => {
        const upi = debt.toUpiId || userUpiId || youMember?.upi_id;
        if (!upi) {
            Alert.alert(
                'UPI ID Missing',
                `Please add a UPI ID for ${debt.toMemberName} to show their QR code.`,
                [{ text: 'OK' }]
            );
            return;
        }
        setQrModalData({
            visible: true,
            upiId: upi,
            amount: debt.amount,
            payeeName: debt.toMemberName,
        });
    };

    // Pay via UPI app directly
    const handlePayViaUpiApp = async (debt: LocalSimplifiedDebt) => {
        if (!debt.toUpiId) {
            Alert.alert('No UPI ID', `${debt.toMemberName} does not have a UPI ID saved.`);
            return;
        }
        try {
            await launchUpiPaymentWithApp(debt.toUpiId, debt.toMemberName, debt.amount, `${group?.name} Settlement`);
        } catch (e) {
            console.warn('UPI app launch error:', e);
        }
    };

    // Submit Settlement
    const handleSubmitSettlement = async () => {
        if (!settlePayerId || !settlePayeeId) {
            Alert.alert('Missing Selection', 'Please select who paid and who received.');
            return;
        }
        const amt = parseFloat(settleAmount);
        if (isNaN(amt) || amt <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid amount.');
            return;
        }

        try {
            await recordLocalSettlement(groupId, settlePayerId, settlePayeeId, amt, settleMethod);
            setShowSettlementModal(false);
            if (Platform.OS === 'android') ToastAndroid.show('Settlement recorded! ✅', ToastAndroid.SHORT);
            await loadGroupData();
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to record settlement.');
        }
    };

    // Delete Expense with confirmation
    const handleDeleteExpense = (expense: LocalSplitExpense) => {
        Alert.alert(
            'Delete Expense',
            `Delete "${expense.title}"? Any linked personal transaction will also be removed.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                        await deleteLocalExpense(expense.id);
                        await loadGroupData();
                    },
                },
            ]
        );
    };

    // Delete Entire Group
    const handleDeleteGroup = () => {
        Alert.alert(
            'Delete Group',
            `Are you sure you want to delete this group and all its expenses? This cannot be undone.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete Group',
                    style: 'destructive',
                    onPress: async () => {
                        await deleteLocalGroup(groupId);
                        onBack();
                    },
                },
            ]
        );
    };

    return (
        <View style={styles.container}>
            {/* Top Navigation Bar */}
            <View style={styles.topBar}>
                <IconButton
                    icon="arrow-left"
                    size={24}
                    iconColor={colors.text}
                    onPress={onBack}
                />
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontSize: 24 }}>{group?.emoji || '👥'}</Text>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.topBarTitle} numberOfLines={1}>
                            {group?.name || 'Local Split Group'}
                        </Text>
                        <Text style={styles.topBarSubtitle}>
                            {members.length} friends • Manage for all
                        </Text>
                    </View>
                </View>
                <IconButton
                    icon="share-variant-outline"
                    size={22}
                    iconColor={colors.primary}
                    onPress={handleShareWhatsApp}
                />
                <IconButton
                    icon="delete-outline"
                    size={22}
                    iconColor="#ef4444"
                    onPress={handleDeleteGroup}
                />
            </View>

            {/* Hero Summary Card */}
            <View style={styles.heroCard}>
                <View style={styles.heroRow}>
                    <View>
                        <Text style={styles.heroLabel}>TOTAL GROUP SPENT</Text>
                        <Text style={styles.heroSpentValue}>{formatAmount(totalSpent)}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                        <Text style={styles.heroLabel}>YOUR NET POSITION</Text>
                        {yourBalance > 0.01 ? (
                            <View style={[styles.balancePill, { backgroundColor: isDark ? '#132e22' : '#ecfdf5' }]}>
                                <MaterialCommunityIcons name="arrow-bottom-left" size={14} color="#10b981" />
                                <Text style={[styles.balancePillText, { color: '#10b981' }]}>
                                    +{formatAmount(yourBalance)} to receive
                                </Text>
                            </View>
                        ) : yourBalance < -0.01 ? (
                            <View style={[styles.balancePill, { backgroundColor: isDark ? '#3b1c1c' : '#fef2f2' }]}>
                                <MaterialCommunityIcons name="arrow-top-right" size={14} color="#ef4444" />
                                <Text style={[styles.balancePillText, { color: '#ef4444' }]}>
                                    -{formatAmount(Math.abs(yourBalance))} you owe
                                </Text>
                            </View>
                        ) : (
                            <View style={[styles.balancePill, { backgroundColor: isDark ? '#272732' : '#f1f5f9' }]}>
                                <MaterialCommunityIcons name="check-circle-outline" size={14} color="#94a3b8" />
                                <Text style={[styles.balancePillText, { color: colors.textSecondary }]}>
                                    All settled up
                                </Text>
                            </View>
                        )}
                    </View>
                </View>
            </View>

            {/* Segmented Sub-Tab Switcher */}
            <View style={styles.tabSwitcher}>
                <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setActiveTab('expenses')}
                    style={[styles.tabButton, activeTab === 'expenses' && styles.tabButtonActive]}
                >
                    <MaterialCommunityIcons
                        name="receipt"
                        size={16}
                        color={activeTab === 'expenses' ? colors.primary : colors.textSecondary}
                    />
                    <Text style={[styles.tabButtonText, activeTab === 'expenses' && styles.tabButtonTextActive]}>
                        Expenses ({expenses.length})
                    </Text>
                </TouchableOpacity>

                <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setActiveTab('balances')}
                    style={[styles.tabButton, activeTab === 'balances' && styles.tabButtonActive]}
                >
                    <MaterialCommunityIcons
                        name="scale-balance"
                        size={16}
                        color={activeTab === 'balances' ? colors.primary : colors.textSecondary}
                    />
                    <Text style={[styles.tabButtonText, activeTab === 'balances' && styles.tabButtonTextActive]}>
                        Balances
                    </Text>
                </TouchableOpacity>

                <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setActiveTab('settle')}
                    style={[
                        styles.tabButton,
                        activeTab === 'settle' && styles.tabButtonActive,
                        styles.settleTabHighlight,
                    ]}
                >
                    <MaterialCommunityIcons
                        name="handshake-outline"
                        size={16}
                        color={activeTab === 'settle' ? '#10b981' : '#059669'}
                    />
                    <Text style={[
                        styles.tabButtonText,
                        activeTab === 'settle' ? { color: '#10b981', fontWeight: '800' } : { color: '#059669' },
                    ]}>
                        Show Friends 📱
                    </Text>
                </TouchableOpacity>
            </View>

            {/* TAB CONTENTS */}
            {loading ? (
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                    <ActivityIndicator size="large" color={colors.primary} />
                </View>
            ) : activeTab === 'expenses' ? (
                /* ─── TAB 1: EXPENSES LIST ────────────────────────────── */
                <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                    {expenses.length === 0 ? (
                        <View style={styles.emptyState}>
                            <MaterialCommunityIcons name="receipt-text-outline" size={54} color={colors.border} />
                            <Text style={styles.emptyTitle}>No Expenses Added Yet</Text>
                            <Text style={styles.emptySubtitle}>
                                Tap the + button to add the first bill. You can split equally or by custom amounts.
                            </Text>
                        </View>
                    ) : (
                        expenses.map((exp) => (
                            <View key={exp.id} style={styles.expenseCard}>
                                <View style={styles.expenseHeaderRow}>
                                    <View style={styles.expenseLeft}>
                                        <CategoryIcon icon={exp.category} size={20} color={colors.primary} />
                                        <View style={{ flex: 1, marginLeft: 10 }}>
                                            <Text style={styles.expenseTitle}>{exp.title}</Text>
                                            <Text style={styles.expenseMeta}>
                                                {formatTxDateTime(exp.date)} • Paid by <Text style={{ fontWeight: '700', color: colors.text }}>{exp.paid_by_member_name}</Text>
                                            </Text>
                                        </View>
                                    </View>
                                    <View style={{ alignItems: 'flex-end' }}>
                                        <Text style={styles.expenseAmount}>{formatAmount(exp.amount)}</Text>
                                        {exp.linked_transaction_id ? (
                                            <View style={styles.linkedBadge}>
                                                <MaterialCommunityIcons name="link-variant" size={10} color="#6366f1" />
                                                <Text style={styles.linkedBadgeText}>In Personal</Text>
                                            </View>
                                        ) : null}
                                    </View>
                                    <IconButton
                                        icon="delete-outline"
                                        size={18}
                                        iconColor={colors.textSecondary}
                                        onPress={() => handleDeleteExpense(exp)}
                                        style={{ margin: 0, marginLeft: 4 }}
                                    />
                                </View>

                                {/* Split Breakdown Preview */}
                                {exp.splits && exp.splits.length > 0 ? (
                                    <View style={styles.splitChipsContainer}>
                                        {exp.splits.map((s, idx) => (
                                            <View key={idx} style={styles.splitChip}>
                                                <Text style={styles.splitChipName}>{s.member_name}:</Text>
                                                <Text style={styles.splitChipAmount}>{formatAmount(s.owed_amount)}</Text>
                                            </View>
                                        ))}
                                    </View>
                                ) : null}
                            </View>
                        ))
                    )}
                </ScrollView>
            ) : activeTab === 'balances' ? (
                /* ─── TAB 2: BALANCES LIST ────────────────────────────── */
                <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                    <Text style={styles.sectionHeaderTitle}>MEMBER BALANCES</Text>
                    {memberBalances.map((mb) => (
                        <View key={mb.memberId} style={styles.balanceCard}>
                            <View style={[styles.avatarCircle, { backgroundColor: mb.avatarColor || colors.primary }]}>
                                <Text style={styles.avatarInitial}>{mb.name[0]?.toUpperCase() || '?'}</Text>
                            </View>
                            <View style={{ flex: 1, marginLeft: 12 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                    <Text style={styles.memberName}>{mb.name}</Text>
                                    {mb.isYou ? (
                                        <View style={styles.youBadge}>
                                            <Text style={styles.youBadgeText}>YOU</Text>
                                        </View>
                                    ) : null}
                                </View>
                                <Text style={styles.memberSubText}>
                                    Paid: {formatAmount(mb.totalPaid)} • Consumed: {formatAmount(mb.totalOwed)}
                                </Text>
                            </View>
                            <View style={{ alignItems: 'flex-end' }}>
                                {mb.netBalance > 0.01 ? (
                                    <Text style={[styles.netBalanceText, { color: '#10b981' }]}>
                                        +{formatAmount(mb.netBalance)}
                                    </Text>
                                ) : mb.netBalance < -0.01 ? (
                                    <Text style={[styles.netBalanceText, { color: '#ef4444' }]}>
                                        -{formatAmount(Math.abs(mb.netBalance))}
                                    </Text>
                                ) : (
                                    <Text style={[styles.netBalanceText, { color: colors.textSecondary }]}>
                                        Settled
                                    </Text>
                                )}
                            </View>
                        </View>
                    ))}

                    <Button
                        mode="outlined"
                        icon="account-plus-outline"
                        onPress={() => setShowAddMemberModal(true)}
                        textColor={colors.primary}
                        style={{ marginTop: 16, borderColor: colors.border, borderRadius: 14 }}
                    >
                        Add Another Friend
                    </Button>
                </ScrollView>
            ) : (
                /* ─── TAB 3: SHOW FRIENDS / SETTLE (THE PRESENTATION MODE) ─ */
                <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
                    {/* Across the table Presentation Banner */}
                    <View style={styles.presentationHero}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                            <MaterialCommunityIcons name="cellphone-sound" size={22} color="#10b981" />
                            <Text style={styles.presentationHeroTitle}>Show This Screen to Friends</Text>
                        </View>
                        <Text style={styles.presentationHeroDesc}>
                            High-contrast summary ready to read across the table. Show your UPI QR or tap to settle on the spot.
                        </Text>
                    </View>

                    {simplifiedDebts.length === 0 ? (
                        <View style={[styles.emptyState, { marginTop: 40 }]}>
                            <MaterialCommunityIcons name="check-decagram" size={64} color="#10b981" />
                            <Text style={[styles.emptyTitle, { color: '#10b981' }]}>All Debts Fully Settled! 🎉</Text>
                            <Text style={styles.emptySubtitle}>
                                Everyone has paid their fair share. No pending transactions.
                            </Text>
                        </View>
                    ) : (
                        simplifiedDebts.map((debt, index) => {
                            const isReceiving = debt.toIsYou;
                            const isPaying = debt.fromIsYou;

                            return (
                                <View
                                    key={index}
                                    style={[
                                        styles.debtCard,
                                        isReceiving && styles.debtCardReceiving,
                                        isPaying && styles.debtCardPaying,
                                    ]}
                                >
                                    <View style={styles.debtHeaderRow}>
                                        <View style={{ flex: 1 }}>
                                            <Text style={styles.debtWhoText}>
                                                <Text style={{ fontWeight: '900', color: colors.text }}>
                                                    {debt.fromIsYou ? 'You' : debt.fromMemberName}
                                                </Text>
                                                {' '}pays{' '}
                                                <Text style={{ fontWeight: '900', color: colors.text }}>
                                                    {debt.toIsYou ? 'You' : debt.toMemberName}
                                                </Text>
                                            </Text>
                                            {isReceiving ? (
                                                <Text style={{ fontSize: 11, color: '#10b981', fontWeight: '700', marginTop: 2 }}>
                                                    👇 FRIEND OWES YOU — TAP SHOW QR
                                                </Text>
                                            ) : isPaying ? (
                                                <Text style={{ fontSize: 11, color: '#f59e0b', fontWeight: '700', marginTop: 2 }}>
                                                    YOU OWE THIS AMOUNT
                                                </Text>
                                            ) : null}
                                        </View>
                                        <Text style={[styles.debtAmount, isReceiving && { color: '#10b981' }]}>
                                            {formatAmount(debt.amount)}
                                        </Text>
                                    </View>

                                    {/* Action Buttons for this debt */}
                                    <View style={styles.debtActionsRow}>
                                        {isReceiving ? (
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                onPress={() => handleOpenQrForDebt(debt)}
                                                style={[styles.debtActionButton, { backgroundColor: '#10b981' }]}
                                            >
                                                <MaterialCommunityIcons name="qrcode-scan" size={16} color="#ffffff" />
                                                <Text style={styles.debtActionTextLight}>Show My UPI QR</Text>
                                            </TouchableOpacity>
                                        ) : isPaying && debt.toUpiId ? (
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                onPress={() => handlePayViaUpiApp(debt)}
                                                style={[styles.debtActionButton, { backgroundColor: '#6366f1' }]}
                                            >
                                                <MaterialCommunityIcons name="lightning-bolt" size={16} color="#ffffff" />
                                                <Text style={styles.debtActionTextLight}>Pay via UPI</Text>
                                            </TouchableOpacity>
                                        ) : null}

                                        <TouchableOpacity
                                            activeOpacity={0.8}
                                            onPress={() => handleInitiateSettle(debt)}
                                            style={[styles.debtActionButton, { backgroundColor: isDark ? '#272732' : '#f1f5f9' }]}
                                        >
                                            <MaterialCommunityIcons name="check-circle" size={16} color={colors.text} />
                                            <Text style={[styles.debtActionTextDark, { color: colors.text }]}>
                                                Mark Paid
                                            </Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            );
                        })
                    )}

                    {/* Big Share to WhatsApp Button */}
                    <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={handleShareWhatsApp}
                        style={styles.whatsAppShareBtn}
                    >
                        <MaterialCommunityIcons name="whatsapp" size={24} color="#ffffff" />
                        <Text style={styles.whatsAppShareBtnText}>Share Summary to WhatsApp Group</Text>
                    </TouchableOpacity>
                </ScrollView>
            )}

            {/* Floating Action Button: Add Expense (shown on expenses tab) */}
            {activeTab === 'expenses' ? (
                <FAB
                    icon="plus"
                    label="Add Expense"
                    style={[styles.fab, { backgroundColor: colors.primary }]}
                    color="#ffffff"
                    onPress={() => setShowAddExpenseModal(true)}
                />
            ) : null}

            {/* ─── MODAL 1: ADD EXPENSE ──────────────────────────────── */}
            <AddExpenseModal
                visible={showAddExpenseModal}
                onClose={() => setShowAddExpenseModal(false)}
                groupId={groupId}
                members={members}
                personalAccounts={personalAccounts}
                personalCategories={personalCategories}
                onExpenseAdded={loadGroupData}
            />

            {/* ─── MODAL 2: ADD FRIEND ───────────────────────────────── */}
            <AddMemberModal
                visible={showAddMemberModal}
                onClose={() => setShowAddMemberModal(false)}
                groupId={groupId}
                onMemberAdded={loadGroupData}
            />

            {/* ─── MODAL 3: RECORD SETTLEMENT ────────────────────────── */}
            <Modal
                visible={showSettlementModal}
                transparent
                animationType="slide"
                onRequestClose={() => setShowSettlementModal(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>Record Settlement</Text>
                            <IconButton icon="close" size={20} onPress={() => setShowSettlementModal(false)} />
                        </View>

                        <Text style={styles.inputLabel}>AMOUNT SETTLED</Text>
                        <TextInput
                            style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                            keyboardType="numeric"
                            value={settleAmount}
                            onChangeText={setSettleAmount}
                            placeholder="0.00"
                            placeholderTextColor={colors.textSecondary}
                        />

                        <Text style={styles.inputLabel}>PAYMENT METHOD</Text>
                        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
                            {(['CASH', 'UPI', 'OTHER'] as const).map(m => (
                                <TouchableOpacity
                                    key={m}
                                    activeOpacity={0.8}
                                    onPress={() => setSettleMethod(m)}
                                    style={[
                                        styles.methodPill,
                                        settleMethod === m && { backgroundColor: colors.primary },
                                    ]}
                                >
                                    <Text style={[
                                        styles.methodPillText,
                                        settleMethod === m ? { color: '#ffffff', fontWeight: '800' } : { color: colors.textSecondary },
                                    ]}>
                                        {m}
                                    </Text>
                                </TouchableOpacity>
                            ))}
                        </View>

                        <Button
                            mode="contained"
                            onPress={handleSubmitSettlement}
                            style={{ backgroundColor: colors.primary, borderRadius: 14, marginTop: 8 }}
                        >
                            Confirm Settlement
                        </Button>
                    </View>
                </View>
            </Modal>

            {/* ─── MODAL 4: UPI QR CODE DISPLAY ──────────────────────── */}
            <UpiQrDisplayModal
                visible={qrModalData.visible}
                onClose={() => setQrModalData(prev => ({ ...prev, visible: false }))}
                upiId={qrModalData.upiId}
                amount={qrModalData.amount}
                payeeName={qrModalData.payeeName}
                groupName={group?.name}
                currencySymbol={currencySymbol}
            />
        </View>
    );
};

// ─── SUB-COMPONENT: ADD EXPENSE MODAL ──────────────────────────────
interface AddExpenseModalProps {
    visible: boolean;
    onClose: () => void;
    groupId: number;
    members: LocalSplitMember[];
    personalAccounts: Account[];
    personalCategories: Category[];
    onExpenseAdded: () => void;
}

const EXPENSE_CATEGORIES = [
    'Food & Dining', 'Transport', 'Entertainment', 'Shopping',
    'Groceries', 'Utilities', 'Home & Rent', 'Health & Medical',
    'Gifts & Donations', 'Miscellaneous',
];

const AddExpenseModal: React.FC<AddExpenseModalProps> = ({
    visible,
    onClose,
    groupId,
    members,
    personalAccounts,
    personalCategories,
    onExpenseAdded,
}) => {
    const { colors, isDark } = useAppTheme();
    const { currencySymbol } = useCurrency();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [title, setTitle] = useState('');
    const [amountStr, setAmountStr] = useState('');
    const [category, setCategory] = useState('Food & Dining');
    const [paidByMemberId, setPaidByMemberId] = useState<number>(() => {
        const you = members.find(m => m.is_you === 1);
        return you ? you.id : (members[0]?.id || 0);
    });
    const [splitType, setSplitType] = useState<'EQUAL' | 'EXACT'>('EQUAL');
    const [includedMemberIds, setIncludedMemberIds] = useState<number[]>(() => members.map(m => m.id));
    const [exactAmounts, setExactAmounts] = useState<Record<number, string>>({});

    // Personal finance integration
    const [linkPersonal, setLinkPersonal] = useState(false);
    const [personalAccountId, setPersonalAccountId] = useState<number | null>(personalAccounts[0]?.id || null);
    const [personalLinkMode, setPersonalLinkMode] = useState<'SHARE_ONLY' | 'FULL_AMOUNT'>('SHARE_ONLY');

    const handleToggleMember = (id: number) => {
        if (includedMemberIds.includes(id)) {
            if (includedMemberIds.length > 1) {
                setIncludedMemberIds(includedMemberIds.filter(x => x !== id));
            }
        } else {
            setIncludedMemberIds([...includedMemberIds, id]);
        }
    };

    const handleSave = async () => {
        const total = parseFloat(amountStr);
        if (!title.trim()) {
            Alert.alert('Required', 'Please enter a description for the expense.');
            return;
        }
        if (isNaN(total) || total <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid amount.');
            return;
        }
        if (!paidByMemberId) {
            Alert.alert('Missing Payer', 'Please select who paid for this bill.');
            return;
        }

        let computedSplits: { memberId: number; amount: number }[] = [];

        if (splitType === 'EQUAL') {
            const count = Math.max(includedMemberIds.length, 1);
            const share = Math.round((total / count) * 100) / 100;
            let sumSoFar = 0;

            computedSplits = includedMemberIds.map((mid, idx) => {
                if (idx === count - 1) {
                    return { memberId: mid, amount: Math.round((total - sumSoFar) * 100) / 100 };
                }
                sumSoFar += share;
                return { memberId: mid, amount: share };
            });
        } else {
            // EXACT split
            computedSplits = includedMemberIds.map(mid => ({
                memberId: mid,
                amount: parseFloat(exactAmounts[mid] || '0') || 0,
            }));
            const splitSum = computedSplits.reduce((acc, curr) => acc + curr.amount, 0);
            if (Math.abs(splitSum - total) > 0.1) {
                Alert.alert(
                    'Split Mismatch',
                    `Exact split amounts sum to ${currencySymbol}${splitSum.toFixed(2)}, which does not match total ${currencySymbol}${total.toFixed(2)}.`
                );
                return;
            }
        }

        try {
            await addLocalExpense({
                groupId,
                title: title.trim(),
                amount: total,
                category,
                paidByMemberId,
                splitType,
                splits: computedSplits,
                linkPersonalTransaction: linkPersonal,
                personalAccountId: personalAccountId || undefined,
                personalLinkMode,
            });

            setTitle('');
            setAmountStr('');
            onClose();
            onExpenseAdded();
            if (Platform.OS === 'android') ToastAndroid.show('Expense logged! 💸', ToastAndroid.SHORT);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to save expense.');
        }
    };

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <View style={styles.modalOverlay}>
                <View style={[styles.modalCardLarge, { backgroundColor: colors.card }]}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>Add Group Expense</Text>
                        <IconButton icon="close" size={20} onPress={onClose} />
                    </View>

                    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>
                        {/* Title & Amount */}
                        <Text style={styles.inputLabel}>WHAT WAS IT FOR?</Text>
                        <TextInput
                            style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                            placeholder="e.g. Dinner, Fuel, Hotel Room"
                            placeholderTextColor={colors.textSecondary}
                            value={title}
                            onChangeText={setTitle}
                        />

                        <Text style={styles.inputLabel}>AMOUNT ({currencySymbol})</Text>
                        <TextInput
                            style={[styles.textInput, { color: colors.text, borderColor: colors.border, fontSize: 20, fontWeight: '800' }]}
                            placeholder="0.00"
                            placeholderTextColor={colors.textSecondary}
                            keyboardType="numeric"
                            value={amountStr}
                            onChangeText={setAmountStr}
                        />

                        {/* Category Selector */}
                        <Text style={styles.inputLabel}>CATEGORY</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                {EXPENSE_CATEGORIES.map(cat => (
                                    <TouchableOpacity
                                        key={cat}
                                        onPress={() => setCategory(cat)}
                                        style={[
                                            styles.catPill,
                                            category === cat && { backgroundColor: colors.primary, borderColor: colors.primary },
                                        ]}
                                    >
                                        <Text style={[
                                            styles.catPillText,
                                            category === cat ? { color: '#ffffff', fontWeight: '800' } : { color: colors.text },
                                        ]}>
                                            {cat}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </ScrollView>

                        {/* Paid By Selector */}
                        <Text style={styles.inputLabel}>PAID BY</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                {members.map(m => (
                                    <TouchableOpacity
                                        key={m.id}
                                        onPress={() => setPaidByMemberId(m.id)}
                                        style={[
                                            styles.memberPill,
                                            paidByMemberId === m.id && { backgroundColor: colors.primary, borderColor: colors.primary },
                                        ]}
                                    >
                                        <Text style={[
                                            styles.memberPillText,
                                            paidByMemberId === m.id ? { color: '#ffffff', fontWeight: '800' } : { color: colors.text },
                                        ]}>
                                            {m.name} {m.is_you ? '(You)' : ''}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </ScrollView>

                        {/* Split Type Selector */}
                        <Text style={styles.inputLabel}>SPLIT METHOD</Text>
                        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                            <TouchableOpacity
                                onPress={() => setSplitType('EQUAL')}
                                style={[styles.splitTypeBtn, splitType === 'EQUAL' && { backgroundColor: colors.primary }]}
                            >
                                <Text style={[styles.splitTypeBtnText, splitType === 'EQUAL' ? { color: '#ffffff' } : { color: colors.text }]}>
                                    Split Equally
                                </Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                onPress={() => setSplitType('EXACT')}
                                style={[styles.splitTypeBtn, splitType === 'EXACT' && { backgroundColor: colors.primary }]}
                            >
                                <Text style={[styles.splitTypeBtnText, splitType === 'EXACT' ? { color: '#ffffff' } : { color: colors.text }]}>
                                    Exact Amounts
                                </Text>
                            </TouchableOpacity>
                        </View>

                        {/* Split with Member Checkboxes */}
                        <Text style={styles.inputLabel}>INCLUDED IN BILL</Text>
                        <View style={{ gap: 8, marginBottom: 16 }}>
                            {members.map(m => {
                                const isIncluded = includedMemberIds.includes(m.id);
                                return (
                                    <TouchableOpacity
                                        key={m.id}
                                        onPress={() => handleToggleMember(m.id)}
                                        style={[
                                            styles.includedMemberRow,
                                            isIncluded && { borderColor: colors.primary, backgroundColor: isDark ? '#1a1a2e' : '#f5f3ff' },
                                        ]}
                                    >
                                        <MaterialCommunityIcons
                                            name={isIncluded ? 'checkbox-marked-circle' : 'checkbox-blank-circle-outline'}
                                            size={20}
                                            color={isIncluded ? colors.primary : colors.textSecondary}
                                        />
                                        <Text style={{ flex: 1, fontWeight: '700', color: colors.text }}>
                                            {m.name} {m.is_you ? '(You)' : ''}
                                        </Text>
                                        {splitType === 'EXACT' && isIncluded ? (
                                            <TextInput
                                                style={[styles.exactInput, { color: colors.text, borderColor: colors.border }]}
                                                keyboardType="numeric"
                                                placeholder="0.00"
                                                placeholderTextColor={colors.textSecondary}
                                                value={exactAmounts[m.id] || ''}
                                                onChangeText={(val) => setExactAmounts(prev => ({ ...prev, [m.id]: val }))}
                                            />
                                        ) : null}
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        {/* ─── PERSONAL EXPENSE INTEGRATION ("Manage my own expenses") ─── */}
                        <View style={styles.personalIntegrationCard}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                <View style={{ flex: 1, paddingRight: 12 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                        <MaterialCommunityIcons name="wallet-outline" size={18} color="#6366f1" />
                                        <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
                                            Track in Personal Finances
                                        </Text>
                                    </View>
                                    <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                                        Automatically deduct your share from your personal CleverCash account
                                    </Text>
                                </View>
                                <Switch
                                    value={linkPersonal}
                                    onValueChange={setLinkPersonal}
                                    color={colors.primary}
                                />
                            </View>

                            {linkPersonal ? (
                                <View style={{ marginTop: 12 }}>
                                    <Text style={styles.inputLabel}>PAY FROM ACCOUNT</Text>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                                        <View style={{ flexDirection: 'row', gap: 8 }}>
                                            {personalAccounts.map(acc => (
                                                <TouchableOpacity
                                                    key={acc.id}
                                                    onPress={() => setPersonalAccountId(acc.id)}
                                                    style={[
                                                        styles.accPill,
                                                        personalAccountId === acc.id && { backgroundColor: '#6366f1', borderColor: '#6366f1' },
                                                    ]}
                                                >
                                                    <Text style={[
                                                        styles.accPillText,
                                                        personalAccountId === acc.id ? { color: '#ffffff', fontWeight: '800' } : { color: colors.text },
                                                    ]}>
                                                        {acc.name}
                                                    </Text>
                                                </TouchableOpacity>
                                            ))}
                                        </View>
                                    </ScrollView>

                                    <View style={{ flexDirection: 'row', gap: 8 }}>
                                        <TouchableOpacity
                                            onPress={() => setPersonalLinkMode('SHARE_ONLY')}
                                            style={[
                                                styles.modePill,
                                                personalLinkMode === 'SHARE_ONLY' && { backgroundColor: '#6366f1' },
                                            ]}
                                        >
                                            <Text style={{ fontSize: 11, fontWeight: '700', color: personalLinkMode === 'SHARE_ONLY' ? '#ffffff' : colors.text }}>
                                                Deduct My Share Only
                                            </Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            onPress={() => setPersonalLinkMode('FULL_AMOUNT')}
                                            style={[
                                                styles.modePill,
                                                personalLinkMode === 'FULL_AMOUNT' && { backgroundColor: '#6366f1' },
                                            ]}
                                        >
                                            <Text style={{ fontSize: 11, fontWeight: '700', color: personalLinkMode === 'FULL_AMOUNT' ? '#ffffff' : colors.text }}>
                                                Deduct Full Bill
                                            </Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            ) : null}
                        </View>

                        <Button
                            mode="contained"
                            onPress={handleSave}
                            style={{ backgroundColor: colors.primary, borderRadius: 14, marginTop: 16 }}
                        >
                            Save Expense
                        </Button>
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
};

// ─── SUB-COMPONENT: ADD MEMBER MODAL ──────────────────────────────
interface AddMemberModalProps {
    visible: boolean;
    onClose: () => void;
    groupId: number;
    onMemberAdded: () => void;
}

const AddMemberModal: React.FC<AddMemberModalProps> = ({ visible, onClose, groupId, onMemberAdded }) => {
    const { colors, isDark } = useAppTheme();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const [name, setName] = useState('');
    const [upiId, setUpiId] = useState('');
    const [phone, setPhone] = useState('');

    const handleAdd = async () => {
        if (!name.trim()) {
            Alert.alert('Required', 'Please enter a name for your friend.');
            return;
        }
        try {
            await addLocalMember(groupId, name.trim(), phone.trim() || undefined, upiId.trim() || undefined);
            setName('');
            setUpiId('');
            setPhone('');
            onClose();
            onMemberAdded();
            if (Platform.OS === 'android') ToastAndroid.show('Friend added! 👤', ToastAndroid.SHORT);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to add friend.');
        }
    };

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <View style={styles.modalOverlay}>
                <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
                    <View style={styles.modalHeader}>
                        <Text style={styles.modalTitle}>Add Friend</Text>
                        <IconButton icon="close" size={20} onPress={onClose} />
                    </View>

                    <Text style={styles.inputLabel}>{"FRIEND'S NAME"}</Text>
                    <TextInput
                        style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                        placeholder="e.g. Rahul, Priya, Amit"
                        placeholderTextColor={colors.textSecondary}
                        value={name}
                        onChangeText={setName}
                    />

                    <Text style={styles.inputLabel}>UPI ID (OPTIONAL - FOR QR PAYMENTS)</Text>
                    <TextInput
                        style={[styles.textInput, { color: colors.text, borderColor: colors.border }]}
                        placeholder="e.g. friend@okhdfcbank"
                        placeholderTextColor={colors.textSecondary}
                        value={upiId}
                        onChangeText={setUpiId}
                        autoCapitalize="none"
                    />

                    <Button
                        mode="contained"
                        onPress={handleAdd}
                        style={{ backgroundColor: colors.primary, borderRadius: 14, marginTop: 12 }}
                    >
                        Add to Group
                    </Button>
                </View>
            </View>
        </Modal>
    );
};

// ─── STYLES ────────────────────────────────────────────────────────
const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    topBar: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingTop: 8,
        paddingBottom: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.border,
    },
    topBarTitle: {
        fontSize: 16,
        fontWeight: '900',
        color: colors.text,
    },
    topBarSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
    },
    heroCard: {
        marginHorizontal: 16,
        marginTop: 12,
        backgroundColor: colors.card,
        borderRadius: 20,
        padding: 16,
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
        elevation: 2,
    },
    heroRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    heroLabel: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.8,
        color: colors.textSecondary,
        marginBottom: 2,
    },
    heroSpentValue: {
        fontSize: 24,
        fontWeight: '900',
        color: colors.text,
    },
    balancePill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 12,
    },
    balancePillText: {
        fontSize: 12,
        fontWeight: '800',
    },
    tabSwitcher: {
        flexDirection: 'row',
        marginHorizontal: 16,
        marginTop: 12,
        marginBottom: 8,
        backgroundColor: isDark ? '#1a1a24' : '#f1f5f9',
        borderRadius: 14,
        padding: 4,
        gap: 4,
    },
    tabButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 8,
        borderRadius: 10,
        gap: 5,
    },
    tabButtonActive: {
        backgroundColor: colors.card,
        elevation: 1,
    },
    settleTabHighlight: {
        backgroundColor: isDark ? '#064e3b' : '#ecfdf5',
    },
    tabButtonText: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    tabButtonTextActive: {
        color: colors.primary,
        fontWeight: '900',
    },
    scrollContent: {
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 90,
    },
    emptyState: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 40,
        paddingHorizontal: 24,
    },
    emptyTitle: {
        fontSize: 17,
        fontWeight: '800',
        color: colors.text,
        marginTop: 12,
    },
    emptySubtitle: {
        fontSize: 13,
        color: colors.textSecondary,
        textAlign: 'center',
        marginTop: 6,
        lineHeight: 18,
    },
    expenseCard: {
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 14,
        marginBottom: 10,
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
        elevation: 1,
    },
    expenseHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    expenseLeft: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
    },
    expenseTitle: {
        fontSize: 14,
        fontWeight: '800',
        color: colors.text,
    },
    expenseMeta: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 2,
    },
    expenseAmount: {
        fontSize: 16,
        fontWeight: '900',
        color: colors.text,
    },
    linkedBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        backgroundColor: '#e0e7ff',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 8,
        marginTop: 4,
    },
    linkedBadgeText: {
        fontSize: 9,
        fontWeight: '700',
        color: '#4338ca',
    },
    splitChipsContainer: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        marginTop: 10,
        paddingTop: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.border,
    },
    splitChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: isDark ? '#272732' : '#f8fafc',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    splitChipName: {
        fontSize: 11,
        color: colors.textSecondary,
    },
    splitChipAmount: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.text,
    },
    sectionHeaderTitle: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.8,
        color: colors.textSecondary,
        marginBottom: 8,
        marginTop: 4,
    },
    balanceCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 14,
        marginBottom: 8,
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
    },
    avatarCircle: {
        width: 38,
        height: 38,
        borderRadius: 19,
        alignItems: 'center',
        justifyContent: 'center',
    },
    avatarInitial: {
        fontSize: 16,
        fontWeight: '900',
        color: '#ffffff',
    },
    memberName: {
        fontSize: 14,
        fontWeight: '800',
        color: colors.text,
    },
    youBadge: {
        backgroundColor: colors.primary,
        paddingHorizontal: 6,
        paddingVertical: 1,
        borderRadius: 6,
    },
    youBadgeText: {
        fontSize: 9,
        fontWeight: '800',
        color: '#ffffff',
    },
    memberSubText: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 2,
    },
    netBalanceText: {
        fontSize: 16,
        fontWeight: '900',
    },
    presentationHero: {
        backgroundColor: isDark ? '#064e3b' : '#ecfdf5',
        borderRadius: 18,
        padding: 16,
        marginBottom: 14,
        borderWidth: 1,
        borderColor: isDark ? '#059669' : '#a7f3d0',
    },
    presentationHeroTitle: {
        fontSize: 15,
        fontWeight: '900',
        color: isDark ? '#34d399' : '#065f46',
    },
    presentationHeroDesc: {
        fontSize: 12,
        color: isDark ? '#a7f3d0' : '#047857',
        lineHeight: 17,
    },
    debtCard: {
        backgroundColor: colors.card,
        borderRadius: 20,
        padding: 16,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: colors.border,
        elevation: 2,
    },
    debtCardReceiving: {
        borderColor: '#10b981',
        backgroundColor: isDark ? '#14271f' : '#f0fdf4',
    },
    debtCardPaying: {
        borderColor: '#f59e0b',
        backgroundColor: isDark ? '#291d12' : '#fffbeb',
    },
    debtHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 12,
    },
    debtWhoText: {
        fontSize: 16,
        color: colors.text,
    },
    debtAmount: {
        fontSize: 22,
        fontWeight: '900',
        color: colors.text,
    },
    debtActionsRow: {
        flexDirection: 'row',
        gap: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: colors.border,
        paddingTop: 10,
    },
    debtActionButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 12,
        gap: 6,
    },
    debtActionTextLight: {
        fontSize: 13,
        fontWeight: '800',
        color: '#ffffff',
    },
    debtActionTextDark: {
        fontSize: 13,
        fontWeight: '700',
    },
    whatsAppShareBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#25D366',
        borderRadius: 16,
        paddingVertical: 14,
        marginTop: 12,
        gap: 8,
        elevation: 2,
    },
    whatsAppShareBtnText: {
        fontSize: 14,
        fontWeight: '800',
        color: '#ffffff',
    },
    fab: {
        position: 'absolute',
        bottom: 24,
        right: 24,
        borderRadius: 28,
        elevation: 6,
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.6)',
        justifyContent: 'flex-end',
    },
    modalCard: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        padding: 20,
    },
    modalCardLarge: {
        maxHeight: '90%',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        padding: 20,
    },
    modalHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 12,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '900',
    },
    inputLabel: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.8,
        color: colors.textSecondary,
        marginBottom: 6,
        marginTop: 8,
    },
    textInput: {
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
        fontSize: 14,
        marginBottom: 6,
    },
    catPill: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceVariant,
    },
    catPillText: {
        fontSize: 12,
    },
    memberPill: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceVariant,
    },
    memberPillText: {
        fontSize: 12,
    },
    splitTypeBtn: {
        flex: 1,
        paddingVertical: 8,
        borderRadius: 10,
        alignItems: 'center',
        backgroundColor: colors.surfaceVariant,
    },
    splitTypeBtnText: {
        fontSize: 12,
        fontWeight: '700',
    },
    includedMemberRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        gap: 10,
    },
    exactInput: {
        borderWidth: 1,
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 4,
        width: 80,
        textAlign: 'right',
        fontSize: 13,
        fontWeight: '700',
    },
    personalIntegrationCard: {
        backgroundColor: colors.surfaceVariant,
        borderRadius: 16,
        padding: 14,
        marginTop: 10,
        borderWidth: 1,
        borderColor: colors.border,
    },
    accPill: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
    },
    accPillText: {
        fontSize: 11,
    },
    modePill: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 6,
        borderRadius: 8,
        backgroundColor: colors.card,
    },
    methodPill: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 8,
        borderRadius: 10,
        backgroundColor: colors.surfaceVariant,
    },
    methodPillText: {
        fontSize: 12,
    },
});
