// src/screens/GroupsScreen.tsx
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    View, StyleSheet, ScrollView, TouchableOpacity, Alert, RefreshControl,
    Modal, Pressable, TextInput, Share, ToastAndroid, Platform, Image,
    KeyboardAvoidingView, StatusBar,
} from 'react-native';
import { Text, Card, FAB, Button, Divider, ActivityIndicator, IconButton, ProgressBar } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
    Group, GroupExpense,
    subscribeToMyGroups, subscribeToGroupExpenses,
    createGroup, joinGroupByCode, deleteGroup, leaveGroup,
    addGroupExpense, deleteGroupExpense, settleExpenseSplit,
    calculateGroupBalances, getMyNetBalance,
    calculateMemberSpendingSummary, MemberSpendingSummary,
    getCurrentUserId, getMyGroupsOnce,
} from '../services/GroupService';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { formatTxDateTime } from '../utils/dateUtils';

// ─── Group categories matching main app ───────────────────────────
export interface GroupCategoryDef {
    name: string;
    icon: keyof typeof MaterialCommunityIcons.glyphMap;
    color: string;
}

export const GROUP_CATEGORIES: GroupCategoryDef[] = [
    { name: 'Food & Dining', icon: 'silverware-fork-knife', color: '#ff5722' },
    { name: 'Groceries', icon: 'cart-outline', color: '#ff9800' },
    { name: 'Transport', icon: 'train-car', color: '#2196f3' },
    { name: 'Utilities', icon: 'lightning-bolt', color: '#9c27b0' },
    { name: 'Shopping', icon: 'shopping-outline', color: '#e91e63' },
    { name: 'Entertainment', icon: 'movie-open-outline', color: '#673ab7' },
    { name: 'Home & Rent', icon: 'home-outline', color: '#6366f1' },
    { name: 'Health & Medical', icon: 'medical-bag', color: '#d32f2f' },
    { name: 'Gifts & Donations', icon: 'gift-outline', color: '#8b5cf6' },
    { name: 'Personal Care', icon: 'spa', color: '#ec4899' },
    { name: 'Education', icon: 'school', color: '#0284c7' },
    { name: 'Fitness & Wellness', icon: 'dumbbell', color: '#059669' },
    { name: 'Investments', icon: 'trending-up', color: '#037507' },
    { name: 'Miscellaneous', icon: 'dots-horizontal-circle-outline', color: '#9e9e9e' },
];

const LEGACY_EMOJI_MAP: Record<string, { name: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; color: string }> = {
    '🍔': { name: 'Food & Dining', icon: 'silverware-fork-knife', color: '#ff5722' },
    '🍕': { name: 'Food & Dining', icon: 'silverware-fork-knife', color: '#ff5722' },
    '🛒': { name: 'Groceries', icon: 'cart-outline', color: '#ff9800' },
    '🚗': { name: 'Transport', icon: 'car', color: '#2196f3' },
    '🚕': { name: 'Transport', icon: 'taxi', color: '#2196f3' },
    '✈️': { name: 'Transport', icon: 'airplane', color: '#0284c7' },
    '⚡': { name: 'Utilities', icon: 'lightning-bolt', color: '#9c27b0' },
    '📱': { name: 'Utilities', icon: 'cellphone', color: '#9c27b0' },
    '🎬': { name: 'Entertainment', icon: 'movie-open-outline', color: '#673ab7' },
    '🏠': { name: 'Home & Rent', icon: 'home-outline', color: '#6366f1' },
    '💊': { name: 'Health & Medical', icon: 'medical-bag', color: '#d32f2f' },
    '🎁': { name: 'Gifts & Donations', icon: 'gift-outline', color: '#8b5cf6' },
    '💰': { name: 'Miscellaneous', icon: 'cash-multiple', color: '#059669' },
};

export const getCategoryMeta = (catNameOrEmoji: string): { name: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; color: string } => {
    if (!catNameOrEmoji) return { name: 'Miscellaneous', icon: 'dots-horizontal-circle-outline', color: '#9e9e9e' };
    const found = GROUP_CATEGORIES.find(c => c.name.toLowerCase() === catNameOrEmoji.toLowerCase());
    if (found) return found;
    if (LEGACY_EMOJI_MAP[catNameOrEmoji]) return LEGACY_EMOJI_MAP[catNameOrEmoji];
    return { name: catNameOrEmoji, icon: 'tag-outline', color: '#6366f1' };
};

