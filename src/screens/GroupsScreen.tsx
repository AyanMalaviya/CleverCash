// src/screens/GroupsScreen.tsx
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    View, StyleSheet, ScrollView, TouchableOpacity, Alert, RefreshControl,
    Modal, Pressable, TextInput, Share, ToastAndroid, Platform, Image,
} from 'react-native';
import { Text, Card, FAB, Button, Divider, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';

import {
    Group, GroupExpense,
    subscribeToMyGroups, subscribeToGroupExpenses,
    createGroup, joinGroupByCode, deleteGroup, leaveGroup,
    addGroupExpense, deleteGroupExpense, settleExpenseSplit,
    calculateGroupBalances, getMyNetBalance,
    getCurrentUserId,
} from '../services/GroupService';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';

// ─── Emoji palette for groups ────────────────────────────────────
const GROUP_EMOJIS = ['👥', '🏠', '✈️', '🍕', '🎉', '💼', '🏖️', '🎓', '❤️', '⚽', '🛒', '🎬', '🏋️', '🚗', '🎵', '🍔'];
const EXPENSE_CATEGORIES = ['🍔', '🛒', '🏠', '✈️', '🚕', '🎬', '💊', '🎁', '📱', '⚡', '💰', '🍕'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const showToast = (msg: string) => {
    if (Platform.OS === 'android') ToastAndroid.show(msg, ToastAndroid.SHORT);
};

const createGroupsStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },

    // Header
    headerSection: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
    screenSubtitle: { fontSize: 11, color: colors.textSecondary, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' },
    screenTitle: { fontSize: 28, fontWeight: '900', color: colors.text, marginTop: 2 },

    // User profile pill in header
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
        fontSize: 12,
        fontWeight: '700',
        color: colors.text,
        maxWidth: 110,
    },

    // Auth Screen
    authScrollContent: {
        paddingBottom: 40,
    },
    authHeroCard: {
        marginHorizontal: 16,
        marginTop: 12,
        backgroundColor: colors.card,
        borderRadius: 24,
        padding: 24,
        alignItems: 'center',
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
        elevation: 2,
    },
    authIconCircle: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    authHeroTitle: {
        fontSize: 22,
        fontWeight: '900',
        color: colors.text,
        textAlign: 'center',
        marginBottom: 8,
    },
    authHeroSubtitle: {
        fontSize: 13,
        color: colors.textSecondary,
        textAlign: 'center',
        lineHeight: 19,
        marginBottom: 24,
    },
    authFeatureList: {
        width: '100%',
        gap: 16,
        marginBottom: 28,
    },
    authFeatureRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
    },
    authFeatureIconBox: {
        width: 42,
        height: 42,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    authFeatureTitle: {
        fontSize: 14,
        fontWeight: '800',
        color: colors.text,
        marginBottom: 2,
    },
    authFeatureDesc: {
        fontSize: 12,
        color: colors.textSecondary,
        lineHeight: 16,
    },
    authGoogleButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: isDark ? '#ffffff' : '#1f2937',
        width: '100%',
        paddingVertical: 14,
        borderRadius: 14,
        elevation: 2,
        gap: 10,
    },
    googleIconBg: {
        width: 24,
        height: 24,
        borderRadius: 12,
        backgroundColor: '#ffffff',
        alignItems: 'center',
        justifyContent: 'center',
    },
    authGoogleButtonText: {
        fontSize: 15,
        fontWeight: '800',
        color: isDark ? '#111827' : '#ffffff',
    },
    authPrivacyNote: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 20,
        marginTop: 20,
        padding: 14,
        borderRadius: 14,
        backgroundColor: colors.surfaceVariant,
        borderWidth: 1,
        borderColor: colors.border,
    },
    authPrivacyText: {
        flex: 1,
        fontSize: 11,
        color: colors.textSecondary,
        lineHeight: 16,
    },

    // Summary row
    summaryRow: { flexDirection: 'row', paddingHorizontal: 12, marginBottom: 16, gap: 10 },
    summaryCard: { flex: 1, borderRadius: 16, padding: 16, minHeight: 80, justifyContent: 'space-between', elevation: 1 },
    summaryHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    summaryLabel: { color: 'rgba(255,255,255,0.7)', fontWeight: 'bold', fontSize: 11, letterSpacing: 0.5 },
    summaryAmount: { color: '#fff', fontWeight: '900', fontSize: 22, marginTop: 4 },
    summaryLabelDark: { color: colors.textSecondary, fontWeight: 'bold', fontSize: 11, letterSpacing: 0.5 },
    summaryAmountDark: { color: colors.text, fontWeight: '900', fontSize: 22, marginTop: 4 },

    // Actions
    actionRow: { flexDirection: 'row', paddingHorizontal: 12, marginBottom: 16, gap: 10 },
    actionBtn: { flex: 1, borderRadius: 12, borderColor: colors.border, backgroundColor: colors.surface },
    actionBtnContent: { height: 38 },

    // Section
    sectionLabel: { fontSize: 11, color: colors.textSecondary, fontWeight: '800', letterSpacing: 1, marginBottom: 8, marginLeft: 4 },

    // Group card
    groupCard: { backgroundColor: colors.card, borderRadius: 16, elevation: 1, marginBottom: 10, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    groupCardInner: { flexDirection: 'row', alignItems: 'center', padding: 14 },
    groupEmoji: { width: 48, height: 48, borderRadius: 14, backgroundColor: colors.surfaceVariant, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
    groupName: { fontSize: 15, fontWeight: '800', color: colors.text },
    groupMeta: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },

    // Empty states
    emptyCard: { marginHorizontal: 12, borderRadius: 16, backgroundColor: colors.card, elevation: 1, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    emptyExpenseCard: { backgroundColor: colors.card, borderRadius: 16, elevation: 1, borderWidth: isDark ? 1 : 0, borderColor: colors.border },

    // FAB
    fab: { position: 'absolute', margin: 16, right: 0, bottom: 0, backgroundColor: colors.primary, borderRadius: 12 },

    // Modals
    modalBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
    bottomSheet: { marginTop: 'auto', backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, elevation: 5, borderTopWidth: isDark ? 1 : 0, borderColor: colors.border },
    bottomSheetTall: { marginTop: 'auto', backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, elevation: 5, maxHeight: '85%', borderTopWidth: isDark ? 1 : 0, borderColor: colors.border },
    centerModal: { margin: 24, padding: 24, backgroundColor: colors.surface, borderRadius: 20, elevation: 5, marginTop: 'auto', marginBottom: 'auto', maxHeight: '80%', borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    handleBar: { width: 40, height: 4, backgroundColor: colors.border, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
    modalTitle: { fontWeight: '900', color: colors.text, marginBottom: 16 },

    // Inputs
    inputLabel: { fontSize: 11, color: colors.textSecondary, fontWeight: '800', letterSpacing: 1, marginBottom: 8 },
    textInput: { backgroundColor: colors.surfaceVariant, borderRadius: 12, paddingHorizontal: 16, paddingVertical: 12, fontSize: 15, color: colors.text, fontWeight: '600', borderWidth: 1, borderColor: colors.border },
    primaryBtn: { borderRadius: 10, marginTop: 8 },

    // Emoji picker
    emojiPick: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.surfaceVariant, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent' },
    emojiPickActive: { borderColor: colors.primary, backgroundColor: isDark ? colors.primaryLight : '#f0e6ff' },

    // Full screen modal
    fullScreenModal: { flex: 1, backgroundColor: colors.background },
    detailHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },

    // Balances
    balancesCard: { backgroundColor: colors.card, borderRadius: 16, elevation: 1, padding: 4, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    balanceItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10 },
    balanceText: { fontSize: 13, color: colors.textSecondary },
    balanceAmount: { fontSize: 15, fontWeight: '900', marginLeft: 8 },

    // Expenses
    expenseListCard: { backgroundColor: colors.card, borderRadius: 16, elevation: 1, paddingVertical: 4, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    expenseItem: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 12, paddingVertical: 10 },
    expenseIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 10, marginTop: 2 },
    expenseTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: 1 },
    expenseDesc: { fontSize: 11, color: colors.textSecondary },
    expenseAmount: { fontSize: 15, fontWeight: '900', color: colors.text },

    // Split chips
    splitChip: { backgroundColor: colors.surfaceVariant, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, borderWidth: 1, borderColor: colors.border },
    splitChipSettled: { backgroundColor: isDark ? '#052e16' : '#e8f5e9', borderColor: isDark ? '#14532d' : '#c8e6c9' },
    splitChipText: { fontSize: 10, fontWeight: '700', color: colors.textSecondary },

    // Members
    memberChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.surfaceVariant, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.border },
    memberChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    memberChipText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },

    // Group info modal
    codeBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff', paddingHorizontal: 20, paddingVertical: 14, borderRadius: 12, marginBottom: 10 },
    codeText: { fontSize: 22, fontWeight: '900', color: colors.primary, letterSpacing: 4 },
    memberRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
    memberAvatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
    ownerBadge: { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
});

