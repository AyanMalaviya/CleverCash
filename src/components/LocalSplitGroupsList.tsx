// src/components/LocalSplitGroupsList.tsx
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
    View, StyleSheet, ScrollView, TouchableOpacity, Alert,
    Modal, TextInput, Platform, ToastAndroid,
    Share, Pressable, Image, useWindowDimensions,
} from 'react-native';
import { Text, FAB, Button, IconButton, ActivityIndicator, Card } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { KeyboardModalContainer } from './ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import {
    LocalSplitGroup,
    createLocalGroup,
    recordLocalSettlement,
    getLocalSplitDashboardData,
    AggregatedLocalDebtItem,
    updateYourUpiToAllGroups,
} from '../services/LocalSplitService';
import { LocalSplitGroupDetailView } from './LocalSplitGroupDetailView';
import { getUserUpiId } from '../services/AuthService';
import { executeUpiPayment, handleUpiFailureRecovery } from '../services/UpiService';
import { UpiQrDisplayModal } from './UpiQrDisplayModal';
import { useAuth } from '../context/AuthContext';
import { getAccounts, syncGroupBalanceToLocalIou, syncMultipleGroupBalancesToLocalIou } from '../database/services';
import { Account } from '../types/database';
import { getClosedGroupListCardSubtitle } from '../utils/cleverSplitCloseSummary';
import { ImportIouDebtItem, ImportIouModal } from './ImportIouModal';

const POPULAR_EMOJIS = ['🏖️', '🍕', '🏠', '🚗', '✈️', '💼', '🍻', '☕', '🎬', '🧗', '🎉', '⚽', '🍔', '🎁', '🛒', '👥'];

interface LocalSplitGroupsListProps {
    userUpiId?: string | null;
    onOpenProfile?: () => void;
}