// ─── Emoji palette for group avatars ──────────────────────────────
const GROUP_EMOJIS = ['👥', '🏠', '✈️', '🍕', '🎉', '💼', '🏖️', '🎓', '❤️', '⚽', '🛒', '🎬', '🏋️', '🚗', '🎵', '🍔'];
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
    emptyExpenseIconCircle: {
        width: 68,
        height: 68,
        borderRadius: 34,
        backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },

    // FAB
    fab: { position: 'absolute', margin: 16, right: 0, bottom: 0, backgroundColor: colors.primary, borderRadius: 12 },

    // Modals
    modalAvoidContainer: { flex: 1, justifyContent: 'flex-end' },
    modalBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
    bottomSheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, elevation: 5, borderTopWidth: isDark ? 1 : 0, borderColor: colors.border },
    bottomSheetTall: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, elevation: 5, maxHeight: '85%', borderTopWidth: isDark ? 1 : 0, borderColor: colors.border },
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
    detailHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        paddingVertical: 10,
        backgroundColor: colors.surface,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
    },
    detailHeaderBackBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },
    detailHeaderTitleBox: {
        flex: 1,
        alignItems: 'center',
        paddingHorizontal: 8,
    },
    detailHeaderTitle: {
        fontSize: 16,
        fontWeight: '800',
        color: colors.text,
    },
    detailHeaderSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 1,
    },
    detailHeaderInfoBtn: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },

    // Tabs inside group detail
    tabContainer: {
        flexDirection: 'row',
        backgroundColor: colors.surfaceVariant,
        borderRadius: 14,
        padding: 4,
        marginHorizontal: 12,
        marginTop: 12,
        marginBottom: 12,
    },
    tabBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 8,
        borderRadius: 10,
        gap: 6,
    },
    tabBtnActive: {
        backgroundColor: colors.card,
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.15,
        shadowRadius: 2,
    },
    tabBtnText: {
        fontSize: 12,
        fontWeight: '600',
        color: colors.textSecondary,
    },
    tabBtnTextActive: {
        color: colors.primary,
        fontWeight: '800',
    },

    // Balances & Debt Flow
    balancesCard: { backgroundColor: colors.card, borderRadius: 16, elevation: 1, padding: 4, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    debtCard: {
        backgroundColor: colors.card,
        borderRadius: 16,
        elevation: 1,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 14,
    },
    debtCardInner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    debtPersonCol: {
        flex: 1,
        alignItems: 'center',
    },
    debtPersonName: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.text,
        marginTop: 4,
    },
    debtRoleText: {
        fontSize: 10,
        color: colors.textMuted,
        textTransform: 'uppercase',
        fontWeight: '700',
    },
    debtFlowCol: {
        alignItems: 'center',
        paddingHorizontal: 8,
    },
    debtAmountBig: {
        fontSize: 16,
        fontWeight: '900',
        marginBottom: 2,
    },
    debtArrowRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
    },
    debtArrowLine: {
        width: 24,
        height: 2,
        backgroundColor: colors.border,
    },
    debtNoticeBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        marginTop: 10,
    },

    // Standings
    standingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    standingMemberInfo: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        flex: 1,
    },
    standingMemberName: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.text,
    },
    standingMemberSub: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 1,
    },
    standingNetText: {
        fontSize: 14,
        fontWeight: '900',
    },
    standingNetSub: {
        fontSize: 10,
        color: colors.textMuted,
        textTransform: 'uppercase',
        fontWeight: '700',
    },

    // Spending Tab
    spendingStatsCard: {
        backgroundColor: colors.card,
        borderRadius: 16,
        elevation: 1,
        borderWidth: isDark ? 1 : 0,
        borderColor: colors.border,
        paddingVertical: 14,
        marginBottom: 4,
    },
    spendingStatsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-around',
    },
    spendingStatBox: {
        alignItems: 'center',
        flex: 1,
    },
    spendingStatLabel: {
        fontSize: 10,
        fontWeight: '800',
        color: colors.textSecondary,
        letterSpacing: 0.5,
    },
    spendingStatValue: {
        fontSize: 17,
        fontWeight: '900',
        color: colors.primary,
        marginTop: 2,
    },
    spendingStatDivider: {
        width: 1,
        height: 28,
        backgroundColor: colors.divider,
    },
    memberSpendingCard: {
        backgroundColor: colors.card,
        borderRadius: 16,
        elevation: 1,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 14,
        marginBottom: 10,
    },
    memberSpendingCardUser: {
        borderColor: colors.primary,
    },
    memberSpendingHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    memberSpendingName: {
        fontSize: 14,
        fontWeight: '800',
        color: colors.text,
    },
    memberSpendingSub: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 1,
    },
    memberSpendingPaidAmount: {
        fontSize: 16,
        fontWeight: '900',
        color: colors.text,
    },
    memberSpendingPaidLabel: {
        fontSize: 10,
        color: colors.textMuted,
        textTransform: 'uppercase',
        fontWeight: '700',
    },
    youBadge: {
        backgroundColor: colors.primary,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 6,
    },
    youBadgeText: {
        fontSize: 9,
        fontWeight: '900',
        color: '#ffffff',
    },
    netStatusPill: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    netStatusPillText: {
        fontSize: 11,
        fontWeight: '800',
    },
    memberCategoryRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 4,
        gap: 8,
    },
    catIconCircleSmall: {
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
    },
    catNameText: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.text,
        flex: 1,
    },
    catCountText: {
        fontSize: 11,
        color: colors.textSecondary,
        marginRight: 6,
    },
    catAmountText: {
        fontSize: 13,
        fontWeight: '800',
        color: colors.text,
    },

    // Expenses Tab
    expenseListCard: { backgroundColor: colors.card, borderRadius: 16, elevation: 1, paddingVertical: 4, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    expenseItem: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 12, paddingVertical: 10 },
    expenseIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginRight: 10, marginTop: 2 },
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

    // Expense Detail Modal
    detailHeroIconCircle: {
        width: 60,
        height: 60,
        borderRadius: 30,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 8,
    },
    categoryBadgePill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 12,
    },
    categoryBadgeText: {
        fontSize: 11,
        fontWeight: '800',
    },
    detailRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 4,
    },
    detailLabel: {
        fontSize: 12,
        color: colors.textSecondary,
        fontWeight: '600',
    },
    detailValue: {
        fontSize: 13,
        color: colors.text,
        fontWeight: '600',
    },
    detailNotesCard: {
        backgroundColor: colors.surfaceVariant,
        padding: 12,
        borderRadius: 12,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: colors.border,
    },
    detailSplitItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 8,
    },
    detailSplitName: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.text,
    },
    detailSplitRole: {
        fontSize: 11,
        color: colors.textSecondary,
    },
    detailSplitAmount: {
        fontSize: 13,
        fontWeight: '800',
        color: colors.text,
    },
    statusBadge: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 6,
    },
    statusBadgeSettled: {
        backgroundColor: isDark ? '#052e16' : '#e8f5e9',
    },
    statusBadgePending: {
        backgroundColor: isDark ? '#451a03' : '#fff7ed',
    },
    statusBadgeText: {
        fontSize: 10,
        fontWeight: '800',
    },
    settleActionBtn: {
        backgroundColor: colors.primary,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        marginLeft: 4,
    },
    settleActionBtnText: {
        fontSize: 10,
        fontWeight: '800',
        color: '#ffffff',
    },

    // Category Select Chips (in Add Expense)
    categorySelectChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: colors.surfaceVariant,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
    },
    categorySelectChipText: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.textSecondary,
    },

    // Group info modal
    codeBox: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff', paddingHorizontal: 20, paddingVertical: 14, borderRadius: 12, marginBottom: 10 },
    codeText: { fontSize: 22, fontWeight: '900', color: colors.primary, letterSpacing: 4 },
    memberRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
    memberAvatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
    memberAvatarSmall: {
        width: 28,
        height: 28,
        borderRadius: 14,
        backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff',
        alignItems: 'center',
        justifyContent: 'center',
    },
    memberAvatarSmallText: {
        fontSize: 12,
        fontWeight: '900',
        color: colors.primary,
    },
    memberAvatarTiny: {
        width: 22,
        height: 22,
        borderRadius: 11,
        backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff',
        alignItems: 'center',
        justifyContent: 'center',
    },
    memberAvatarTinyText: {
        fontSize: 10,
        fontWeight: '900',
        color: colors.primary,
    },
    memberAvatarText: {
        fontSize: 14,
        fontWeight: '900',
        color: colors.primary,
    },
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
  onPress: (expense: GroupExpense) => void;
  onLongPress: (expense: GroupExpense) => void;
  onSettleSplit: (expense: GroupExpense, memberUid: string) => void;
  formatDate: (timestamp: number) => string;
}