interface GroupCardItemProps {
  group: Group;
  onPress: (group: Group) => void;
}

const GroupCardItem = React.memo(function GroupCardItem({ group, onPress }: GroupCardItemProps) {
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createGroupsStyles(colors, isDark), [colors, isDark]);

  return (
    <TouchableOpacity activeOpacity={0.7} onPress={() => onPress(group)}>
      <Card style={styles.groupCard}>
        <View style={styles.groupCardInner}>
          <View style={styles.groupEmoji}>
            <Text style={{ fontSize: 24 }}>{group.emoji}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.groupName}>{group.name}</Text>
            <Text style={styles.groupMeta}>
              {group.members.length} member{group.members.length !== 1 ? 's' : ''} • ₹{(group.totalExpenses || 0).toFixed(0)} total
            </Text>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textMuted} />
        </View>
      </Card>
    </TouchableOpacity>
  );
});

interface GroupExpenseItemProps {
  expense: GroupExpense;
  currentUserId?: string | null;
  isLast: boolean;
  onLongPress: (expense: GroupExpense) => void;
  onSettleSplit: (expense: GroupExpense, memberUid: string) => void;
  formatDate: (timestamp: number) => string;
}

const GroupExpenseItem = React.memo(function GroupExpenseItem({
  expense,
  currentUserId,
  isLast,
  onLongPress,
  onSettleSplit,
  formatDate,
}: GroupExpenseItemProps) {
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createGroupsStyles(colors, isDark), [colors, isDark]);

  const isMyExpense = expense.paidBy === currentUserId;
  const mySplit = expense.splits.find((s) => s.uid === currentUserId);
  const iOweSomething = !isMyExpense && mySplit && !mySplit.isPaid;

  return (
    <View key={expense.id}>
      <TouchableOpacity
        activeOpacity={0.7}
        onLongPress={() => (isMyExpense ? onLongPress(expense) : undefined)}
        style={styles.expenseItem}
      >
        <View
          style={[
            styles.expenseIcon,
            { backgroundColor: isMyExpense ? (isDark ? '#052e16' : '#e8f5e9') : (isDark ? '#451a03' : '#fff3e0') },
          ]}
        >
          <Text style={{ fontSize: 18 }}>{expense.category}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.expenseTitle}>{expense.title}</Text>
          <Text style={styles.expenseDesc}>
            {isMyExpense ? 'You paid' : `${expense.paidByName} paid`} •{' '}
            {formatDate(expense.createdAt)}
          </Text>
          {/* Show splits inline */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 4, gap: 4 }}>
            {expense.splits.map((split) => (
              <TouchableOpacity
                key={split.uid}
                activeOpacity={isMyExpense ? 0.6 : 1}
                onPress={() =>
                  isMyExpense && !split.isPaid && split.uid !== currentUserId
                    ? onSettleSplit(expense, split.uid)
                    : undefined
                }
              >
                <View
                  style={[
                    styles.splitChip,
                    split.isPaid && styles.splitChipSettled,
                  ]}
                >
                  <Text
                    style={[
                      styles.splitChipText,
                      split.isPaid && { color: colors.success },
                    ]}
                  >
                    {split.uid === currentUserId
                      ? 'You'
                      : split.displayName.split(' ')[0]}{' '}
                    ₹{split.amount.toFixed(0)}
                    {split.isPaid ? ' ✓' : ''}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </View>
        </View>
        <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
          <Text style={styles.expenseAmount}>₹{expense.amount.toFixed(0)}</Text>
          {iOweSomething && (
            <Text
              style={{
                fontSize: 10,
                color: colors.error,
                fontWeight: '700',
                marginTop: 2,
              }}
            >
              you owe ₹{mySplit!.amount.toFixed(0)}
            </Text>
          )}
        </View>
      </TouchableOpacity>
      {!isLast && <Divider style={{ marginLeft: 56, backgroundColor: colors.divider }} />}
    </View>
  );
});