export const LocalSplitGroupsList: React.FC<LocalSplitGroupsListProps> = ({ userUpiId, onOpenProfile }) => {
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [loading, setLoading] = useState(true);
    const [groups, setGroups] = useState<LocalSplitGroup[]>([]);
    const [selectedGroupId, setSelectedGroupId] = useState<number | null>(null);
    const [detailInitialTab, setDetailInitialTab] = useState<'expenses' | 'balances' | 'settle'>('expenses');

    // Aggregated debts breakdown state
    const [allAggregatedDebts, setAllAggregatedDebts] = useState<AggregatedLocalDebtItem[]>([]);
    const [personalAccounts, setPersonalAccounts] = useState<Account[]>([]);
    const [importIouModalState, setImportIouModalState] = useState<{
        visible: boolean;
        debts: ImportIouDebtItem[];
        groupName: string;
    }>({ visible: false, debts: [], groupName: 'CleverSplit' });
    const [showDebtBreakdownModal, setShowDebtBreakdownModal] = useState(false);
    const [debtBreakdownType, setDebtBreakdownType] = useState<'owe' | 'owed'>('owe');

    // QR display modal for receiving offline debts
    const [qrModalData, setQrModalData] = useState<{
        visible: boolean;
        upiId: string;
        amount: number;
        payeeName: string;
    }>({
        visible: false,
        upiId: '',
        amount: 0,
        payeeName: '',
    });

    const { user } = useAuth();
    const defaultUserName = useMemo(() => {
        if (user?.displayName && user.displayName.toLowerCase() !== 'you') return user.displayName;
        if (user?.email) return user.email.split('@')[0];
        return '';
    }, [user]);

    // Create Group Modal
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [groupName, setGroupName] = useState('');
    const [selectedEmoji, setSelectedEmoji] = useState('🏖️');
    const [prevDefaultName, setPrevDefaultName] = useState(defaultUserName);
    const [yourName, setYourName] = useState(() => defaultUserName);

    if (defaultUserName !== prevDefaultName) {
        setPrevDefaultName(defaultUserName);
        setYourName(defaultUserName);
    }
    const [upiIdInput, setUpiIdInput] = useState('');
    const [friendInput, setFriendInput] = useState('');
    const [friendInputKey, setFriendInputKey] = useState(0);
    const [friendsList, setFriendsList] = useState<string[]>([]);

    const loadGroups = useCallback(async () => {
        try {
            const [overview, accs] = await Promise.all([
                getLocalSplitDashboardData(),
                getAccounts(),
            ]);
            setGroups(overview.groups);
            setAllAggregatedDebts(overview.debts);
            setPersonalAccounts(accs.filter(a => a.type !== 'IOU'));
        } catch (e) {
            console.warn('Failed to load local split groups:', e);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        let isMounted = true;
        (async () => {
            if (!isMounted) return;
            await loadGroups();
            const saved = await getUserUpiId();
            if (!isMounted) return;
            if (saved) setUpiIdInput(saved);
            else if (userUpiId) setUpiIdInput(userUpiId);
        })();
        return () => {
            isMounted = false;
        };
    }, [loadGroups, userUpiId]);

    // Summary calculations across all local groups
    const summary = useMemo(() => {
        let totalReceivable = 0;
        let totalPayable = 0;
        for (const d of allAggregatedDebts) {
            if (d.direction === 'OWED_TO_YOU') totalReceivable += d.amount;
            else if (d.direction === 'YOU_OWE') totalPayable += d.amount;
        }
        return {
            totalReceivable: Math.round(totalReceivable * 100) / 100,
            totalPayable: Math.round(totalPayable * 100) / 100,
        };
    }, [allAggregatedDebts]);

    const handleAddFriendChip = () => {
        const trimmed = friendInput.trim();
        if (!trimmed) return;
        if (friendsList.some(f => f.toLowerCase() === trimmed.toLowerCase())) {
            Alert.alert('Already Added', `"${trimmed}" is already in the list.`);
            return;
        }
        setFriendsList([...friendsList, trimmed]);
        setFriendInput('');
        setFriendInputKey(k => k + 1);
    };

    const handleRemoveFriendChip = (index: number) => {
        setFriendsList(friendsList.filter((_, i) => i !== index));
    };

    const handleCreateGroup = async () => {
        if (!groupName.trim()) {
            Alert.alert('Required', 'Please enter a name for your group/trip.');
            return;
        }

        const cleanYourName = yourName.trim();
        if (!cleanYourName) {
            Alert.alert('Your Name Required', 'Please enter your name so group members can identify you.');
            return;
        }

        try {
            const newId = await createLocalGroup(
                groupName.trim(),
                selectedEmoji,
                'INR',
                friendsList,
                cleanYourName,
                upiIdInput.trim() || undefined
            );

            setGroupName('');
            setFriendsList([]);
            setFriendInput('');
            setShowCreateModal(false);
            if (Platform.OS === 'android') ToastAndroid.show('Group created! 🎉', ToastAndroid.SHORT);

            await loadGroups();
            setDetailInitialTab('expenses');
            setSelectedGroupId(newId);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to create group.');
        }
    };

    // ─── Actions from Debt Breakdown ──────────────────────────────────
    const handlePayViaUpi = async (item: AggregatedLocalDebtItem) => {
        if (!item.otherUpiId) {
            Alert.alert('No UPI ID', `${item.otherMemberName} does not have a UPI ID saved.`);
            return;
        }
        const note = `${item.groupName} Settlement`;
        try {
            const res = await executeUpiPayment({
                upiId: item.otherUpiId,
                name: item.otherMemberName,
                amount: item.amount,
                note,
            });
            if (!res.launched) {
                Alert.alert('Cannot Open UPI', 'No UPI payment app found. Please ensure Google Pay, PhonePe, Paytm, PayZapp, or BHIM is installed.');
            } else if (res.status === 'FAILURE') {
                await handleUpiFailureRecovery({
                    upiId: item.otherUpiId,
                    payeeName: item.otherMemberName,
                    amount: item.amount,
                    note,
                    alreadyOmittedAmount: Boolean(res.omittedUnsignedAmount),
                });
            } else if (res.omittedUnsignedAmount && item.amount > 0 && Platform.OS === 'android') {
                ToastAndroid.show(
                    `Recipient ready — enter ₹${item.amount.toFixed(2)} in UPI app (safe P2P mode).`,
                    ToastAndroid.LONG
                );
            }
        } catch (e: any) {
            Alert.alert('Payment Error', e.message || 'Failed to open UPI payment app.');
        }
    };

    const handleQuickSettleDebt = (item: AggregatedLocalDebtItem) => {
        const isPaying = item.direction === 'YOU_OWE';
        const title = isPaying ? 'Record Settlement' : 'Record Payment Received';
        const message = isPaying
            ? `Record that you paid ${formatAmount(item.amount)} to ${item.otherMemberName}?`
            : `Did ${item.otherMemberName} pay you ${formatAmount(item.amount)}?`;

        Alert.alert(title, message, [
            { text: 'Cancel', style: 'cancel' },
            {
                text: isPaying ? 'Confirm Paid' : 'Confirm Received',
                onPress: async () => {
                    try {
                        await recordLocalSettlement(
                            item.groupId,
                            item.debt.fromMemberId,
                            item.debt.toMemberId,
                            item.amount,
                            item.otherUpiId ? 'UPI' : 'CASH',
                            'Settled from Offline Debt Breakdown'
                        );
                        await loadGroups();
                        if (Platform.OS === 'android') {
                            ToastAndroid.show(isPaying ? 'Settlement recorded! 💸' : 'Payment received! 🎉', ToastAndroid.SHORT);
                        }
                    } catch (e: any) {
                        Alert.alert('Error', e.message || 'Failed to record settlement.');
                    }
                },
            },
        ]);
    };

    const handleShareWhatsAppReminder = async (item: AggregatedLocalDebtItem) => {
        try {
            const upiToShare = userUpiId || upiIdInput;
            let msg = `*${item.groupName}* — Friendly Payment Reminder\n\n`;
            msg += `Hey ${item.otherMemberName}! Just a friendly settlement reminder from CleverCash.\n`;
            msg += `Your pending share: *${formatAmount(item.amount)}*\n`;
            if (upiToShare) {
                msg += `\nYou can settle via UPI to: *${upiToShare}*\n`;
            }
            msg += `\n_Tracked with CleverCash CleverSplit_ ✨`;

            await Share.share({
                title: `${item.groupName} Reminder`,
                message: msg,
            });
        } catch (e) {
            console.warn('Share reminder error:', e);
        }
    };

    const handleOpenQr = (item: AggregatedLocalDebtItem) => {
        const upi = userUpiId || upiIdInput || '';
        setQrModalData({
            visible: true,
            upiId: upi,
            amount: item.amount,
            payeeName: defaultUserName || 'You',
        });
    };

    const handleOpenGroupFromBreakdown = (groupId: number) => {
        setShowDebtBreakdownModal(false);
        setDetailInitialTab('settle');
        setSelectedGroupId(groupId);
    };

    const handleImportSingleAggregatedDebtToIou = async (item: AggregatedLocalDebtItem) => {
        const direction = item.direction === 'OWED_TO_YOU' ? 'THEY_OWE_YOU' : 'YOU_OWE_THEM';
        if (personalAccounts.length > 0 && direction === 'THEY_OWE_YOU') {
            setImportIouModalState({
                visible: true,
                debts: [{ personName: item.otherMemberName, amount: item.amount, direction }],
                groupName: item.groupName,
            });
            return;
        }

        const directionText = item.direction === 'OWED_TO_YOU' ? `${item.otherMemberName} owes you` : `You owe ${item.otherMemberName}`;

        Alert.alert(
            'Import to IOU Accounts',
            `Import "${directionText} ${formatAmount(item.amount)}" into CleverCash IOU Accounts?\n\nThis will sync ${item.otherMemberName}'s ledger in the main app.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Import to IOU',
                    onPress: async () => {
                        try {
                            const res = await syncGroupBalanceToLocalIou(item.otherMemberName, item.amount, direction, item.groupName);
                            if (res.amountAdded === 0) {
                                if (Platform.OS === 'android') {
                                    ToastAndroid.show(`${item.otherMemberName}'s IOU is already up to date! ✓`, ToastAndroid.SHORT);
                                } else {
                                    Alert.alert('Already Synced', `${item.otherMemberName}'s IOU account in CleverCash is already up to date with this balance.`);
                                }
                            } else {
                                if (Platform.OS === 'android') {
                                    ToastAndroid.show(`Imported to ${item.otherMemberName}'s IOU account! ✅`, ToastAndroid.SHORT);
                                } else {
                                    Alert.alert('Imported to IOU', `${item.otherMemberName}'s IOU account in CleverCash has been updated.`);
                                }
                            }
                            await loadGroups();
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Failed to import debt.');
                        }
                    },
                },
            ]
        );
    };

    const handleImportAllAggregatedDebtsToIou = async (debts: AggregatedLocalDebtItem[]) => {
        if (!debts.length) return;
        const items: ImportIouDebtItem[] = debts.map(d => ({
            personName: d.otherMemberName,
            amount: d.amount,
            direction: d.direction === 'OWED_TO_YOU' ? 'THEY_OWE_YOU' : 'YOU_OWE_THEM',
        }));

        if (personalAccounts.length > 0 && items.some(i => i.direction === 'THEY_OWE_YOU')) {
            setImportIouModalState({
                visible: true,
                debts: items,
                groupName: 'CleverSplit (All Groups)',
            });
            return;
        }

        Alert.alert(
            'Import All to IOU Accounts',
            `Import all ${debts.length} pending debt(s) into CleverCash IOU Accounts?\n\nYour balances with friends will be synced into your personal IOU accounts in the main app.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Import All',
                    onPress: async () => {
                        try {
                            const res = await syncMultipleGroupBalancesToLocalIou(items, 'CleverSplit (All Groups)');
                            Alert.alert(
                                'IOUs Imported',
                                `Successfully imported ${res.length} balance(s) into CleverCash IOU Accounts! 🎉`
                            );
                            await loadGroups();
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Failed to import debts.');
                        }
                    },
                },
            ]
        );
    };

    const handleConfirmImportAggregatedIou = async (sourceAccountId: number | null) => {
        const { debts, groupName: targetGroup } = importIouModalState;
        if (!debts.length) {
            setImportIouModalState(prev => ({ ...prev, visible: false }));
            return;
        }
        try {
            if (debts.length === 1) {
                const d = debts[0];
                const res = await syncGroupBalanceToLocalIou(
                    d.personName,
                    d.amount,
                    d.direction,
                    targetGroup,
                    d.direction === 'THEY_OWE_YOU' ? sourceAccountId : null
                );
                setImportIouModalState(prev => ({ ...prev, visible: false }));
                if (res.amountAdded === 0) {
                    if (Platform.OS === 'android') {
                        ToastAndroid.show(`${d.personName}'s IOU is already up to date! ✓`, ToastAndroid.SHORT);
                    } else {
                        Alert.alert('Already Synced', `${d.personName}'s IOU account in CleverCash is already up to date.`);
                    }
                } else if (Platform.OS === 'android') {
                    ToastAndroid.show(`Imported to ${d.personName}'s IOU account! ✅`, ToastAndroid.SHORT);
                } else {
                    Alert.alert('Imported to IOU', `${d.personName}'s IOU account in CleverCash has been updated.`);
                }
            } else {
                const res = await syncMultipleGroupBalancesToLocalIou(debts, targetGroup, sourceAccountId);
                setImportIouModalState(prev => ({ ...prev, visible: false }));
                Alert.alert(
                    'IOUs Imported',
                    `Successfully imported ${res.length} balance(s) into CleverCash IOU Accounts! 🎉`
                );
            }
            await loadGroups();
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to import debt.');
        }
    };

    // If a group is currently opened, display its full detail view
    if (selectedGroupId) {
        return (
            <LocalSplitGroupDetailView
                groupId={selectedGroupId}
                onBack={() => {
                    setSelectedGroupId(null);
                    setDetailInitialTab('expenses');
                    loadGroups();
                }}
                userUpiId={upiIdInput || userUpiId}
                initialTab={detailInitialTab}
                onOpenProfile={onOpenProfile}
            />
        );
    }

    return (
        <View style={styles.container}>
            {/* Header Section */}
            <View style={styles.header}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <View>
                        <Text style={styles.screenSubtitle}>OFFLINE EXPENSES & SETTLEMENTS</Text>
                        <Text style={styles.headerTitle}>Active Groups</Text>
                    </View>
                    {onOpenProfile && (
                        <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={onOpenProfile}
                            style={styles.userProfilePill}
                        >
                            {user?.photoURL ? (
                                <Image source={{ uri: user.photoURL }} style={styles.userHeaderAvatar} resizeMode="cover" />
                            ) : (
                                <View style={[styles.userHeaderAvatarFallback, { backgroundColor: isDark ? '#6366f1' : colors.primary }]}>
                                    <Text style={styles.userHeaderAvatarInitial}>
                                        {(user?.displayName || user?.email || 'U')[0].toUpperCase()}
                                    </Text>
                                </View>
                            )}
                            <Text style={styles.userHeaderName} numberOfLines={1}>
                                {user?.displayName?.split(' ')[0] || 'Profile'}
                            </Text>
                            <MaterialCommunityIcons name="chevron-down" size={14} color={colors.textSecondary} style={{ marginLeft: 2 }} />
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            {/* Overall Balance Summary Bar (Tap for Breakdown) */}
            {groups.length > 0 ? (
                <View style={styles.overviewBar}>
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => {
                            setDebtBreakdownType('owed');
                            setShowDebtBreakdownModal(true);
                        }}
                        style={styles.overviewCard}
                    >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 }}>
                            <MaterialCommunityIcons name="arrow-bottom-left" size={13} color="#10b981" />
                            <Text style={styles.overviewLabel}>YOU ARE OWED</Text>
                        </View>
                        <Text style={[styles.overviewValue, { color: summary.totalReceivable > 0 ? '#10b981' : colors.text }]}>
                            +{formatAmount(summary.totalReceivable)}
                        </Text>
                        <Text style={styles.breakdownHint}>Tap for breakdown →</Text>
                    </TouchableOpacity>

                    <View style={styles.overviewDivider} />

                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => {
                            setDebtBreakdownType('owe');
                            setShowDebtBreakdownModal(true);
                        }}
                        style={styles.overviewCard}
                    >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 }}>
                            <MaterialCommunityIcons name="arrow-top-right" size={13} color={colors.error} />
                            <Text style={styles.overviewLabel}>YOU OWE</Text>
                        </View>
                        <Text style={[styles.overviewValue, { color: summary.totalPayable > 0 ? colors.error : colors.text }]}>
                            {summary.totalPayable > 0 ? `-${formatAmount(summary.totalPayable)}` : formatAmount(0)}
                        </Text>
                        <Text style={styles.breakdownHint}>Tap for breakdown →</Text>
                    </TouchableOpacity>
                </View>
            ) : null}

            {/* Groups List */}
            {loading ? (
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                    <ActivityIndicator size="large" color={colors.primary} />
                </View>
            ) : groups.length === 0 ? (
                <View style={styles.emptyContainer}>
                    <View style={styles.emptyIconCircle}>
                        <MaterialCommunityIcons name="account-group" size={48} color={colors.primary} />
                    </View>
                    <Text style={styles.emptyTitle}>No Groups Yet</Text>
                    <Text style={styles.emptySubtitle}>Create an offline group to track shared expenses and friend IOU debts.</Text>
                    <Button
                        mode="contained"
                        icon="plus"
                        onPress={() => setShowCreateModal(true)}
                        style={styles.createBtn}
                    >
                        Create Group
                    </Button>
                </View>
            ) : (
                <ScrollView contentContainerStyle={styles.scrollList} showsVerticalScrollIndicator={false}>
                    <Text style={styles.listSectionTitle}>ACTIVE GROUPS ({groups.length})</Text>
                    {groups.map(g => {
                        const net = g.your_net_balance || 0;
                        return (
                            <TouchableOpacity
                                key={g.id}
                                activeOpacity={0.8}
                                onPress={() => setSelectedGroupId(g.id)}
                                style={styles.groupCard}
                            >
                                <View style={styles.groupEmojiCircle}>
                                    <Text style={{ fontSize: 28 }}>{g.emoji || '👥'}</Text>
                                </View>
                                <View style={{ flex: 1, marginLeft: 12 }}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                        <Text style={styles.groupCardTitle}>{g.name}</Text>
                                        {g.is_closed === 1 && (
                                            <MaterialCommunityIcons name="lock-outline" size={14} color="#6366f1" />
                                        )}
                                    </View>
                                    <Text style={styles.groupCardSubtitle}>
                                        {g.is_closed === 1 ? getClosedGroupListCardSubtitle(g) : `${g.member_count} members • Total: ${formatAmount(g.total_spent || 0)}`}
                                    </Text>
                                </View>
                                <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
                                    {g.is_closed === 1 ? (
                                        <View style={[styles.badgePill, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' }]}>
                                            <MaterialCommunityIcons name="check-decagram" size={13} color="#10b981" />
                                            <Text style={[styles.badgePillText, { color: '#10b981' }]}>
                                                Settled ({formatAmount(0)})
                                            </Text>
                                        </View>
                                    ) : net > 0.01 ? (
                                        <View style={[styles.badgePill, { backgroundColor: isDark ? '#132e22' : '#ecfdf5' }]}>
                                            <MaterialCommunityIcons name="arrow-bottom-left" size={13} color="#10b981" />
                                            <Text style={[styles.badgePillText, { color: '#10b981' }]}>
                                                +{formatAmount(net)}
                                            </Text>
                                        </View>
                                    ) : net < -0.01 ? (
                                        <View style={[styles.badgePill, { backgroundColor: isDark ? '#3b1c1c' : '#fef2f2' }]}>
                                            <MaterialCommunityIcons name="arrow-top-right" size={13} color="#ef4444" />
                                            <Text style={[styles.badgePillText, { color: '#ef4444' }]}>
                                                -{formatAmount(Math.abs(net))}
                                            </Text>
                                        </View>
                                    ) : (
                                        <Text style={{ fontSize: 11, color: colors.textSecondary, fontWeight: '700' }}>
                                            Settled
                                        </Text>
                                    )}
                                </View>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>
            )}

            {/* Floating Action Button: Create New Group */}
            <FAB
                icon="plus"
                label="New Group"
                style={[styles.fab, { backgroundColor: colors.fabBg }]}
                color={colors.fabIcon}
                onPress={() => setShowCreateModal(true)}
            />

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── MODAL 1: CREATE GROUP ───────────────────────── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal
                visible={showCreateModal}
                animationType="slide"
                transparent
                onRequestClose={() => setShowCreateModal(false)}
            >
                <KeyboardModalContainer
                    active={showCreateModal}
                    style={styles.modalOverlay}
                >
                    <View style={styles.modalContent}>
                        <View style={styles.modalHeader}>
                            <Text style={styles.modalTitle}>New Offline Split Group</Text>
                            <IconButton icon="close" size={22} onPress={() => setShowCreateModal(false)} />
                        </View>

                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                        >
                            {/* Group Name */}
                            <Text style={styles.fieldLabel}>GROUP / TRIP NAME</Text>
                            <TextInput
                                key={showCreateModal ? 'create-grp-name' : 'create-grp-closed'}
                                style={styles.input}
                                placeholder="e.g. Goa Trip, Flatmates, Dinner"
                                placeholderTextColor={colors.textMuted}
                                defaultValue={groupName}
                                onChangeText={setGroupName}
                                autoCorrect={false}
                                spellCheck={false}
                                autoFocus
                            />

                            {/* Group Icon Emoji */}
                            <Text style={styles.fieldLabel}>CHOOSE GROUP EMOJI</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
                                {POPULAR_EMOJIS.map(emoji => (
                                    <TouchableOpacity
                                        key={emoji}
                                        onPress={() => setSelectedEmoji(emoji)}
                                        style={[
                                            styles.emojiPill,
                                            selectedEmoji === emoji && { borderColor: colors.primary, borderWidth: 2 },
                                        ]}
                                    >
                                        <Text style={{ fontSize: 24 }}>{emoji}</Text>
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>

                            {/* Your Name */}
                            <Text style={styles.fieldLabel}>YOUR DISPLAY NAME</Text>
                            <TextInput
                                key={showCreateModal ? 'create-your-name' : 'create-your-closed'}
                                style={styles.input}
                                placeholder="e.g. You (or your first name)"
                                placeholderTextColor={colors.textMuted}
                                defaultValue={yourName}
                                onChangeText={setYourName}
                                autoCorrect={false}
                                spellCheck={false}
                            />

                            {/* Your UPI ID */}
                            <Text style={styles.fieldLabel}>YOUR UPI ID (OPTIONAL)</Text>
                            <TextInput
                                key={showCreateModal ? 'create-upi-input' : 'create-upi-closed'}
                                style={styles.input}
                                placeholder="e.g. yourname@oksbi for QR settlement"
                                placeholderTextColor={colors.textMuted}
                                defaultValue={upiIdInput}
                                onChangeText={setUpiIdInput}
                                autoCapitalize="none"
                                autoCorrect={false}
                                spellCheck={false}
                            />

                            {/* Add Friends */}
                            <Text style={styles.fieldLabel}>ADD FRIENDS (NAMES)</Text>
                            <View style={styles.friendInputRow}>
                                <TextInput
                                    key={`friend-input-${friendInputKey}`}
                                    style={[styles.input, { flex: 1, marginBottom: 0 }]}
                                    placeholder="Friend's name (e.g. Priya, Rohit)"
                                    placeholderTextColor={colors.textMuted}
                                    defaultValue={friendInput}
                                    onChangeText={setFriendInput}
                                    onSubmitEditing={handleAddFriendChip}
                                    autoCorrect={false}
                                    spellCheck={false}
                                />
                                <TouchableOpacity
                                    activeOpacity={0.8}
                                    onPress={handleAddFriendChip}
                                    style={[styles.addFriendBtn, { backgroundColor: colors.primary }]}
                                >
                                    <MaterialCommunityIcons name="plus" size={20} color="#ffffff" />
                                </TouchableOpacity>
                            </View>

                            {/* Friend Chips */}
                            <View style={styles.chipsWrap}>
                                <View style={styles.chipPermanent}>
                                    <Text style={styles.chipTextPermanent}>{yourName || 'You'}</Text>
                                </View>
                                {friendsList.map((friend, idx) => (
                                    <View key={idx} style={styles.friendChip}>
                                        <Text style={styles.friendChipText}>{friend}</Text>
                                        <TouchableOpacity onPress={() => handleRemoveFriendChip(idx)}>
                                            <MaterialCommunityIcons name="close-circle" size={16} color={colors.textSecondary} />
                                        </TouchableOpacity>
                                    </View>
                                ))}
                            </View>

                            <Button
                                mode="contained"
                                onPress={handleCreateGroup}
                                style={{ backgroundColor: colors.primary, borderRadius: 14, marginTop: 20 }}
                            >
                                Create Group
                            </Button>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── MODAL 2: DEBT BREAKDOWN (YOU OWE / YOU ARE OWED) ── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal
                visible={showDebtBreakdownModal}
                animationType="slide"
                transparent
                onRequestClose={() => setShowDebtBreakdownModal(false)}
            >
                <KeyboardModalContainer
                    active={showDebtBreakdownModal}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => setShowDebtBreakdownModal(false)} />
                    <View style={[styles.bottomSheetTall, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <View style={styles.handleBar} />

                        {/* Breakdown Header */}
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                <View style={{
                                    width: 42,
                                    height: 42,
                                    borderRadius: 21,
                                    backgroundColor: debtBreakdownType === 'owe' ? (isDark ? '#450a0a' : '#ffebee') : (isDark ? '#052e16' : '#ecfdf5'),
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                }}>
                                    <MaterialCommunityIcons
                                        name={debtBreakdownType === 'owe' ? 'arrow-top-right' : 'arrow-bottom-left'}
                                        size={22}
                                        color={debtBreakdownType === 'owe' ? colors.error : colors.success}
                                    />
                                </View>
                                <View>
                                    <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text }}>
                                        {debtBreakdownType === 'owe' ? 'Debts You Owe' : "Money You're Owed"}
                                    </Text>
                                    <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                                        {debtBreakdownType === 'owe'
                                            ? `Total: -${formatAmount(summary.totalPayable)}`
                                            : `Total: +${formatAmount(summary.totalReceivable)}`}
                                    </Text>
                                </View>
                            </View>
                            <TouchableOpacity onPress={() => setShowDebtBreakdownModal(false)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                                <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        {/* Debts List */}
                        <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: Math.min(420, windowHeight * 0.56) }}>
                            {(() => {
                                const targetDirection = debtBreakdownType === 'owe' ? 'YOU_OWE' : 'OWED_TO_YOU';
                                const filteredDebts = allAggregatedDebts.filter(d => d.direction === targetDirection);

                                if (filteredDebts.length === 0) {
                                    return (
                                        <Card style={[styles.emptyExpenseCard, { marginVertical: 20 }]}>
                                            <View style={{ padding: 28, alignItems: 'center' }}>
                                                <View style={[styles.emptyExpenseIconCircle, { backgroundColor: isDark ? '#052e16' : '#ecfdf5' }]}>
                                                    <MaterialCommunityIcons name="check-decagram-outline" size={40} color={colors.success} />
                                                </View>
                                                <Text variant="titleMedium" style={{ fontWeight: '800', color: colors.text, marginBottom: 6, textAlign: 'center' }}>
                                                    {debtBreakdownType === 'owe' ? 'No Outstanding Debts! 🎉' : 'All Settled Up! 🎉'}
                                                </Text>
                                                <Text variant="bodySmall" style={{ textAlign: 'center', color: colors.textSecondary, lineHeight: 18 }}>
                                                    {debtBreakdownType === 'owe'
                                                        ? "You don't owe anyone any money across your offline groups."
                                                        : "No group members owe you any money right now."}
                                                </Text>
                                            </View>
                                        </Card>
                                    );
                                }

                                return (
                                    <View style={{ gap: 10, paddingVertical: 4 }}>
                                        {/* Batch Import Bar */}
                                        <View style={styles.iouQuickSyncBar}>
                                            <View style={{ flex: 1, paddingRight: 8 }}>
                                                <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
                                                    Sync All to CleverCash IOUs
                                                </Text>
                                                <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                                    Import all {filteredDebts.length} balance(s) into your IOU accounts
                                                </Text>
                                            </View>
                                            <TouchableOpacity
                                                style={[styles.quickImportPill, { backgroundColor: debtBreakdownType === 'owe' ? colors.error : '#10b981' }]}
                                                onPress={() => handleImportAllAggregatedDebtsToIou(filteredDebts)}
                                                activeOpacity={0.8}
                                            >
                                                <MaterialCommunityIcons name="account-arrow-right-outline" size={14} color="#ffffff" />
                                                <Text style={{ color: '#ffffff', fontSize: 11, fontWeight: '800' }}>Import All</Text>
                                            </TouchableOpacity>
                                        </View>

                                        {filteredDebts.map((item, idx) => (
                                            <Card key={`${item.groupId}_${item.otherMemberId}_${idx}`} style={styles.debtCard}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                                    <View style={{ flex: 1 }}>
                                                        <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
                                                            {item.otherMemberName}
                                                        </Text>
                                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                                                            <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                                                                {item.groupEmoji} {item.groupName}
                                                            </Text>
                                                            {item.otherUpiId ? (
                                                                <View style={{ backgroundColor: isDark ? '#2e1065' : '#f3e8ff', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                                                                    <Text style={{ fontSize: 10, color: '#9333ea', fontWeight: '700' }}>
                                                                        UPI: {item.otherUpiId}
                                                                    </Text>
                                                                </View>
                                                            ) : null}
                                                        </View>
                                                    </View>

                                                    <Text style={{ fontSize: 18, fontWeight: '900', color: debtBreakdownType === 'owe' ? colors.error : colors.success }}>
                                                        {formatAmount(item.amount)}
                                                    </Text>
                                                </View>

                                                {/* Action Buttons */}
                                                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                                                    {debtBreakdownType === 'owe' ? (
                                                        <>
                                                            {item.otherUpiId ? (
                                                                <TouchableOpacity
                                                                    style={[styles.upiButton, { flex: 1 }]}
                                                                    onPress={() => handlePayViaUpi(item)}
                                                                    activeOpacity={0.8}
                                                                >
                                                                    <MaterialCommunityIcons name="lightning-bolt" size={16} color="#ffffff" />
                                                                    <Text style={styles.upiButtonText}>Pay UPI</Text>
                                                                </TouchableOpacity>
                                                            ) : null}

                                                            <TouchableOpacity
                                                                style={[styles.settleBalanceBtn, { flex: 1, backgroundColor: colors.primary }]}
                                                                onPress={() => handleQuickSettleDebt(item)}
                                                                activeOpacity={0.8}
                                                            >
                                                                <MaterialCommunityIcons name="handshake-outline" size={16} color="#ffffff" />
                                                                <Text style={styles.settleBalanceBtnText}>Mark Paid</Text>
                                                            </TouchableOpacity>

                                                            <TouchableOpacity
                                                                style={[styles.debtSecondaryBtn, { flex: 1 }]}
                                                                onPress={() => handleImportSingleAggregatedDebtToIou(item)}
                                                                activeOpacity={0.8}
                                                            >
                                                                <MaterialCommunityIcons name="account-arrow-right-outline" size={15} color="#ef4444" />
                                                                <Text style={[styles.debtSecondaryBtnText, { color: '#ef4444', fontWeight: '800' }]}>
                                                                    Import IOU
                                                                </Text>
                                                            </TouchableOpacity>

                                                            <TouchableOpacity
                                                                style={styles.debtOpenGroupBtn}
                                                                onPress={() => handleOpenGroupFromBreakdown(item.groupId)}
                                                                activeOpacity={0.7}
                                                            >
                                                                <MaterialCommunityIcons name="arrow-right" size={16} color={colors.textSecondary} />
                                                            </TouchableOpacity>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <TouchableOpacity
                                                                style={[styles.debtSecondaryBtn, { flex: 1 }]}
                                                                onPress={() => handleOpenQr(item)}
                                                                activeOpacity={0.8}
                                                            >
                                                                <MaterialCommunityIcons name="qrcode-scan" size={15} color={colors.primary} />
                                                                <Text style={[styles.debtSecondaryBtnText, { color: colors.primary, fontWeight: '800' }]}>
                                                                    Show QR
                                                                </Text>
                                                            </TouchableOpacity>

                                                            <TouchableOpacity
                                                                style={[styles.debtSecondaryBtn, { flex: 1 }]}
                                                                onPress={() => handleShareWhatsAppReminder(item)}
                                                                activeOpacity={0.8}
                                                            >
                                                                <MaterialCommunityIcons name="whatsapp" size={15} color="#25D366" />
                                                                <Text style={[styles.debtSecondaryBtnText, { color: '#25D366', fontWeight: '800' }]}>
                                                                    Remind
                                                                </Text>
                                                            </TouchableOpacity>

                                                            <TouchableOpacity
                                                                style={[styles.debtSecondaryBtn, { flex: 1 }]}
                                                                onPress={() => handleImportSingleAggregatedDebtToIou(item)}
                                                                activeOpacity={0.8}
                                                            >
                                                                <MaterialCommunityIcons name="account-arrow-right-outline" size={15} color="#10b981" />
                                                                <Text style={[styles.debtSecondaryBtnText, { color: '#10b981', fontWeight: '800' }]}>
                                                                    Import IOU
                                                                </Text>
                                                            </TouchableOpacity>

                                                            <TouchableOpacity
                                                                style={[styles.settleBalanceBtn, { flex: 1, backgroundColor: colors.success }]}
                                                                onPress={() => handleQuickSettleDebt(item)}
                                                                activeOpacity={0.8}
                                                            >
                                                                <MaterialCommunityIcons name="check-circle-outline" size={16} color="#ffffff" />
                                                                <Text style={styles.settleBalanceBtnText}>Received</Text>
                                                            </TouchableOpacity>

                                                            <TouchableOpacity
                                                                style={styles.debtOpenGroupBtn}
                                                                onPress={() => handleOpenGroupFromBreakdown(item.groupId)}
                                                                activeOpacity={0.7}
                                                            >
                                                                <MaterialCommunityIcons name="arrow-right" size={16} color={colors.textSecondary} />
                                                            </TouchableOpacity>
                                                        </>
                                                    )}
                                                </View>
                                            </Card>
                                        ))}
                                    </View>
                                );
                            })()}
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── MODAL 3: UPI QR CODE DISPLAY MODAL ───────────── */}
            {/* ══════════════════════════════════════════════════════ */}
            <UpiQrDisplayModal
                visible={qrModalData.visible}
                upiId={qrModalData.upiId}
                amount={qrModalData.amount}
                payeeName={qrModalData.payeeName}
                onClose={() => setQrModalData(prev => ({ ...prev, visible: false }))}
                onSaveUpiId={async (newUpi) => {
                    await updateYourUpiToAllGroups(newUpi);
                    setUpiIdInput(newUpi);
                }}
                onOpenProfile={onOpenProfile}
            />

            <ImportIouModal
                visible={importIouModalState.visible}
                debts={importIouModalState.debts}
                personalAccounts={personalAccounts}
                groupName={importIouModalState.groupName}
                onClose={() => setImportIouModalState(prev => ({ ...prev, visible: false }))}
                onConfirm={handleConfirmImportAggregatedIou}
            />
        </View>
    );
};

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    header: {
        paddingHorizontal: 16,
        paddingTop: 12,
        paddingBottom: 8,
    },
    screenSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
        fontWeight: '800',
        letterSpacing: 1,
        textTransform: 'uppercase',
        marginBottom: 2,
    },
    headerTitle: {
        fontSize: 22,
        fontWeight: '900',
        color: colors.text,
    },
    overviewBar: {
        flexDirection: 'row',
        marginHorizontal: 16,
        marginTop: 10,
        marginBottom: 10,
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 14,
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
        elevation: 1,
    },
    overviewCard: {
        flex: 1,
        alignItems: 'center',
    },
    overviewLabel: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.8,
        color: colors.textSecondary,
        marginBottom: 2,
    },
    overviewValue: {
        fontSize: 18,
        fontWeight: '900',
    },
    breakdownHint: {
        fontSize: 10,
        fontWeight: '700',
        color: colors.textSecondary,
        marginTop: 3,
    },
    overviewDivider: {
        width: 1,
        backgroundColor: colors.border,
        marginVertical: 4,
    },
    scrollList: {
        paddingHorizontal: 16,
        paddingTop: 6,
        paddingBottom: 90,
    },
    listSectionTitle: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.8,
        color: colors.textSecondary,
        marginBottom: 10,
        marginTop: 6,
    },
    groupCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 14,
        marginBottom: 10,
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
        elevation: 1,
    },
    groupEmojiCircle: {
        width: 48,
        height: 48,
        borderRadius: 24,
        backgroundColor: isDark ? '#1a1a24' : '#f1f5f9',
        alignItems: 'center',
        justifyContent: 'center',
    },
    groupCardTitle: {
        fontSize: 16,
        fontWeight: '800',
        color: colors.text,
        marginBottom: 2,
    },
    groupCardSubtitle: {
        fontSize: 12,
        color: colors.textSecondary,
    },
    badgePill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
    },
    badgePillText: {
        fontSize: 13,
        fontWeight: '900',
    },
    emptyContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 32,
    },
    emptyIconCircle: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: isDark ? '#1a1a24' : '#f1f5f9',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    emptyTitle: {
        fontSize: 18,
        fontWeight: '800',
        color: colors.text,
        marginBottom: 6,
    },
    emptySubtitle: {
        fontSize: 13,
        color: colors.textSecondary,
        textAlign: 'center',
        marginBottom: 20,
        lineHeight: 18,
    },
    createBtn: {
        borderRadius: 14,
        paddingHorizontal: 8,
    },
    fab: {
        position: 'absolute',
        right: 16,
        bottom: 16,
        borderRadius: 14,
    },

    // Modal styles
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'flex-end',
    },
    modalContent: {
        backgroundColor: colors.card,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        padding: 20,
        maxHeight: '90%',
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 14,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '900',
        color: colors.text,
    },
    fieldLabel: {
        fontSize: 11,
        fontWeight: '800',
        color: colors.textSecondary,
        letterSpacing: 0.8,
        marginBottom: 6,
        marginTop: 10,
    },
    input: {
        backgroundColor: isDark ? '#1a1a24' : '#f8fafc',
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        fontSize: 14,
        color: colors.text,
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: 10,
    },
    emojiPill: {
        width: 44,
        height: 44,
        borderRadius: 22,
        backgroundColor: isDark ? '#1a1a24' : '#f8fafc',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 8,
        borderWidth: 1,
        borderColor: colors.border,
    },
    friendInputRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 10,
    },
    addFriendBtn: {
        width: 44,
        height: 44,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    chipsWrap: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        marginBottom: 10,
    },
    chipPermanent: {
        backgroundColor: isDark ? '#132e22' : '#ecfdf5',
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 6,
    },
    chipTextPermanent: {
        fontSize: 12,
        fontWeight: '800',
        color: '#10b981',
    },
    friendChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: isDark ? '#1a1a24' : '#f1f5f9',
        borderRadius: 8,
        paddingLeft: 10,
        paddingRight: 6,
        paddingVertical: 4,
    },
    friendChipText: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.text,
    },

    // Debt Breakdown Modal
    modalAvoidContainer: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    modalBackdrop: {
        ...StyleSheet.absoluteFill,
        backgroundColor: 'rgba(0,0,0,0.5)',
    },
    bottomSheetTall: {
        backgroundColor: colors.card,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        paddingHorizontal: 20,
        paddingTop: 12,
        maxHeight: '85%',
        borderWidth: 1,
        borderColor: colors.border,
    },
    handleBar: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: colors.border,
        alignSelf: 'center',
        marginBottom: 12,
    },
    debtCard: {
        backgroundColor: isDark ? colors.surfaceElevated : colors.surface,
        borderRadius: 16,
        padding: 14,
        borderWidth: 1,
        borderColor: colors.border,
    },
    upiButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: '#6366f1',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 10,
    },
    upiButtonText: {
        color: '#ffffff',
        fontSize: 12,
        fontWeight: '800',
    },
    settleBalanceBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 10,
    },
    settleBalanceBtnText: {
        color: '#ffffff',
        fontSize: 12,
        fontWeight: '800',
    },
    debtSecondaryBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: isDark ? '#1e1b4b' : '#eff6ff',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: isDark ? '#3730a3' : '#bfdbfe',
    },
    debtSecondaryBtnText: {
        fontSize: 12,
    },
    debtOpenGroupBtn: {
        width: 38,
        height: 38,
        borderRadius: 10,
        backgroundColor: isDark ? '#1a1a24' : '#f1f5f9',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: colors.border,
    },
    emptyExpenseCard: {
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.card,
    },
    emptyExpenseIconCircle: {
        width: 60,
        height: 60,
        borderRadius: 30,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 12,
    },
    userProfilePill: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.surfaceVariant,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: colors.border,
        gap: 8,
    },
    userHeaderAvatar: {
        width: 26,
        height: 26,
        borderRadius: 13,
    },
    userHeaderAvatarFallback: {
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
    },
    userHeaderAvatarInitial: {
        fontSize: 12,
        fontWeight: '900',
        color: '#ffffff',
    },
    userHeaderName: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.text,
        maxWidth: 90,
    },
    iouQuickSyncBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 14,
        paddingVertical: 10,
        backgroundColor: colors.surfaceVariant,
        borderRadius: 14,
        marginBottom: 10,
        borderWidth: 1,
        borderColor: colors.border,
    },
    quickImportPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: 10,
    },
});