const GroupExpenseItem = React.memo(function GroupExpenseItem({
  expense,
  currentUserId,
  isLast,
  onPress,
  onLongPress,
  onSettleSplit,
  formatDate,
}: GroupExpenseItemProps) {
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createGroupsStyles(colors, isDark), [colors, isDark]);

  const catMeta = getCategoryMeta(expense.category);
  const isMyExpense = expense.paidBy === currentUserId;
  const mySplit = expense.splits.find((s) => s.uid === currentUserId);
  const iOweSomething = !isMyExpense && mySplit && !mySplit.isPaid;

  return (
    <View key={expense.id}>
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => onPress(expense)}
        onLongPress={() => (isMyExpense ? onLongPress(expense) : undefined)}
        style={styles.expenseItem}
      >
        <View
          style={[
            styles.expenseIcon,
            { backgroundColor: catMeta.color + (isDark ? '30' : '18') },
          ]}
        >
          <MaterialCommunityIcons name={catMeta.icon} size={20} color={catMeta.color} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.expenseTitle}>{expense.title}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={styles.expenseDesc}>
              {isMyExpense ? 'You paid' : `${expense.paidByName} paid`} • {formatDate(expense.createdAt)}
            </Text>
            {expense.note && expense.note.trim().length > 0 && (
              <MaterialCommunityIcons name="note-text-outline" size={12} color={colors.textSecondary} />
            )}
          </View>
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
    const insets = useSafeAreaInsets();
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
    const [detailTab, setDetailTab] = useState<'expenses' | 'balances' | 'spending'>('expenses');

    // Expense detail modal
    const [selectedExpenseForDetail, setSelectedExpenseForDetail] = useState<GroupExpense | null>(null);
    const [showExpenseDetailModal, setShowExpenseDetailModal] = useState(false);

    // Add expense form
    const [expenseTitle, setExpenseTitle] = useState('');
    const [expenseAmount, setExpenseAmount] = useState('');
    const [expenseCategory, setExpenseCategory] = useState(GROUP_CATEGORIES[0].name);
    const [expenseNote, setExpenseNote] = useState('');
    const [selectedSplitMembers, setSelectedSplitMembers] = useState<string[]>([]);

    const isMounted = useRef(true);
    const expenseUnsubRef = useRef<(() => void) | null>(null);

    useEffect(() => {
        isMounted.current = true;
        return () => { isMounted.current = false; };
    }, []);

    // ─── Subscribe & Fetch Groups ────────────────────────────────
    const refreshGroups = useCallback(async () => {
        if (!user) {
            setGroups([]);
            setIsLoading(false);
            setRefreshing(false);
            return;
        }
        try {
            const fetched = await getMyGroupsOnce(user.uid, user.email);
            if (isMounted.current) {
                setGroups(fetched);
            }
        } catch (e) {
            console.warn('Manual fetch groups error:', e);
        } finally {
            if (isMounted.current) {
                setIsLoading(false);
                setRefreshing(false);
            }
        }
    }, [user]);

    useFocusEffect(
        useCallback(() => {
            if (!user) {
                setGroups([]);
                setIsLoading(false);
                setRefreshing(false);
                return;
            }

            // Safety timeout: prevent full-screen loader from freezing if Firestore is connecting
            const safetyTimer = setTimeout(() => {
                if (isMounted.current) {
                    setIsLoading(false);
                }
            }, 3000);

            const unsubscribe = subscribeToMyGroups((fetchedGroups) => {
                if (isMounted.current) {
                    clearTimeout(safetyTimer);
                    setGroups(fetchedGroups);
                    setIsLoading(false);
                    setRefreshing(false);
                }
            }, user.uid, user.email);

            return () => {
                clearTimeout(safetyTimer);
                unsubscribe();
            };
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

    const memberSpendingSummary: MemberSpendingSummary[] = useMemo(() => {
        if (!selectedGroup) return [];
        return calculateMemberSpendingSummary(selectedGroup.members, groupExpenses);
    }, [selectedGroup, groupExpenses]);

    // ─── Handlers ────────────────────────────────────────────────
    const onRefresh = useCallback(async () => {
        setRefreshing(true);
        await refreshGroups();
    }, [refreshGroups]);

    const handleCreateGroup = async () => {
        if (!newGroupName.trim()) {
            Alert.alert('Oops', 'Give your group a name!');
            return;
        }
        setIsSubmitting(true);
        try {
            const created = await createGroup(
                newGroupName.trim(),
                selectedEmoji,
                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
            );
            if (isMounted.current) {
                setGroups(prev => [created, ...prev.filter(g => g.id !== created.id)]);
                setIsLoading(false);
                setShowCreateModal(false);
                setNewGroupName('');
                setSelectedEmoji('👥');
            }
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
            const joined = await joinGroupByCode(
                joinCode,
                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
            );
            if (isMounted.current) {
                const wasAlreadyInList = groups.some(g => g.id === joined.id);
                setGroups(prev => [joined, ...prev.filter(g => g.id !== joined.id)]);
                setIsLoading(false);
                setShowJoinModal(false);
                setJoinCode('');
                toast(wasAlreadyInList ? 'Group already in list!' : 'Joined group!');
            }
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
                        if (selectedExpenseForDetail?.id === expense.id) {
                            setShowExpenseDetailModal(false);
                            setSelectedExpenseForDetail(null);
                        }
                        toast('Expense deleted');
                    } catch (e: any) { Alert.alert('Error', e.message); }
                },
            },
        ]);
    }, [selectedExpenseForDetail]);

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
        setExpenseCategory(GROUP_CATEGORIES[0].name);
        setExpenseNote('');
        setSelectedSplitMembers([]);
    };

    const openGroupDetail = useCallback((group: Group) => {
        setSelectedGroup(group);
        setSelectedSplitMembers(group.memberUids);
        setDetailTab('expenses');
        setShowGroupDetail(true);
    }, []);

    const openAddExpense = useCallback(() => {
        if (selectedGroup) {
            setSelectedSplitMembers(selectedGroup.memberUids);
        }
        setExpenseCategory(GROUP_CATEGORIES[0].name);
        setShowAddExpense(true);
    }, [selectedGroup]);

    const openExpenseDetail = useCallback((expense: GroupExpense) => {
        setSelectedExpenseForDetail(expense);
        setShowExpenseDetailModal(true);
    }, []);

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
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => setShowCreateModal(false)} />
                    <View style={[styles.bottomSheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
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
                </KeyboardAvoidingView>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── JOIN GROUP MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showJoinModal} animationType="slide" transparent onRequestClose={() => setShowJoinModal(false)}>
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => setShowJoinModal(false)} />
                    <View style={[styles.bottomSheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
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
                </KeyboardAvoidingView>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── GROUP DETAIL MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal
                visible={showGroupDetail}
                animationType="slide"
                transparent={false}
                onRequestClose={() => { setShowGroupDetail(false); setSelectedGroup(null); }}
            >
                {selectedGroup && (
                    <View style={[styles.fullScreenModal, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
                        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.surface} />
                        
                        {/* Header with Safe Area Navigation */}
                        <View style={styles.detailHeader}>
                            <TouchableOpacity
                                onPress={() => { setShowGroupDetail(false); setSelectedGroup(null); }}
                                style={styles.detailHeaderBackBtn}
                                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                            >
                                <MaterialCommunityIcons name="arrow-left" size={24} color={colors.text} />
                            </TouchableOpacity>
                            <View style={styles.detailHeaderTitleBox}>
                                <Text style={styles.detailHeaderTitle} numberOfLines={1}>
                                    {selectedGroup.emoji} {selectedGroup.name}
                                </Text>
                                <Text style={styles.detailHeaderSubtitle}>
                                    {selectedGroup.members.length} members • Invite: {selectedGroup.inviteCode}
                                </Text>
                            </View>
                            <TouchableOpacity
                                onPress={() => setShowGroupInfo(true)}
                                style={styles.detailHeaderInfoBtn}
                                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                            >
                                <MaterialCommunityIcons name="information-outline" size={24} color={colors.text} />
                            </TouchableOpacity>
                        </View>

                        {/* Segmented Detail Tabs */}
                        <View style={styles.tabContainer}>
                            <TouchableOpacity
                                onPress={() => setDetailTab('expenses')}
                                style={[styles.tabBtn, detailTab === 'expenses' && styles.tabBtnActive]}
                            >
                                <MaterialCommunityIcons
                                    name="receipt-text-outline"
                                    size={16}
                                    color={detailTab === 'expenses' ? colors.primary : colors.textSecondary}
                                />
                                <Text style={[styles.tabBtnText, detailTab === 'expenses' && styles.tabBtnTextActive]}>
                                    Expenses ({groupExpenses.length})
                                </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                onPress={() => setDetailTab('balances')}
                                style={[styles.tabBtn, detailTab === 'balances' && styles.tabBtnActive]}
                            >
                                <MaterialCommunityIcons
                                    name="scale-balance"
                                    size={16}
                                    color={detailTab === 'balances' ? colors.primary : colors.textSecondary}
                                />
                                <Text style={[styles.tabBtnText, detailTab === 'balances' && styles.tabBtnTextActive]}>
                                    Who Owes Whom
                                </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                onPress={() => setDetailTab('spending')}
                                style={[styles.tabBtn, detailTab === 'spending' && styles.tabBtnActive]}
                            >
                                <MaterialCommunityIcons
                                    name="chart-box-outline"
                                    size={16}
                                    color={detailTab === 'spending' ? colors.primary : colors.textSecondary}
                                />
                                <Text style={[styles.tabBtnText, detailTab === 'spending' && styles.tabBtnTextActive]}>
                                    Spending
                                </Text>
                            </TouchableOpacity>
                        </View>

                        <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
                            {/* ─── TAB 1: EXPENSES LIST ─── */}
                            {detailTab === 'expenses' && (
                                <View style={{ marginHorizontal: 12, marginBottom: 16 }}>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingHorizontal: 2 }}>
                                        <Text style={styles.sectionLabel}>SHARED EXPENSES</Text>
                                        <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                                            ₹{(selectedGroup.totalExpenses || 0).toFixed(0)} total
                                        </Text>
                                    </View>

                                    {groupExpenses.length === 0 ? (
                                        <Card style={styles.emptyExpenseCard}>
                                            <View style={{ padding: 32, alignItems: 'center' }}>
                                                <View style={styles.emptyExpenseIconCircle}>
                                                    <MaterialCommunityIcons name="receipt-text-plus" size={38} color={colors.primary} />
                                                </View>
                                                <Text variant="titleMedium" style={{ fontWeight: '800', color: colors.text, marginBottom: 6, textAlign: 'center' }}>
                                                    No Shared Expenses Yet
                                                </Text>
                                                <Text variant="bodySmall" style={{ textAlign: 'center', color: colors.textSecondary, marginBottom: 20, lineHeight: 18, maxWidth: 280 }}>
                                                    Add your first bill, dinner, or shared purchase to automatically track balances and see who owes whom.
                                                </Text>
                                                <Button
                                                    mode="contained"
                                                    buttonColor={colors.primary}
                                                    icon="plus"
                                                    onPress={openAddExpense}
                                                    style={{ borderRadius: 12 }}
                                                    contentStyle={{ paddingHorizontal: 8, height: 44 }}
                                                >
                                                    Add First Expense
                                                </Button>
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
                                                    onPress={openExpenseDetail}
                                                    onLongPress={handleDeleteExpense}
                                                    onSettleSplit={handleSettleSplit}
                                                    formatDate={formatDate}
                                                />
                                            ))}
                                        </Card>
                                    )}

                                    {groupExpenses.length > 0 && (
                                        <Text style={{ textAlign: 'center', color: colors.textMuted, fontSize: 11, marginTop: 12 }}>
                                            Tap any expense to view full breakdown, settled status & notes
                                        </Text>
                                    )}
                                </View>
                            )}

                            {/* ─── TAB 2: WHO OWES WHOM ─── */}
                            {detailTab === 'balances' && (
                                <View style={{ marginHorizontal: 12, marginBottom: 24 }}>
                                    <Text style={styles.sectionLabel}>OUTSTANDING SETTLEMENTS</Text>

                                    {groupBalances.length === 0 ? (
                                        <Card style={styles.emptyExpenseCard}>
                                            <View style={{ padding: 32, alignItems: 'center' }}>
                                                <View style={[styles.emptyExpenseIconCircle, { backgroundColor: isDark ? '#052e16' : '#ecfdf5' }]}>
                                                    <MaterialCommunityIcons name="check-decagram-outline" size={40} color={isDark ? '#34d399' : '#059669'} />
                                                </View>
                                                <Text variant="titleMedium" style={{ fontWeight: '800', color: colors.text, marginBottom: 6, textAlign: 'center' }}>
                                                    All Settled Up!
                                                </Text>
                                                <Text variant="bodySmall" style={{ textAlign: 'center', color: colors.textSecondary, lineHeight: 18 }}>
                                                    {groupExpenses.length === 0
                                                        ? 'No expenses have been recorded yet.'
                                                        : 'No one owes anything in this group right now 🎉'}
                                                </Text>
                                            </View>
                                        </Card>
                                    ) : (
                                        <View style={{ gap: 10 }}>
                                            {groupBalances.map((bal, idx) => {
                                                const isYouPaying = bal.from === currentUserId;
                                                const isYouReceiving = bal.to === currentUserId;
                                                return (
                                                    <Card
                                                        key={idx}
                                                        style={[
                                                            styles.debtCard,
                                                            isYouPaying && { borderColor: colors.error, borderWidth: 1.5 },
                                                            isYouReceiving && { borderColor: colors.success, borderWidth: 1.5 },
                                                        ]}
                                                    >
                                                        <View style={styles.debtCardInner}>
                                                            <View style={styles.debtPersonCol}>
                                                                <View style={[styles.memberAvatar, { backgroundColor: isYouPaying ? (isDark ? '#450a0a' : '#ffebee') : colors.surfaceVariant }]}>
                                                                    <Text style={[styles.memberAvatarText, isYouPaying && { color: colors.error }]}>
                                                                        {(isYouPaying ? 'Y' : (bal.fromName || 'U'))[0].toUpperCase()}
                                                                    </Text>
                                                                </View>
                                                                <Text style={[styles.debtPersonName, isYouPaying && { color: colors.error, fontWeight: '800' }]} numberOfLines={1}>
                                                                    {isYouPaying ? 'You' : bal.fromName}
                                                                </Text>
                                                                <Text style={styles.debtRoleText}>owes</Text>
                                                            </View>

                                                            <View style={styles.debtFlowCol}>
                                                                <Text style={[styles.debtAmountBig, { color: isYouPaying ? colors.error : isYouReceiving ? colors.success : colors.text }]}>
                                                                    {formatCurrency(bal.amount)}
                                                                </Text>
                                                                <View style={styles.debtArrowRow}>
                                                                    <View style={styles.debtArrowLine} />
                                                                    <MaterialCommunityIcons
                                                                        name="arrow-right"
                                                                        size={18}
                                                                        color={isYouPaying ? colors.error : isYouReceiving ? colors.success : colors.textMuted}
                                                                    />
                                                                </View>
                                                            </View>

                                                            <View style={styles.debtPersonCol}>
                                                                <View style={[styles.memberAvatar, { backgroundColor: isYouReceiving ? (isDark ? '#052e16' : '#ecfdf5') : colors.surfaceVariant }]}>
                                                                    <Text style={[styles.memberAvatarText, isYouReceiving && { color: colors.success }]}>
                                                                        {(isYouReceiving ? 'Y' : (bal.toName || 'U'))[0].toUpperCase()}
                                                                    </Text>
                                                                </View>
                                                                <Text style={[styles.debtPersonName, isYouReceiving && { color: colors.success, fontWeight: '800' }]} numberOfLines={1}>
                                                                    {isYouReceiving ? 'You' : bal.toName}
                                                                </Text>
                                                                <Text style={styles.debtRoleText}>gets</Text>
                                                            </View>
                                                        </View>

                                                        {(isYouPaying || isYouReceiving) && (
                                                            <View style={[styles.debtNoticeBanner, { backgroundColor: isYouPaying ? (isDark ? '#450a0a' : '#fff1f2') : (isDark ? '#052e16' : '#f0fdf4') }]}>
                                                                <MaterialCommunityIcons
                                                                    name={isYouPaying ? "alert-circle-outline" : "hand-coin-outline"}
                                                                    size={14}
                                                                    color={isYouPaying ? colors.error : colors.success}
                                                                />
                                                                <Text style={{ fontSize: 11, fontWeight: '700', color: isYouPaying ? colors.error : colors.success, flex: 1 }}>
                                                                    {isYouPaying
                                                                        ? `You owe ${bal.toName} ${formatCurrency(bal.amount)}`
                                                                        : `${bal.fromName} owes you ${formatCurrency(bal.amount)}`}
                                                                </Text>
                                                            </View>
                                                        )}
                                                    </Card>
                                                );
                                            })}
                                        </View>
                                    )}

                                    {/* Member Net Standings section */}
                                    <Text style={[styles.sectionLabel, { marginTop: 20 }]}>MEMBER NET BALANCES</Text>
                                    <Card style={styles.balancesCard}>
                                        {memberSpendingSummary.map((m, idx) => (
                                            <View key={m.uid}>
                                                <View style={styles.standingRow}>
                                                    <View style={styles.standingMemberInfo}>
                                                        <View style={styles.memberAvatarSmall}>
                                                            <Text style={styles.memberAvatarSmallText}>
                                                                {(m.displayName || 'U')[0].toUpperCase()}
                                                            </Text>
                                                        </View>
                                                        <View>
                                                            <Text style={styles.standingMemberName}>
                                                                {m.uid === currentUserId ? `${m.displayName} (You)` : m.displayName}
                                                            </Text>
                                                            <Text style={styles.standingMemberSub}>
                                                                Paid {formatCurrency(m.totalPaid)} • Share {formatCurrency(m.totalShare)}
                                                            </Text>
                                                        </View>
                                                    </View>
                                                    <View style={{ alignItems: 'flex-end' }}>
                                                        <Text
                                                            style={[
                                                                styles.standingNetText,
                                                                {
                                                                    color: m.netBalance > 0
                                                                        ? colors.success
                                                                        : m.netBalance < 0
                                                                        ? colors.error
                                                                        : colors.textSecondary,
                                                                },
                                                            ]}
                                                        >
                                                            {m.netBalance > 0 ? `+${formatCurrency(m.netBalance)}` : m.netBalance < 0 ? `-${formatCurrency(m.netBalance)}` : 'Settled'}
                                                        </Text>
                                                        <Text style={styles.standingNetSub}>
                                                            {m.netBalance > 0 ? 'gets back' : m.netBalance < 0 ? 'owes' : 'balanced'}
                                                        </Text>
                                                    </View>
                                                </View>
                                                {idx < memberSpendingSummary.length - 1 && <Divider style={{ marginLeft: 44, backgroundColor: colors.divider }} />}
                                            </View>
                                        ))}
                                    </Card>
                                </View>
                            )}

                            {/* ─── TAB 3: SPENDING & CATEGORY BREAKDOWN ─── */}
                            {detailTab === 'spending' && (
                                <View style={{ marginHorizontal: 12, marginBottom: 24 }}>
                                    {/* Total stats card */}
                                    <Card style={styles.spendingStatsCard}>
                                        <View style={styles.spendingStatsRow}>
                                            <View style={styles.spendingStatBox}>
                                                <Text style={styles.spendingStatLabel}>TOTAL SPENT</Text>
                                                <Text style={styles.spendingStatValue}>₹{(selectedGroup.totalExpenses || 0).toFixed(0)}</Text>
                                            </View>
                                            <View style={styles.spendingStatDivider} />
                                            <View style={styles.spendingStatBox}>
                                                <Text style={styles.spendingStatLabel}>PER PERSON AVG</Text>
                                                <Text style={styles.spendingStatValue}>
                                                    ₹{selectedGroup.members.length > 0
                                                        ? ((selectedGroup.totalExpenses || 0) / selectedGroup.members.length).toFixed(0)
                                                        : '0'}
                                                </Text>
                                            </View>
                                            <View style={styles.spendingStatDivider} />
                                            <View style={styles.spendingStatBox}>
                                                <Text style={styles.spendingStatLabel}>EXPENSES</Text>
                                                <Text style={styles.spendingStatValue}>{groupExpenses.length}</Text>
                                            </View>
                                        </View>
                                    </Card>

                                    <Text style={[styles.sectionLabel, { marginTop: 16 }]}>WHO SPENT ON WHAT</Text>

                                    {memberSpendingSummary.map((member) => {
                                        const isUser = member.uid === currentUserId;
                                        const totalExp = selectedGroup.totalExpenses || 0;
                                        const paidRatio = totalExp > 0 ? Math.min(1, Math.max(0, member.totalPaid / totalExp)) : 0;

                                        return (
                                            <Card key={member.uid} style={[styles.memberSpendingCard, isUser && styles.memberSpendingCardUser]}>
                                                <View style={styles.memberSpendingHeader}>
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                                                        <View style={[styles.memberAvatar, { backgroundColor: isUser ? colors.primary : (isDark ? colors.surfaceVariant : '#f0e6ff') }]}>
                                                            <Text style={[styles.memberAvatarText, { color: isUser ? '#ffffff' : colors.primary }]}>
                                                                {(member.displayName || 'U')[0].toUpperCase()}
                                                            </Text>
                                                        </View>
                                                        <View style={{ flex: 1 }}>
                                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                                <Text style={styles.memberSpendingName} numberOfLines={1}>
                                                                    {isUser ? `${member.displayName} (You)` : member.displayName}
                                                                </Text>
                                                                {isUser && (
                                                                    <View style={styles.youBadge}>
                                                                        <Text style={styles.youBadgeText}>YOU</Text>
                                                                    </View>
                                                                )}
                                                            </View>
                                                            <Text style={styles.memberSpendingSub}>
                                                                Share of group: ₹{member.totalShare.toFixed(0)}
                                                            </Text>
                                                        </View>
                                                    </View>

                                                    <View style={{ alignItems: 'flex-end' }}>
                                                        <Text style={styles.memberSpendingPaidAmount}>
                                                            ₹{member.totalPaid.toFixed(0)}
                                                        </Text>
                                                        <Text style={styles.memberSpendingPaidLabel}>Total Paid</Text>
                                                    </View>
                                                </View>

                                                {/* Progress bar of group spending */}
                                                <View style={{ marginTop: 10, marginBottom: 8 }}>
                                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                                                        <Text style={{ fontSize: 10, color: colors.textSecondary, fontWeight: '600' }}>
                                                            Contribution to total
                                                        </Text>
                                                        <Text style={{ fontSize: 10, color: colors.textSecondary, fontWeight: '700' }}>
                                                            {(paidRatio * 100).toFixed(0)}%
                                                        </Text>
                                                    </View>
                                                    <ProgressBar
                                                        progress={paidRatio}
                                                        color={isUser ? colors.primary : (isDark ? '#818cf8' : '#6366f1')}
                                                        style={{ height: 6, borderRadius: 3, backgroundColor: colors.surfaceVariant }}
                                                    />
                                                </View>

                                                {/* Net balance pill */}
                                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, marginBottom: 10 }}>
                                                    <Text style={{ fontSize: 11, color: colors.textSecondary }}>Net Status:</Text>
                                                    <View style={[
                                                        styles.netStatusPill,
                                                        {
                                                            backgroundColor: member.netBalance > 0
                                                                ? (isDark ? '#052e16' : '#ecfdf5')
                                                                : member.netBalance < 0
                                                                ? (isDark ? '#450a0a' : '#fff1f2')
                                                                : colors.surfaceVariant,
                                                        }
                                                    ]}>
                                                        <Text style={[
                                                            styles.netStatusPillText,
                                                            {
                                                                color: member.netBalance > 0
                                                                    ? colors.success
                                                                    : member.netBalance < 0
                                                                    ? colors.error
                                                                    : colors.textSecondary,
                                                            }
                                                        ]}>
                                                            {member.netBalance > 0
                                                                ? `+₹${member.netBalance.toFixed(0)} (Gets back)`
                                                                : member.netBalance < 0
                                                                ? `-₹${Math.abs(member.netBalance).toFixed(0)} (Owes)`
                                                                : 'Settled up'}
                                                        </Text>
                                                    </View>
                                                </View>

                                                <Divider style={{ marginVertical: 8, backgroundColor: colors.divider }} />

                                                {/* Category list for this member */}
                                                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.textSecondary, letterSpacing: 0.5, marginBottom: 8, textTransform: 'uppercase' }}>
                                                    Paid For By {isUser ? 'You' : member.displayName.split(' ')[0]}
                                                </Text>

                                                {member.categories.length === 0 ? (
                                                    <Text style={{ fontSize: 12, color: colors.textMuted, fontStyle: 'italic', paddingVertical: 4 }}>
                                                        No expenses paid by this member yet.
                                                    </Text>
                                                ) : (
                                                    <View style={{ gap: 6 }}>
                                                        {member.categories.map((catItem) => {
                                                            const catMeta = getCategoryMeta(catItem.category);
                                                            return (
                                                                <View key={catItem.category} style={styles.memberCategoryRow}>
                                                                    <View style={[styles.catIconCircleSmall, { backgroundColor: catMeta.color + (isDark ? '30' : '18') }]}>
                                                                        <MaterialCommunityIcons name={catMeta.icon} size={15} color={catMeta.color} />
                                                                    </View>
                                                                    <Text style={styles.catNameText} numberOfLines={1}>
                                                                        {catMeta.name}
                                                                    </Text>
                                                                    <Text style={styles.catCountText}>
                                                                        {catItem.count} {catItem.count === 1 ? 'bill' : 'bills'}
                                                                    </Text>
                                                                    <Text style={styles.catAmountText}>
                                                                        ₹{catItem.amount.toFixed(0)}
                                                                    </Text>
                                                                </View>
                                                            );
                                                        })}
                                                    </View>
                                                )}
                                            </Card>
                                        );
                                    })}
                                </View>
                            )}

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
            {/* ─── EXPENSE DETAIL MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal
                visible={showExpenseDetailModal}
                animationType="slide"
                transparent
                onRequestClose={() => {
                    setShowExpenseDetailModal(false);
                    setSelectedExpenseForDetail(null);
                }}
            >
                <Pressable
                    style={styles.modalBackdrop}
                    onPress={() => {
                        setShowExpenseDetailModal(false);
                        setSelectedExpenseForDetail(null);
                    }}
                />
                <View style={[styles.bottomSheetTall, { paddingBottom: Math.max(insets.bottom, 20) }]}>
                    <View style={styles.handleBar} />

                    {selectedExpenseForDetail && (() => {
                        const exp = selectedExpenseForDetail;
                        const catMeta = getCategoryMeta(exp.category);
                        const isMyExp = exp.paidBy === currentUserId;

                        return (
                            <ScrollView showsVerticalScrollIndicator={false}>
                                {/* Top Hero: Icon, Category Pill, Title, Amount */}
                                <View style={{ alignItems: 'center', marginBottom: 16 }}>
                                    <View style={[styles.detailHeroIconCircle, { backgroundColor: catMeta.color + (isDark ? '30' : '18') }]}>
                                        <MaterialCommunityIcons name={catMeta.icon} size={30} color={catMeta.color} />
                                    </View>
                                    <View style={[styles.categoryBadgePill, { backgroundColor: catMeta.color + (isDark ? '25' : '15') }]}>
                                        <MaterialCommunityIcons name={catMeta.icon} size={12} color={catMeta.color} style={{ marginRight: 4 }} />
                                        <Text style={[styles.categoryBadgeText, { color: catMeta.color }]}>
                                            {catMeta.name}
                                        </Text>
                                    </View>
                                    <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text, textAlign: 'center', marginTop: 4 }}>
                                        {exp.title}
                                    </Text>
                                    <Text variant="headlineMedium" style={{ fontWeight: '900', color: colors.text, marginTop: 2 }}>
                                        ₹{exp.amount.toFixed(2)}
                                    </Text>
                                </View>

                                <Divider style={{ marginBottom: 12, backgroundColor: colors.divider }} />

                                {/* Metadata list */}
                                <View style={{ gap: 8, marginBottom: 14 }}>
                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Paid By</Text>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <View style={[styles.memberAvatarTiny, { backgroundColor: isMyExp ? colors.primary : colors.surfaceVariant }]}>
                                                <Text style={[styles.memberAvatarTinyText, isMyExp && { color: '#ffffff' }]}>
                                                    {(isMyExp ? 'Y' : (exp.paidByName || 'U'))[0].toUpperCase()}
                                                </Text>
                                            </View>
                                            <Text style={[styles.detailValue, { fontWeight: '700' }]}>
                                                {isMyExp ? `${exp.paidByName} (You)` : exp.paidByName}
                                            </Text>
                                        </View>
                                    </View>

                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Date & Time</Text>
                                        <Text style={styles.detailValue}>
                                            {formatTxDateTime(exp.createdAt)}
                                        </Text>
                                    </View>

                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Total Share Per Person</Text>
                                        <Text style={[styles.detailValue, { color: colors.primary, fontWeight: '700' }]}>
                                            ₹{(exp.amount / exp.splits.length).toFixed(2)}
                                        </Text>
                                    </View>
                                </View>

                                {/* Notes (matching transaction details) */}
                                {exp.note && exp.note.trim().length > 0 ? (
                                    <View style={styles.detailNotesCard}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                            <MaterialCommunityIcons name="note-text-outline" size={14} color={colors.primary} />
                                            <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary, textTransform: 'uppercase' }}>
                                                Notes
                                            </Text>
                                        </View>
                                        <Text style={{ fontSize: 13, color: colors.text, fontStyle: 'italic', lineHeight: 18 }}>
                                            {`"${exp.note}"`}
                                        </Text>
                                    </View>
                                ) : null}

                                {/* Split Breakdown */}
                                <View style={{ marginTop: 8, marginBottom: 16 }}>
                                    <Text style={[styles.sectionLabel, { marginLeft: 0 }]}>
                                        SPLIT BREAKDOWN ({exp.splits.length} MEMBERS)
                                    </Text>
                                    <Card style={styles.balancesCard}>
                                        {exp.splits.map((split, sIdx) => {
                                            const isYou = split.uid === currentUserId;
                                            const canSettle = isMyExp && !split.isPaid && split.uid !== currentUserId;
                                            return (
                                                <View key={split.uid}>
                                                    <View style={styles.detailSplitItem}>
                                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                                                            <View style={[styles.memberAvatarSmall, isYou && { backgroundColor: colors.primary }]}>
                                                                <Text style={[styles.memberAvatarSmallText, isYou && { color: '#ffffff' }]}>
                                                                    {(isYou ? 'Y' : (split.displayName || 'U'))[0].toUpperCase()}
                                                                </Text>
                                                            </View>
                                                            <View style={{ flex: 1 }}>
                                                                <Text style={[styles.detailSplitName, isYou && { fontWeight: '800', color: colors.primary }]}>
                                                                    {isYou ? `${split.displayName} (You)` : split.displayName}
                                                                </Text>
                                                                <Text style={styles.detailSplitRole}>
                                                                    {split.uid === exp.paidBy ? 'Payer' : split.isPaid ? 'Settled' : 'Owes payer'}
                                                                </Text>
                                                            </View>
                                                        </View>

                                                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                                                            <Text style={styles.detailSplitAmount}>
                                                                ₹{split.amount.toFixed(2)}
                                                            </Text>
                                                            <View style={[styles.statusBadge, split.isPaid ? styles.statusBadgeSettled : styles.statusBadgePending]}>
                                                                <Text style={[styles.statusBadgeText, { color: split.isPaid ? colors.success : '#f59e0b' }]}>
                                                                    {split.isPaid ? '✓ Settled' : '⏳ Pending'}
                                                                </Text>
                                                            </View>
                                                        </View>

                                                        {canSettle && (
                                                            <TouchableOpacity
                                                                onPress={async () => {
                                                                    await handleSettleSplit(exp, split.uid);
                                                                    setSelectedExpenseForDetail(prev => {
                                                                        if (!prev) return null;
                                                                        return {
                                                                            ...prev,
                                                                            splits: prev.splits.map(s => s.uid === split.uid ? { ...s, isPaid: true } : s),
                                                                        };
                                                                    });
                                                                }}
                                                                style={styles.settleActionBtn}
                                                            >
                                                                <Text style={styles.settleActionBtnText}>Mark Paid</Text>
                                                            </TouchableOpacity>
                                                        )}
                                                    </View>
                                                    {sIdx < exp.splits.length - 1 && <Divider style={{ marginLeft: 44, backgroundColor: colors.divider }} />}
                                                </View>
                                            );
                                        })}
                                    </Card>
                                </View>

                                {/* Bottom Action Buttons */}
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                                    {(isMyExp || selectedGroup?.createdBy === currentUserId) && (
                                        <IconButton
                                            icon="trash-can-outline"
                                            iconColor={colors.error}
                                            size={22}
                                            style={{
                                                backgroundColor: isDark ? '#450a0a' : '#ffebee',
                                                borderRadius: 12,
                                                margin: 0,
                                            }}
                                            onPress={() => {
                                                setShowExpenseDetailModal(false);
                                                setSelectedExpenseForDetail(null);
                                                handleDeleteExpense(exp);
                                            }}
                                        />
                                    )}
                                    <Button
                                        mode="outlined"
                                        style={{ flex: 1, borderRadius: 12, borderColor: colors.border }}
                                        textColor={colors.text}
                                        onPress={() => {
                                            setShowExpenseDetailModal(false);
                                            setSelectedExpenseForDetail(null);
                                        }}
                                    >
                                        Close
                                    </Button>
                                </View>
                            </ScrollView>
                        );
                    })()}
                </View>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── ADD EXPENSE MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showAddExpense} animationType="slide" transparent onRequestClose={() => setShowAddExpense(false)}>
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => setShowAddExpense(false)} />
                    <View style={[styles.bottomSheetTall, { paddingBottom: Math.max(insets.bottom, 24) }]}>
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
                                <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 2 }}>
                                    {GROUP_CATEGORIES.map(cat => {
                                        const isSelected = expenseCategory === cat.name;
                                        return (
                                            <TouchableOpacity
                                                key={cat.name}
                                                onPress={() => setExpenseCategory(cat.name)}
                                                style={[
                                                    styles.categorySelectChip,
                                                    isSelected && {
                                                        backgroundColor: cat.color + (isDark ? '35' : '18'),
                                                        borderColor: cat.color,
                                                    },
                                                ]}
                                            >
                                                <View style={[styles.catIconCircleSmall, { backgroundColor: cat.color + (isDark ? '40' : '20') }]}>
                                                    <MaterialCommunityIcons name={cat.icon} size={15} color={cat.color} />
                                                </View>
                                                <Text
                                                    style={[
                                                        styles.categorySelectChipText,
                                                        isSelected && { color: cat.color, fontWeight: '800' },
                                                    ]}
                                                >
                                                    {cat.name}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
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

                            <Text style={[styles.inputLabel, { marginTop: 4 }]}>NOTES (OPTIONAL)</Text>
                            <TextInput
                                style={[styles.textInput, { height: 44 }]}
                                placeholder="e.g. Paid cash, bill split equally..."
                                placeholderTextColor={colors.textMuted}
                                value={expenseNote}
                                onChangeText={setExpenseNote}
                                maxLength={140}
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
                </KeyboardAvoidingView>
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