const toast = showToast;

export default function GroupsScreen() {
    const { colors, isDark } = useAppTheme();
    const { user, isSigningIn, signIn } = useAuth();
    const styles = useMemo(() => createGroupsStyles(colors, isDark), [colors, isDark]);
    // ─── State ───────────────────────────────────────────────────
    const [groups, setGroups] = useState<Group[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    // Create/Join modals
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [showJoinModal, setShowJoinModal] = useState(false);
    const [newGroupName, setNewGroupName] = useState('');
    const [selectedEmoji, setSelectedEmoji] = useState('👥');
    const [joinCode, setJoinCode] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Group detail sheet
    const [selectedGroup, setSelectedGroup] = useState<Group | null>(null);
    const [groupExpenses, setGroupExpenses] = useState<GroupExpense[]>([]);
    const [showGroupDetail, setShowGroupDetail] = useState(false);
    const [showAddExpense, setShowAddExpense] = useState(false);
    const [showGroupInfo, setShowGroupInfo] = useState(false);

    // Add expense form
    const [expenseTitle, setExpenseTitle] = useState('');
    const [expenseAmount, setExpenseAmount] = useState('');
    const [expenseCategory, setExpenseCategory] = useState('💰');
    const [expenseNote, setExpenseNote] = useState('');
    const [selectedSplitMembers, setSelectedSplitMembers] = useState<string[]>([]);

    const isMounted = useRef(true);
    const expenseUnsubRef = useRef<(() => void) | null>(null);

    useEffect(() => {
        isMounted.current = true;
        return () => { isMounted.current = false; };
    }, []);

    // ─── Subscribe to groups ─────────────────────────────────────
    useFocusEffect(
        useCallback(() => {
            if (!user) {
                setGroups([]);
                setIsLoading(false);
                setRefreshing(false);
                return;
            }
            const unsubscribe = subscribeToMyGroups((fetchedGroups) => {
                if (isMounted.current) {
                    setGroups(fetchedGroups);
                    setIsLoading(false);
                    setRefreshing(false);
                }
            }, user.uid);
            return () => unsubscribe();
        }, [user])
    );

    // ─── Subscribe to expenses when a group is selected ──────────
    useEffect(() => {
        if (expenseUnsubRef.current) {
            expenseUnsubRef.current();
            expenseUnsubRef.current = null;
        }
        if (selectedGroup) {
            expenseUnsubRef.current = subscribeToGroupExpenses(selectedGroup.id, (expenses) => {
                if (isMounted.current) setGroupExpenses(expenses);
            });
        }
        return () => {
            if (expenseUnsubRef.current) {
                expenseUnsubRef.current();
                expenseUnsubRef.current = null;
            }
        };
    }, [selectedGroup]);

    // ─── Computed balances ───────────────────────────────────────
    const currentUserId = user?.uid || getCurrentUserId();

    const globalNetBalance = useMemo(() => {
        return getMyNetBalance(groupExpenses, user?.uid);
    }, [groupExpenses, user?.uid]);

    const groupBalances = useMemo(() => {
        if (!selectedGroup) return [];
        return calculateGroupBalances(groupExpenses);
    }, [selectedGroup, groupExpenses]);

    // ─── Handlers ────────────────────────────────────────────────
    const onRefresh = () => setRefreshing(true);

    const handleCreateGroup = async () => {
        if (!newGroupName.trim()) {
            Alert.alert('Oops', 'Give your group a name!');
            return;
        }
        setIsSubmitting(true);
        try {
            await createGroup(
                newGroupName.trim(),
                selectedEmoji,
                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
            );
            setShowCreateModal(false);
            setNewGroupName('');
            setSelectedEmoji('👥');
            toast('Group created!');
        } catch (e: any) {
            Alert.alert('Error', e.message);
        } finally {
            if (isMounted.current) setIsSubmitting(false);
        }
    };

    const handleJoinGroup = async () => {
        if (joinCode.trim().length < 4) {
            Alert.alert('Oops', 'Enter a valid invite code.');
            return;
        }
        setIsSubmitting(true);
        try {
            await joinGroupByCode(
                joinCode,
                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
            );
            setShowJoinModal(false);
            setJoinCode('');
            toast('Joined group!');
        } catch (e: any) {
            Alert.alert('Error', e.message);
        } finally {
            if (isMounted.current) setIsSubmitting(false);
        }
    };

    const handleDeleteGroup = (group: Group) => {
        Alert.alert('Delete Group', `Delete "${group.name}" and all its expenses? This cannot be undone.`, [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Delete', style: 'destructive', onPress: async () => {
                    try {
                        await deleteGroup(
                            group.id,
                            user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
                        );
                        setShowGroupDetail(false);
                        setShowGroupInfo(false);
                        setSelectedGroup(null);
                        toast('Group deleted');
                    } catch (e: any) { Alert.alert('Error', e.message); }
                },
            },
        ]);
    };

    const handleLeaveGroup = (group: Group) => {
        Alert.alert('Leave Group', `Leave "${group.name}"? You can rejoin with the invite code.`, [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Leave', style: 'destructive', onPress: async () => {
                    try {
                        await leaveGroup(
                            group.id,
                            user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
                        );
                        setShowGroupDetail(false);
                        setShowGroupInfo(false);
                        setSelectedGroup(null);
                        toast('Left group');
                    } catch (e: any) { Alert.alert('Error', e.message); }
                },
            },
        ]);
    };

    const handleAddExpense = async () => {
        if (!expenseTitle.trim() || !expenseAmount.trim()) {
            Alert.alert('Oops', 'Enter a title and amount.');
            return;
        }
        const amount = parseFloat(expenseAmount);
        if (isNaN(amount) || amount <= 0) {
            Alert.alert('Oops', 'Enter a valid amount.');
            return;
        }
        if (!selectedGroup) return;

        const membersToSplit = selectedGroup.members.filter(m => selectedSplitMembers.includes(m.uid));
        if (membersToSplit.length === 0) {
            Alert.alert('Oops', 'Select at least one member to split with.');
            return;
        }

        setIsSubmitting(true);
        try {
            await addGroupExpense(
                selectedGroup.id,
                expenseTitle,
                amount,
                membersToSplit,
                expenseCategory,
                expenseNote || undefined,
                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
            );
            setShowAddExpense(false);
            resetExpenseForm();
            toast('Expense added!');
        } catch (e: any) {
            Alert.alert('Error', e.message);
        } finally {
            if (isMounted.current) setIsSubmitting(false);
        }
    };

    const handleDeleteExpense = useCallback((expense: GroupExpense) => {
        Alert.alert('Delete Expense', `Delete "${expense.title}"?`, [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Delete', style: 'destructive', onPress: async () => {
                    try {
                        await deleteGroupExpense(expense.groupId, expense.id, expense.amount);
                        toast('Expense deleted');
                    } catch (e: any) { Alert.alert('Error', e.message); }
                },
            },
        ]);
    }, []);

    const handleSettleSplit = useCallback(async (expense: GroupExpense, memberUid: string) => {
        try {
            await settleExpenseSplit(expense.groupId, expense.id, memberUid);
            toast('Marked as settled');
        } catch (e: any) { Alert.alert('Error', e.message); }
    }, []);

    const handleShareInvite = async (group: Group) => {
        try {
            await Share.share({
                message: `Join my CleverCash group "${group.name}"!\n\nUse invite code: ${group.inviteCode}`,
            });
        } catch { /* user cancelled */ }
    };

    const handleCopyCode = async (code: string) => {
        try {
            await Share.share({ message: code });
        } catch { /* user cancelled */ }
    };

    const resetExpenseForm = () => {
        setExpenseTitle('');
        setExpenseAmount('');
        setExpenseCategory('💰');
        setExpenseNote('');
        setSelectedSplitMembers([]);
    };

    const openGroupDetail = useCallback((group: Group) => {
        setSelectedGroup(group);
        // Pre-select all members for split
        setSelectedSplitMembers(group.memberUids);
        setShowGroupDetail(true);
    }, []);

    const openAddExpense = useCallback(() => {
        if (selectedGroup) {
            setSelectedSplitMembers(selectedGroup.memberUids);
        }
        setShowAddExpense(true);
    }, [selectedGroup]);

    const toggleSplitMember = (uid: string) => {
        setSelectedSplitMembers(prev =>
            prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]
        );
    };

    const formatCurrency = (amount: number) => `₹${Math.abs(amount).toFixed(0)}`;
    const formatDate = useCallback((timestamp: number) => {
        const d = new Date(timestamp);
        const dd = String(d.getDate()).padStart(2, '0');
        return `${dd} ${MONTH_NAMES[d.getMonth()]}`;
    }, []);

    // ─── Loading ─────────────────────────────────────────────────
    if (isLoading) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color={colors.primary} />
            </View>
        );
    }

    // ─── Unauthenticated / Google Login Screen ───────────────────
    if (!user) {
        return (
            <View style={styles.container}>
                <ScrollView contentContainerStyle={styles.authScrollContent} showsVerticalScrollIndicator={false}>
                    {/* Header */}
                    <View style={styles.headerSection}>
                        <Text style={styles.screenSubtitle}>SPLIT EXPENSES</Text>
                        <Text style={styles.screenTitle}>Groups</Text>
                    </View>

                    {/* Hero Card */}
                    <View style={styles.authHeroCard}>
                        <View style={styles.authIconCircle}>
                            <MaterialCommunityIcons name="account-group" size={42} color={colors.primary} />
                        </View>
                        <Text style={styles.authHeroTitle}>Split Expenses with Anyone</Text>
                        <Text style={styles.authHeroSubtitle}>
                            {"Track shared bills with roommates, friends, trips & family. Balances sync live and update across everyone's devices."}
                        </Text>

                        {/* Feature Badges */}
                        <View style={styles.authFeatureList}>
                            <View style={styles.authFeatureRow}>
                                <View style={[styles.authFeatureIconBox, { backgroundColor: isDark ? colors.primaryLight : '#f0e6ff' }]}>
                                    <MaterialCommunityIcons name="layers-outline" size={20} color={colors.primary} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.authFeatureTitle}>Shared Group Ledgers</Text>
                                    <Text style={styles.authFeatureDesc}>Create groups for trips or flatmates and invite with a simple 6-letter code.</Text>
                                </View>
                            </View>

                            <View style={styles.authFeatureRow}>
                                <View style={[styles.authFeatureIconBox, { backgroundColor: isDark ? '#064e3b' : '#ecfdf5' }]}>
                                    <MaterialCommunityIcons name="scale-balance" size={20} color={isDark ? '#34d399' : '#059669'} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.authFeatureTitle}>Automatic Balance Settlement</Text>
                                    <Text style={styles.authFeatureDesc}>Clear breakdown of who owes what and one-tap payment settlement.</Text>
                                </View>
                            </View>

                            <View style={styles.authFeatureRow}>
                                <View style={[styles.authFeatureIconBox, { backgroundColor: isDark ? '#172554' : '#eff6ff' }]}>
                                    <MaterialCommunityIcons name="cloud-sync-outline" size={20} color={isDark ? '#60a5fa' : '#2563eb'} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.authFeatureTitle}>Real-time Cloud Sync</Text>
                                    <Text style={styles.authFeatureDesc}>Stay updated whenever a friend adds or settles an expense.</Text>
                                </View>
                            </View>
                        </View>

                        {/* Sign In Button */}
                        <TouchableOpacity
                            activeOpacity={0.8}
                            style={[styles.authGoogleButton, isSigningIn && { opacity: 0.7 }]}
                            onPress={async () => {
                                try {
                                    await signIn();
                                } catch (e: any) {
                                    Alert.alert('Sign In', e.message || 'Could not sign in with Google');
                                }
                            }}
                            disabled={isSigningIn}
                        >
                            {isSigningIn ? (
                                <ActivityIndicator size="small" color={isDark ? '#111827' : '#ffffff'} />
                            ) : (
                                <>
                                    <View style={styles.googleIconBg}>
                                        <MaterialCommunityIcons name="google" size={18} color="#4285F4" />
                                    </View>
                                    <Text style={styles.authGoogleButtonText}>Sign in with Google</Text>
                                </>
                            )}
                        </TouchableOpacity>
                    </View>

                    {/* Privacy Note */}
                    <View style={styles.authPrivacyNote}>
                        <MaterialCommunityIcons name="shield-lock-outline" size={16} color={colors.textSecondary} style={{ marginRight: 8 }} />
                        <Text style={styles.authPrivacyText}>
                            Your personal CleverCash transactions stay 100% offline and private on your phone. Only groups you create or join are shared in the cloud.
                        </Text>
                    </View>
                </ScrollView>
            </View>
        );
    }

    // ─── RENDER ──────────────────────────────────────────────────
    return (
        <View style={styles.container}>
            <ScrollView
                showsVerticalScrollIndicator={false}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
            >
                {/* ── Header Section ── */}
                <View style={styles.headerSection}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <View>
                            <Text style={styles.screenSubtitle}>SPLIT EXPENSES</Text>
                            <Text style={styles.screenTitle}>Groups</Text>
                        </View>
                        <View style={styles.userProfilePill}>
                            {user.photoURL ? (
                                <Image source={{ uri: user.photoURL }} style={styles.userHeaderAvatar} resizeMode="cover" />
                            ) : (
                                <View style={[styles.userHeaderAvatarFallback, { backgroundColor: colors.primary }]}>
                                    <Text style={styles.userHeaderAvatarInitial}>
                                        {(user.displayName || user.email || 'U')[0].toUpperCase()}
                                    </Text>
                                </View>
                            )}
                            <Text style={styles.userHeaderName} numberOfLines={1}>
                                {user.displayName?.split(' ')[0] || 'User'}
                            </Text>
                        </View>
                    </View>
                </View>

                {/* ── Quick Summary Cards ── */}
                {groups.length > 0 && (
                    <View style={styles.summaryRow}>
                        <View style={[styles.summaryCard, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }]}>
                            <View style={styles.summaryHeader}>
                                <MaterialCommunityIcons name="arrow-top-right" size={14} color={colors.error} />
                                <Text style={styles.summaryLabelDark}>YOU OWE</Text>
                            </View>
                            <Text style={[styles.summaryAmountDark, { color: globalNetBalance.youOwe > 0 ? colors.error : colors.text }]}>
                                ₹{globalNetBalance.youOwe.toFixed(0)}
                            </Text>
                        </View>
                        <View style={[styles.summaryCard, { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }]}>
                            <View style={styles.summaryHeader}>
                                <MaterialCommunityIcons name="arrow-bottom-left" size={14} color={colors.success} />
                                <Text style={styles.summaryLabelDark}>{"YOU'RE OWED"}</Text>
                            </View>
                            <Text style={[styles.summaryAmountDark, { color: globalNetBalance.youAreOwed > 0 ? colors.success : colors.text }]}>
                                ₹{globalNetBalance.youAreOwed.toFixed(0)}
                            </Text>
                        </View>
                    </View>
                )}

                {/* ── Action Buttons ── */}
                <View style={styles.actionRow}>
                    <Button
                        mode="contained"
                        compact
                        icon="plus"
                        buttonColor={colors.primary}
                        style={styles.actionBtn}
                        textColor={colors.text}
                        contentStyle={styles.actionBtnContent}
                        onPress={() => setShowCreateModal(true)}
                    >
                        New Group
                    </Button>
                    <Button
                        mode="outlined"
                        compact
                        icon="account-plus"
                        style={styles.actionBtn}
                        textColor={colors.text}
                        contentStyle={styles.actionBtnContent}
                        onPress={() => setShowJoinModal(true)}
                    >
                        Join Group
                    </Button>
                </View>

                {/* ── Groups List ── */}
                {groups.length === 0 ? (
                    <Card style={styles.emptyCard}>
                        <View style={{ padding: 24, alignItems: 'center' }}>
                            <MaterialCommunityIcons name="account-group-outline" size={48} color={colors.textMuted} style={{ marginBottom: 12 }} />
                            <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text, marginBottom: 6 }}>
                                No Groups Yet
                            </Text>
                            <Text variant="bodySmall" style={{ textAlign: 'center', color: colors.textSecondary, marginBottom: 16, lineHeight: 18 }}>
                                Split expenses with friends, family, or flatmates. Create your first group or join an existing group with an invite code.
                            </Text>
                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                <Button 
                                    mode="contained" 
                                    buttonColor={colors.primary} 
                                    compact 
                                    icon="plus"
                                    onPress={() => setShowCreateModal(true)}
                                >
                                    Create Group
                                </Button>
                                <Button 
                                    mode="outlined" 
                                    compact 
                                    style={{ borderColor: colors.border }} 
                                    icon="account-plus" 
                                    textColor={colors.text} 
                                    onPress={() => setShowJoinModal(true)}
                                >
                                    Join Group
                                </Button>
                            </View>
                        </View>
                    </Card>
                ) : (
                    <View style={{ marginHorizontal: 12 }}>
                        <Text style={styles.sectionLabel}>YOUR GROUPS</Text>
                        {groups.map(group => (
                            <GroupCardItem
                                key={group.id}
                                group={group}
                                onPress={openGroupDetail}
                            />
                        ))}
                    </View>
                )}

                <View style={{ height: 100 }} />
            </ScrollView>

            {/* ─── FAB ─── */}
            {groups.length > 0 && (
                <FAB 
                    icon="plus" 
                    color="#ffffff" 
                    style={styles.fab} 
                    onPress={() => setShowCreateModal(true)}
                />
            )}

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── CREATE GROUP MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showCreateModal} animationType="slide" transparent onRequestClose={() => setShowCreateModal(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setShowCreateModal(false)} />
                <View style={styles.bottomSheet}>
                    <KeyboardAwareScrollView
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        enableOnAndroid={true}
                        extraScrollHeight={Platform.OS === 'ios' ? 40 : 20}
                    >
                        <View style={styles.handleBar} />
                        <Text variant="titleMedium" style={styles.modalTitle}>Create Group</Text>

                        <Text style={styles.inputLabel}>GROUP NAME</Text>
                        <TextInput
                            style={styles.textInput}
                            placeholder="e.g. Goa Trip, Flatmates..."
                            placeholderTextColor={colors.textMuted}
                            value={newGroupName}
                            onChangeText={setNewGroupName}
                            maxLength={40}
                            autoFocus
                        />

                        <Text style={[styles.inputLabel, { marginTop: 16 }]}>PICK AN ICON</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 20 }}>
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                {GROUP_EMOJIS.map(emoji => (
                                    <TouchableOpacity
                                        key={emoji}
                                        onPress={() => setSelectedEmoji(emoji)}
                                        style={[styles.emojiPick, selectedEmoji === emoji && styles.emojiPickActive]}
                                    >
                                        <Text style={{ fontSize: 22 }}>{emoji}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </ScrollView>

                        <Button
                            mode="contained"
                            buttonColor={colors.primary}
                            loading={isSubmitting}
                            disabled={isSubmitting || !newGroupName.trim()}
                            onPress={handleCreateGroup}
                            style={styles.primaryBtn}
                        >
                            Create Group
                        </Button>
                    </KeyboardAwareScrollView>
                </View>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── JOIN GROUP MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showJoinModal} animationType="slide" transparent onRequestClose={() => setShowJoinModal(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setShowJoinModal(false)} />
                <View style={styles.bottomSheet}>
                    <KeyboardAwareScrollView
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        enableOnAndroid={true}
                        extraScrollHeight={Platform.OS === 'ios' ? 40 : 20}
                    >
                        <View style={styles.handleBar} />
                        <Text variant="titleMedium" style={styles.modalTitle}>Join a Group</Text>
                        <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: 16 }}>
                            Ask the group creator for the 6-character invite code.
                        </Text>

                        <TextInput
                            style={[styles.textInput, { textAlign: 'center', fontSize: 20, letterSpacing: 6, fontWeight: '900' }]}
                            placeholder="ABCD12"
                            placeholderTextColor={colors.textMuted}
                            value={joinCode}
                            onChangeText={(t) => setJoinCode(t.toUpperCase())}
                            maxLength={6}
                            autoCapitalize="characters"
                            autoFocus
                        />

                        <Button
                            mode="contained"
                            buttonColor={colors.primary}
                            loading={isSubmitting}
                            disabled={isSubmitting || joinCode.trim().length < 4}
                            onPress={handleJoinGroup}
                            style={[styles.primaryBtn, { marginTop: 20 }]}
                        >
                            Join Group
                        </Button>
                    </KeyboardAwareScrollView>
                </View>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── GROUP DETAIL MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showGroupDetail} animationType="slide" transparent={false} onRequestClose={() => { setShowGroupDetail(false); setSelectedGroup(null); }}>
                {selectedGroup && (
                    <View style={styles.fullScreenModal}>
                        {/* Header */}
                        <View style={styles.detailHeader}>
                            <TouchableOpacity onPress={() => { setShowGroupDetail(false); setSelectedGroup(null); }} style={{ padding: 4 }}>
                                <MaterialCommunityIcons name="arrow-left" size={26} color={colors.text} />
                            </TouchableOpacity>
                            <View style={{ flex: 1, alignItems: 'center' }}>
                                <Text style={{ fontSize: 13, color: colors.textSecondary, fontWeight: '600' }}>{selectedGroup.emoji} {selectedGroup.name}</Text>
                            </View>
                            <TouchableOpacity onPress={() => setShowGroupInfo(true)} style={{ padding: 4 }}>
                                <MaterialCommunityIcons name="information-outline" size={24} color={colors.text} />
                            </TouchableOpacity>
                        </View>

                        <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
                            {/* Balances Summary */}
                            {groupBalances.length > 0 && (
                                <View style={{ marginHorizontal: 12, marginTop: 8, marginBottom: 16 }}>
                                    <Text style={styles.sectionLabel}>BALANCES</Text>
                                    <Card style={styles.balancesCard}>
                                        {groupBalances.map((bal, idx) => (
                                            <View key={idx}>
                                                <View style={styles.balanceItem}>
                                                    <View style={{ flex: 1 }}>
                                                        <Text style={styles.balanceText}>
                                                            <Text style={{ fontWeight: '800', color: bal.from === currentUserId ? colors.error : colors.text }}>
                                                                {bal.from === currentUserId ? 'You' : bal.fromName}
                                                            </Text>
                                                             {' owes '}
                                                            <Text style={{ fontWeight: '800', color: bal.to === currentUserId ? colors.success : colors.text }}>
                                                                {bal.to === currentUserId ? 'you' : bal.toName}
                                                            </Text>
                                                        </Text>
                                                    </View>
                                                    <Text style={[styles.balanceAmount, { color: bal.from === currentUserId ? colors.error : colors.success }]}>
                                                        {formatCurrency(bal.amount)}
                                                    </Text>
                                                </View>
                                                {idx < groupBalances.length - 1 && <Divider style={{ marginLeft: 12, backgroundColor: colors.divider }} />}
                                            </View>
                                        ))}
                                    </Card>
                                </View>
                            )}

                            {/* Expenses List */}
                            <View style={{ marginHorizontal: 12, marginBottom: 16 }}>
                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                    <Text style={styles.sectionLabel}>EXPENSES</Text>
                                    <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '600' }}>
                                        ₹{(selectedGroup.totalExpenses || 0).toFixed(0)} total
                                    </Text>
                                </View>

                                {groupExpenses.length === 0 ? (
                                    <Card style={styles.emptyExpenseCard}>
                                        <View style={{ padding: 24, alignItems: 'center' }}>
                                            <MaterialCommunityIcons name="receipt" size={36} color={colors.textMuted} style={{ marginBottom: 8 }} />
                                            <Text style={{ color: colors.textSecondary, fontSize: 13, textAlign: 'center' }}>
                                                No expenses yet. Add one to start splitting!
                                            </Text>
                                        </View>
                                    </Card>
                                ) : (
                                    <Card style={styles.expenseListCard}>
                                        {groupExpenses.map((expense, idx) => (
                                            <GroupExpenseItem
                                                key={expense.id}
                                                expense={expense}
                                                currentUserId={currentUserId}
                                                isLast={idx === groupExpenses.length - 1}
                                                onLongPress={handleDeleteExpense}
                                                onSettleSplit={handleSettleSplit}
                                                formatDate={formatDate}
                                            />
                                        ))}
                                    </Card>
                                )}
                            </View>
                            <View style={{ height: 100 }} />
                        </ScrollView>

                        {/* Add Expense FAB */}
                        <FAB 
                            icon="plus" 
                            color="#fff" 
                            style={styles.fab} 
                            onPress={openAddExpense} 
                        />
                    </View>
                )}
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── ADD EXPENSE MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showAddExpense} animationType="slide" transparent onRequestClose={() => setShowAddExpense(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setShowAddExpense(false)} />
                <View style={styles.bottomSheetTall}>
                    <KeyboardAwareScrollView
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        enableOnAndroid={true}
                        extraScrollHeight={Platform.OS === 'ios' ? 40 : 20}
                        contentContainerStyle={{ paddingBottom: 24 }}
                    >
                        <View style={styles.handleBar} />
                        <Text variant="titleMedium" style={styles.modalTitle}>Add Expense</Text>

                        <Text style={styles.inputLabel}>WHAT FOR?</Text>
                        <TextInput
                            style={styles.textInput}
                            placeholder="e.g. Dinner, Uber, Groceries..."
                            placeholderTextColor={colors.textMuted}
                            value={expenseTitle}
                            onChangeText={setExpenseTitle}
                            maxLength={60}
                        />

                        <Text style={[styles.inputLabel, { marginTop: 12 }]}>AMOUNT (₹)</Text>
                        <TextInput
                            style={[styles.textInput, { fontSize: 24, fontWeight: '900' }]}
                            placeholder="0"
                            placeholderTextColor={colors.textMuted}
                            value={expenseAmount}
                            onChangeText={setExpenseAmount}
                            keyboardType="numeric"
                        />

                        <Text style={[styles.inputLabel, { marginTop: 12 }]}>CATEGORY</Text>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                            <View style={{ flexDirection: 'row', gap: 6 }}>
                                {EXPENSE_CATEGORIES.map(cat => (
                                    <TouchableOpacity
                                        key={cat}
                                        onPress={() => setExpenseCategory(cat)}
                                        style={[styles.emojiPick, { width: 40, height: 40 }, expenseCategory === cat && styles.emojiPickActive]}
                                    >
                                        <Text style={{ fontSize: 18 }}>{cat}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </ScrollView>

                        <Text style={[styles.inputLabel, { marginTop: 4 }]}>SPLIT AMONG</Text>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                            {selectedGroup?.members.map(member => {
                                const isSelected = selectedSplitMembers.includes(member.uid);
                                return (
                                    <TouchableOpacity key={member.uid} onPress={() => toggleSplitMember(member.uid)}>
                                        <View style={[styles.memberChip, isSelected && styles.memberChipActive]}>
                                            <MaterialCommunityIcons
                                                name={isSelected ? 'checkbox-marked-circle' : 'checkbox-blank-circle-outline'}
                                                size={16}
                                                color={isSelected ? '#fff' : colors.textSecondary}
                                            />
                                            <Text style={[styles.memberChipText, isSelected && { color: '#fff' }]}>
                                                {member.uid === currentUserId ? 'You' : member.displayName.split(' ')[0]}
                                            </Text>
                                        </View>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        {selectedSplitMembers.length > 0 && expenseAmount && parseFloat(expenseAmount) > 0 && (
                            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700', marginBottom: 12, textAlign: 'center' }}>
                                ₹{(parseFloat(expenseAmount) / selectedSplitMembers.length).toFixed(2)} per person
                            </Text>
                        )}

                        <TextInput
                            style={[styles.textInput, { height: 44 }]}
                            placeholder="Note (optional)"
                            placeholderTextColor={colors.textMuted}
                            value={expenseNote}
                            onChangeText={setExpenseNote}
                            maxLength={120}
                        />

                        <Button
                            mode="contained"
                            buttonColor={colors.primary}
                            loading={isSubmitting}
                            disabled={isSubmitting || !expenseTitle.trim() || !expenseAmount.trim()}
                            onPress={handleAddExpense}
                            style={[styles.primaryBtn, { marginTop: 16 }]}
                        >
                            Add Expense
                        </Button>
                    </KeyboardAwareScrollView>
                </View>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── GROUP INFO MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showGroupInfo} animationType="fade" transparent onRequestClose={() => setShowGroupInfo(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setShowGroupInfo(false)} />
                <View style={styles.centerModal}>
                    {selectedGroup && (
                        <>
                            <View style={{ alignItems: 'center', marginBottom: 16 }}>
                                <Text style={{ fontSize: 40, marginBottom: 8 }}>{selectedGroup.emoji}</Text>
                                <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text }}>{selectedGroup.name}</Text>
                                <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 2 }}>
                                    Created by {selectedGroup.createdBy === currentUserId ? 'you' : selectedGroup.createdByName}
                                </Text>
                            </View>

                            <Divider style={{ marginBottom: 16, backgroundColor: colors.divider }} />

                            {/* Invite Code */}
                            <Text style={styles.inputLabel}>INVITE CODE</Text>
                            <TouchableOpacity onPress={() => handleCopyCode(selectedGroup.inviteCode)} style={styles.codeBox}>
                                <Text style={styles.codeText}>{selectedGroup.inviteCode}</Text>
                                <MaterialCommunityIcons name="content-copy" size={18} color={colors.primary} />
                            </TouchableOpacity>
                            <Button
                                mode="outlined"
                                compact
                                icon="share-variant"
                                textColor={colors.text}
                                style={{ borderColor: colors.border, borderRadius: 10, marginBottom: 16 }}
                                onPress={() => handleShareInvite(selectedGroup)}
                            >
                                Share Invite Link
                            </Button>

                            {/* Members */}
                            <Text style={[styles.inputLabel, { marginTop: 4 }]}>MEMBERS ({selectedGroup.members.length})</Text>
                            <ScrollView style={{ maxHeight: 160 }} showsVerticalScrollIndicator={false}>
                                {selectedGroup.members.map(member => (
                                    <View key={member.uid} style={styles.memberRow}>
                                        <View style={styles.memberAvatar}>
                                            <Text style={{ fontSize: 14, fontWeight: '900', color: colors.primary }}>
                                                {(member.displayName || 'U')[0].toUpperCase()}
                                            </Text>
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>
                                                {member.uid === currentUserId ? `${member.displayName} (You)` : member.displayName}
                                            </Text>
                                            <Text style={{ fontSize: 11, color: colors.textSecondary }}>{member.email}</Text>
                                        </View>
                                        {member.uid === selectedGroup.createdBy && (
                                            <View style={styles.ownerBadge}>
                                                <Text style={{ fontSize: 10, fontWeight: '800', color: colors.primary }}>ADMIN</Text>
                                            </View>
                                        )}
                                    </View>
                                ))}
                            </ScrollView>

                            <Divider style={{ marginVertical: 16, backgroundColor: colors.divider }} />

                            {/* Actions */}
                            {selectedGroup.createdBy === currentUserId ? (
                                <Button
                                    mode="contained"
                                    buttonColor={isDark ? '#450a0a' : '#ffebee'}
                                    textColor={colors.error}
                                    icon="trash-can-outline"
                                    onPress={() => handleDeleteGroup(selectedGroup)}
                                    style={{ borderRadius: 10 }}
                                >
                                    Delete Group
                                </Button>
                            ) : (
                                <Button
                                    mode="contained"
                                    buttonColor={isDark ? '#451a03' : '#fff3e0'}
                                    textColor="#e65100"
                                    icon="exit-run"
                                    onPress={() => handleLeaveGroup(selectedGroup)}
                                    style={{ borderRadius: 10 }}
                                >
                                    Leave Group
                                </Button>
                            )}
                        </>
                    )}
                </View>
            </Modal>
        </View>
    );
}