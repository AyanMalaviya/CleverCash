// src/screens/GroupsScreen.tsx
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    View, StyleSheet, ScrollView, TouchableOpacity, Alert, RefreshControl,
    Modal, Pressable, TextInput, Share, ToastAndroid, Platform, Image,
    StatusBar, useWindowDimensions,
} from 'react-native';
import { Text, Card, FAB, Button, Divider, ActivityIndicator, IconButton, ProgressBar } from 'react-native-paper';
import { GlassSheenOverlay, NativeSwitch, KeyboardModalContainer, getGlassCardStyle } from '../components/ui';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { collection, getDocs } from '@react-native-firebase/firestore';
import { getDb } from '../config/firebase';
import * as ImagePicker from 'expo-image-picker';
import { CategoryIcon } from '../components/CategoryIcon';
import { isCustomIcon, compressCategoryIconForFirestore } from '../utils/categoryIcon';
import { LocalSplitGroupsList } from '../components/LocalSplitGroupsList';
import { ImportIouConfirmResult, ImportIouDebtItem, ImportIouModal } from '../components/ImportIouModal';
import {
    MultiAccountAllocationPicker,
    parseSplitAmountsToAllocations,
} from '../components/MultiAccountAllocationPicker';
import {
    formatAllocatedAccountNames,
    validateAllocations,
} from '../utils/accountAllocations';
import { AppIcon3D } from '../components/AppIcon3D';
import { UpiQrDisplayModal } from '../components/UpiQrDisplayModal';

import {
    Group, GroupExpense, GroupMember, GroupSettings, BannedMember,
    subscribeToMyGroups, subscribeToGroupExpenses,
    createGroup, joinGroupByCode, deleteGroup, leaveGroup,
    restoreGroup, permanentlyDeleteGroup, getRecycleBinGroupsOnce,
    updateUserUpiInAllGroups,
    addGroupExpense, updateGroupExpense, deleteGroupExpense,
    setExpenseSplitSettled, recordGroupSettlement,
    confirmGroupSettlement, declineGroupSettlement,
    calculateGroupBalances, MemberBalance,
    calculateMemberSpendingSummary, MemberSpendingSummary,
    getCurrentUserId, getMyGroupsOnce,
    sendGroupNotification, subscribeToMyGroupNotifications,
    isFirestorePermissionDeniedError,
    onFirestorePermissionDenied,
    isUserGroupAdmin, kickGroupMember, banGroupMember,
    unbanGroupMember, setMemberAdminRole, updateGroupSettings, addMemberToGroup, formatCloudGroupSettlementSummary,
    updateUserNameInAllGroups,
} from '../services/GroupService';
import { saveUserUpiId, getUserUpiId, saveUserCustomDisplayName } from '../services/AuthService';
import { executeUpiPayment, handleUpiFailureRecovery } from '../services/UpiService';
import {
    getAccounts, getCategories, addTransaction, updateTransaction, deleteTransaction, getTransactionById,
    syncGroupBalanceToLocalIou, syncMultipleGroupBalancesToLocalIou,
} from '../database/services';
import {
    CloudSplitLinksMap,
    buildCloudExpenseLinkKey,
    buildCloudSettlementLinkKey,
    buildCloudSplitSettledLinkKey,
    getCloudExpenseRelatedLinks,
    getCloudSplitLinks,
    removeCloudSplitLink,
    removeCloudSplitLinksByKeys,
    setCloudSplitLink,
} from '../services/CloudSplitLinkService';
import { Account, Category } from '../types/database';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { showActionFeedback } from '../services/FeedbackToastService';
import { formatTxDateTime } from '../utils/dateUtils';
import { updateYourNameToAllGroups, updateYourUpiToAllGroups } from '../services/LocalSplitService';
import { pickAndCompressReceipt } from '../services/ReceiptImageService';
import {
    sanitizeText,
    reportRestrictedImage,
    isImageReported,
    unflagImage,
    ReportReason,
    loadReportedImagesCache,
} from '../services/ContentSafetyService';
import {
    GroupCategoryDef,
    GROUP_CATEGORIES,
    LEGACY_EMOJI_MAP,
    getCategoryMeta,
} from '../utils/groupCategories';
export {
    GroupCategoryDef,
    GROUP_CATEGORIES,
    LEGACY_EMOJI_MAP,
    getCategoryMeta,
};


export const formatGroupMemberName = (displayName?: string | null, isCurrentUser?: boolean): string => {
    const clean = (displayName || '').trim() || 'Member';
    if (!isCurrentUser) return clean;
    if (clean.toLowerCase() === 'you') return 'You';
    return `${clean} (You)`;
};


// ─── Emoji palette for group avatars ──────────────────────────────
const GROUP_EMOJIS = ['👥', '🏠', '✈️', '🍕', '🎉', '💼', '🏖️', '🎓', '❤️', '⚽', '🛒', '🎬', '🏋️', '🚗', '🎵', '🍔'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const showToast = (msg: string) => {
    if (Platform.OS === 'android') ToastAndroid.show(msg, ToastAndroid.SHORT);
};

const createGroupsStyles = (colors: AppColors, isDark: boolean, frostedGlass = true) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    topModeBar: {
        flexDirection: 'row',
        marginHorizontal: 16,
        marginTop: 10,
        marginBottom: 6,
        backgroundColor: isDark ? '#1a1a24' : '#f1f5f9',
        borderRadius: 14,
        padding: 4,
        gap: 4,
        borderWidth: 1,
        borderColor: colors.border,
    },
    topModePill: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 9,
        borderRadius: 10,
        gap: 6,
    },
    topModePillActive: {
        backgroundColor: colors.card,
        elevation: 2,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.15,
        shadowRadius: 3,
    },
    topModePillText: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    topModePillTextActive: {
        color: colors.primary,
        fontWeight: '900',
    },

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
        padding: 24,
        alignItems: 'center',
        ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 24, elevated: 'high' }),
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
    summaryCard: { flex: 1, padding: 16, minHeight: 80, justifyContent: 'space-between', ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }) },
    summaryHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    summaryLabelDark: { color: colors.textSecondary, fontWeight: 'bold', fontSize: 11, letterSpacing: 0.5 },
    summaryAmountDark: { color: colors.text, fontWeight: '900', fontSize: 22, marginTop: 4 },

    // Actions
    actionRow: { flexDirection: 'row', paddingHorizontal: 12, marginBottom: 16, gap: 10 },
    actionBtnPrimary: { flex: 1, borderRadius: 12 },
    actionBtnSecondary: { flex: 1, borderRadius: 12, borderColor: colors.border, backgroundColor: isDark ? colors.surfaceElevated : colors.surface, borderWidth: 1 },
    actionBtnContent: { height: 38 },

    // Section
    sectionLabel: { fontSize: 11, color: colors.textSecondary, fontWeight: '800', letterSpacing: 1, marginBottom: 8, marginLeft: 4 },

    // Group card
    groupCard: { marginBottom: 10, ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }) },
    groupCardInner: { flexDirection: 'row', alignItems: 'center', padding: 14 },
    groupEmoji: { width: 48, height: 48, borderRadius: 14, backgroundColor: colors.surfaceVariant, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
    groupName: { fontSize: 15, fontWeight: '800', color: colors.text },
    groupMeta: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },

    // Empty states
    emptyCard: { marginHorizontal: 12, ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }) },
    emptyExpenseCard: { ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }) },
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
    fab: { position: 'absolute', margin: 16, right: 0, bottom: 0, backgroundColor: colors.fabBg, borderRadius: 12 },

    // Modals
    modalAvoidContainer: { flex: 1, justifyContent: 'flex-end' },
    centerModalAvoidContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
    centerJoinCard: { width: '100%', maxWidth: 400, maxHeight: '90%', alignSelf: 'center', backgroundColor: colors.surface, borderRadius: 20, padding: 24, elevation: 8, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    recycleBinHeaderBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceVariant, alignItems: 'center', justifyContent: 'center', marginRight: 8 },
    upiButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: '#7c3aed', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 10, elevation: 1 },
    upiButtonText: { color: '#ffffff', fontWeight: '800', fontSize: 13 },
    modalBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
    bottomSheet: { marginTop: 'auto', width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, elevation: 5, borderTopWidth: isDark ? 1 : 0, borderColor: colors.border },
    bottomSheetTall: { marginTop: 'auto', width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, elevation: 5, maxHeight: '88%', borderTopWidth: isDark ? 1 : 0, borderColor: colors.border },
    centerModal: { margin: 20, padding: 24, width: '90%', maxWidth: 460, alignSelf: 'center', backgroundColor: colors.surface, borderRadius: 20, elevation: 5, marginTop: 'auto', marginBottom: 'auto', maxHeight: '85%', borderWidth: isDark ? 1 : 0, borderColor: colors.border },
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
    balancesCard: { padding: 4, ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }) },
    debtCard: {
        padding: 14,
        ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }),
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
        backgroundColor: isDark ? '#6366f1' : colors.primary,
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
    expenseListCard: { paddingVertical: 4, ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }) },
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
    memberChipActive: { backgroundColor: isDark ? '#6366f1' : colors.primary, borderColor: isDark ? '#6366f1' : colors.primary },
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
        backgroundColor: isDark ? '#6366f1' : colors.primary,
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

    // Settle balance styles
    settleBalanceBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: isDark ? '#6366f1' : colors.primary,
        paddingVertical: 10,
        borderRadius: 12,
        marginTop: 12,
    },
    settleBalanceBtnText: {
        color: '#ffffff',
        fontSize: 13,
        fontWeight: '800',
    },
    settleHeroBox: {
        backgroundColor: colors.surfaceVariant,
        borderRadius: 16,
        padding: 16,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: colors.border,
    },

    // Personal expenses banner & modal styles
    personalBannerCard: {
        backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff',
        borderRadius: 16,
        padding: 16,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: colors.primary + '40',
    },
    personalBannerTitle: {
        fontSize: 12,
        fontWeight: '800',
        color: colors.primary,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    personalBannerAmount: {
        fontSize: 24,
        fontWeight: '900',
        color: colors.text,
        marginVertical: 4,
    },
    personalBannerSub: {
        fontSize: 12,
        color: colors.textSecondary,
    },
    personalBannerBtn: {
        borderRadius: 10,
        backgroundColor: isDark ? '#6366f1' : colors.primary,
        marginTop: 10,
    },
    choiceChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: colors.surfaceVariant,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
    },
    choiceChipActive: {
        backgroundColor: isDark ? '#6366f1' : colors.primary,
        borderColor: isDark ? '#6366f1' : colors.primary,
    },
    choiceChipText: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    choiceChipTextActive: {
        color: '#ffffff',
    },
    settlementBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: isDark ? '#052e16' : '#ecfdf5',
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 6,
        alignSelf: 'flex-start',
        marginTop: 2,
    },
    settlementBadgePending: {
        backgroundColor: isDark ? '#451a03' : '#fffbeb',
        borderColor: isDark ? '#78350f' : '#fde68a',
        borderWidth: 1,
    },
    settlementBadgeDeclined: {
        backgroundColor: isDark ? '#450a0a' : '#fef2f2',
        borderColor: isDark ? '#991b1b' : '#fecaca',
        borderWidth: 1,
    },
    settlementBadgeText: {
        fontSize: 10,
        fontWeight: '800',
        color: isDark ? '#34d399' : '#059669',
    },
    settleHeroRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-around',
        paddingVertical: 8,
    },
    settlePersonBox: {
        alignItems: 'center',
        maxWidth: 110,
    },

    // IOU & Notification action styles
    debtActionRow: {
        flexDirection: 'row',
        gap: 8,
        marginTop: 10,
    },
    debtSecondaryBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 9,
        paddingHorizontal: 8,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceVariant,
    },
    debtSecondaryBtnText: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.text,
    },
    iouQuickSyncBar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 14,
        paddingVertical: 10,
        backgroundColor: colors.surfaceVariant,
        borderRadius: 14,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: colors.border,
    },
    iouQuickSyncBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
    },
    iouQuickSyncBtnText: {
        fontSize: 11,
        fontWeight: '800',
    },

    // Settlement Handshake Approval Banner styles
    pendingSettlementCard: {
        backgroundColor: isDark ? '#261b0c' : '#fffbeb',
        borderRadius: 16,
        padding: 14,
        marginBottom: 12,
        borderWidth: 1.5,
        borderColor: '#f59e0b',
    },
    pendingSettlementHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 6,
    },
    pendingSettlementTitle: {
        fontSize: 13,
        fontWeight: '900',
        color: '#b45309',
        flex: 1,
    },
    pendingSettlementDesc: {
        fontSize: 12,
        color: colors.text,
        lineHeight: 18,
        marginBottom: 10,
    },
    pendingSettlementActions: {
        flexDirection: 'row',
        gap: 8,
    },
    pendingConfirmBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: '#10b981',
        paddingVertical: 9,
        paddingHorizontal: 12,
        borderRadius: 10,
    },
    pendingConfirmBtnText: {
        fontSize: 12,
        fontWeight: '900',
        color: '#ffffff',
    },
    pendingDeclineBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: isDark ? '#450a0a' : '#fee2e2',
        borderWidth: 1,
        borderColor: colors.error,
        paddingVertical: 9,
        paddingHorizontal: 12,
        borderRadius: 10,
    },
    pendingDeclineBtnText: {
        fontSize: 12,
        fontWeight: '900',
        color: colors.error,
    },
    outgoingPendingCard: {
        backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
        borderRadius: 14,
        padding: 12,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: colors.border,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },

    // Receipt & Screenshot attachment styles
    attachBtnRow: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 6,
    },
    attachBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 10,
        paddingHorizontal: 8,
        borderRadius: 12,
        borderWidth: 1,
    },
    attachBtnText: {
        fontSize: 12,
        fontWeight: '700',
    },
    receiptPreviewContainer: {
        marginTop: 8,
        position: 'relative',
        borderRadius: 14,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: colors.border,
    },
    receiptPreviewWrapper: {
        width: '100%',
        height: 140,
        position: 'relative',
    },
    receiptPreviewImg: {
        width: '100%',
        height: '100%',
        backgroundColor: colors.surfaceVariant,
    },
    receiptPreviewOverlay: {
        position: 'absolute',
        bottom: 6,
        right: 6,
        backgroundColor: 'rgba(0,0,0,0.65)',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    receiptPreviewOverlayText: {
        color: '#ffffff',
        fontSize: 10,
        fontWeight: '700',
    },
    receiptRemoveBtn: {
        position: 'absolute',
        top: 6,
        right: 6,
        backgroundColor: colors.surface,
        borderRadius: 14,
        padding: 2,
    },

    // Admin Delete Modal styles
    adminDangerBanner: {
        backgroundColor: isDark ? '#450a0a' : '#ffebee',
        borderRadius: 16,
        padding: 16,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: isDark ? '#7f1d1d' : '#ffcdd2',
    },
    adminDangerTitle: {
        fontSize: 15,
        fontWeight: '900',
        color: colors.error,
        marginBottom: 4,
    },
    adminDangerDesc: {
        fontSize: 12,
        color: isDark ? '#fca5a5' : '#b71c1c',
        lineHeight: 18,
    },
    adminIouSyncToggle: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 14,
        borderRadius: 14,
        backgroundColor: colors.surfaceVariant,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: colors.border,
    },
    adminBadge: {
        backgroundColor: isDark ? '#1e3a5f' : '#e0f2fe',
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 6,
    },
    adminBadgeText: {
        fontSize: 10,
        fontWeight: '800',
        color: '#0284c7',
    },
    memberRoleText: {
        fontSize: 10,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    settingItemRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.divider,
    },
    settingItemContent: {
        flex: 1,
        marginRight: 12,
    },
    settingItemTitle: {
        fontSize: 14,
        fontWeight: '700',
        color: colors.text,
        marginBottom: 2,
    },
    settingItemDesc: {
        fontSize: 12,
        color: colors.textSecondary,
        lineHeight: 16,
    },
    bannedMemberCard: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 12,
        borderRadius: 12,
        backgroundColor: colors.surfaceVariant,
        marginBottom: 8,
    },
    memberActionBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 14,
        borderRadius: 12,
        backgroundColor: colors.surfaceVariant,
        marginBottom: 8,
        gap: 12,
    },
    memberActionBtnText: {
        fontSize: 14,
        fontWeight: '700',
        color: colors.text,
    },

    // ── Content Safety & Image Reporting Styles ──
    reportedImageContainer: {
        backgroundColor: isDark ? '#450a0a' : '#fef2f2',
        borderRadius: 14,
        padding: 16,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: isDark ? '#7f1d1d' : '#fecaca',
    },
    reportedImageTitle: {
        fontSize: 13,
        fontWeight: '800',
        color: isDark ? '#f87171' : '#b91c1c',
        marginTop: 6,
    },
    reportedImageDesc: {
        fontSize: 11,
        color: colors.textSecondary,
        textAlign: 'center',
        marginTop: 4,
        lineHeight: 16,
    },
    unflagBtn: {
        marginTop: 10,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 8,
        backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
        borderWidth: 1,
        borderColor: colors.border,
    },
    unflagBtnText: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.text,
    },
    reportOptionChip: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceVariant,
        marginBottom: 8,
        gap: 8,
    },
    reportOptionChipActive: {
        borderColor: colors.error,
        backgroundColor: isDark ? '#450a0a' : '#fef2f2',
    },
    reportOptionText: {
        fontSize: 13,
        color: colors.text,
        fontWeight: '600',
        flex: 1,
    },
    reportNotesInput: {
        backgroundColor: colors.surfaceVariant,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 12,
        padding: 12,
        color: colors.text,
        fontSize: 13,
        minHeight: 70,
        textAlignVertical: 'top',
        marginTop: 6,
        marginBottom: 14,
    },
    submitReportBtn: {
        backgroundColor: colors.error,
        borderRadius: 12,
        paddingVertical: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    submitReportBtnText: {
        color: '#ffffff',
        fontSize: 14,
        fontWeight: '800',
    },
    reportImageBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
        backgroundColor: isDark ? '#450a0a' : '#fee2e2',
        borderWidth: 1,
        borderColor: isDark ? '#7f1d1d' : '#fca5a5',
    },
    reportImageBadgeText: {
        fontSize: 11,
        fontWeight: '700',
        color: isDark ? '#f87171' : '#dc2626',
    },
});

interface GroupCardItemProps {
  group: Group;
  onPress: (group: Group) => void;
  styles?: ReturnType<typeof createGroupsStyles>;
}

const GroupCardItem = React.memo(function GroupCardItem({ group, onPress, styles: providedStyles }: GroupCardItemProps) {
  const { colors, isDark, frostedGlass } = useAppTheme();
  const { formatAmount } = useCurrency();
  const styles = useMemo(() => providedStyles || createGroupsStyles(colors, isDark, frostedGlass), [providedStyles, colors, isDark, frostedGlass]);
  const handlePress = useCallback(() => onPress(group), [onPress, group]);

  return (
    <TouchableOpacity activeOpacity={0.7} onPress={handlePress}>
      <View style={styles.groupCard}>
        <GlassSheenOverlay borderRadius={16} variant="subtle" />
        <View style={styles.groupCardInner}>
          <View style={styles.groupEmoji}>
            <Text style={{ fontSize: 24 }}>{group.emoji}</Text>
          </View>
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={styles.groupName} numberOfLines={1}>{sanitizeText(group.name)}</Text>
            <Text style={styles.groupMeta} numberOfLines={1}>
              {group.members.length} member{group.members.length !== 1 ? 's' : ''} • {formatAmount(group.totalExpenses || 0)} total
            </Text>
          </View>
          <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textMuted} style={{ flexShrink: 0 }} />
        </View>
      </View>
    </TouchableOpacity>
  );
});

interface GroupExpenseItemProps {
  expense: GroupExpense;
  currentUserId?: string | null;
  isLast: boolean;
  isLinkedPersonal?: boolean;
  onPress: (expense: GroupExpense) => void;
  onLongPress: (expense: GroupExpense) => void;
  formatDate: (timestamp: number) => string;
  styles?: ReturnType<typeof createGroupsStyles>;
}

const GroupExpenseItem = React.memo(function GroupExpenseItem({
  expense,
  currentUserId,
  isLast,
  isLinkedPersonal = false,
  onPress,
  onLongPress,
  formatDate,
  styles: providedStyles,
}: GroupExpenseItemProps) {
  const { colors, isDark, frostedGlass } = useAppTheme();
  const { formatAmount } = useCurrency();
  const styles = useMemo(() => providedStyles || createGroupsStyles(colors, isDark, frostedGlass), [providedStyles, colors, isDark, frostedGlass]);

  const catMeta = getCategoryMeta(expense.category, expense.categoryIcon, expense.categoryColor);
  const isMyExpense = expense.paidBy === currentUserId;
  const mySplit = expense.splits.find((s) => s.uid === currentUserId);
  const iOweSomething = !isMyExpense && mySplit && !mySplit.isPaid;
  const handlePress = useCallback(() => onPress(expense), [onPress, expense]);
  const handleLongPress = useCallback(() => (isMyExpense ? onLongPress(expense) : undefined), [isMyExpense, onLongPress, expense]);

  return (
    <View key={expense.id}>
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={handlePress}
        onLongPress={handleLongPress}
        style={styles.expenseItem}
      >
        <View
          style={[
            styles.expenseIcon,
            { backgroundColor: catMeta.color + (isDark ? '30' : '18') },
          ]}
        >
          {expense.isSettlement ? (
            <MaterialCommunityIcons name="handshake-outline" size={20} color="#10b981" />
          ) : (
            <CategoryIcon icon={catMeta.icon} size={20} color={catMeta.color} />
          )}
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text style={styles.expenseTitle}>{sanitizeText(expense.title)}</Text>
            {expense.isSettlement && (
              <View
                style={[
                  styles.settlementBadge,
                  expense.settlementStatus === 'PENDING' && styles.settlementBadgePending,
                  expense.settlementStatus === 'DECLINED' && styles.settlementBadgeDeclined,
                ]}
              >
                <MaterialCommunityIcons
                  name={
                    expense.settlementStatus === 'PENDING'
                      ? 'clock-outline'
                      : expense.settlementStatus === 'DECLINED'
                      ? 'close-circle-outline'
                      : 'check-circle-outline'
                  }
                  size={11}
                  color={
                    expense.settlementStatus === 'PENDING'
                      ? '#d97706'
                      : expense.settlementStatus === 'DECLINED'
                      ? colors.error
                      : (isDark ? '#34d399' : '#059669')
                  }
                  style={{ marginRight: 3 }}
                />
                <Text
                  style={[
                    styles.settlementBadgeText,
                    expense.settlementStatus === 'PENDING' && { color: '#d97706' },
                    expense.settlementStatus === 'DECLINED' && { color: colors.error },
                  ]}
                >
                  {expense.settlementStatus === 'PENDING'
                    ? 'AWAITING RECEIPT ⏳'
                    : expense.settlementStatus === 'DECLINED'
                    ? 'DECLINED ❌'
                    : 'VERIFIED ✓'}
                </Text>
              </View>
            )}
            {isLinkedPersonal && !expense.isSettlement && (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 3,
                  backgroundColor: isDark ? '#1e1b4b' : '#e0e7ff',
                  paddingHorizontal: 6,
                  paddingVertical: 2,
                  borderRadius: 6,
                }}
              >
                <MaterialCommunityIcons name="link-variant" size={10} color="#6366f1" />
                <Text style={{ fontSize: 9, fontWeight: '800', color: '#6366f1' }}>In Personal</Text>
              </View>
            )}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 1, flexWrap: 'wrap' }}>
            <Text style={styles.expenseDesc}>
              {isMyExpense ? 'You paid' : `${expense.paidByName} paid`}
              {expense.createdBy && expense.createdBy !== expense.paidBy
                ? ` (added by ${expense.createdBy === currentUserId ? 'You' : expense.createdByName || 'Member'})`
                : ''} • {formatDate(expense.createdAt)}
            </Text>
            {expense.note && expense.note.trim().length > 0 && (
              <MaterialCommunityIcons name="note-text-outline" size={12} color={colors.textSecondary} />
            )}
          </View>
          {/* Show splits inline as clean tags without accidental touch triggers */}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 5, gap: 4 }}>
            {expense.splits.map((split) => (
              <View
                key={split.uid}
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
                  {formatAmount(split.amount)}
                  {split.isPaid ? ' ✓' : ''}
                </Text>
              </View>
            ))}
          </View>
        </View>
        <View style={{ alignItems: 'flex-end', marginLeft: 8, flexShrink: 0 }}>
          <Text style={styles.expenseAmount}>{formatAmount(expense.amount)}</Text>
          {iOweSomething && (
            <Text
              style={{
                fontSize: 10,
                color: colors.error,
                fontWeight: '700',
                marginTop: 2,
              }}
            >
              you owe {formatAmount(mySplit!.amount)}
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
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { formatAmount, currencySymbol } = useCurrency();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const { user, isLoading: isAuthLoading, isSigningIn, signIn, refreshAuth } = useAuth();
    const styles = useMemo(() => createGroupsStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);
    const router = useRouter();
    const localParams = useLocalSearchParams<{ openGroupId?: string; openTab?: string }>();
    const navigation = useNavigation<any>();
    const currentUserId = user?.uid || getCurrentUserId();
    const { isRunning: isGroupActionBusy, run: runGroupAction } = useAsyncAction('Action in progress, please wait...');

    // ─── State ───────────────────────────────────────────────────
    const [splitMode, setSplitMode] = useState<'LOCAL' | 'CLOUD'>('CLOUD');

    // Always reset to Online (primary & default) when tab is tapped
    useEffect(() => {
        const unsub = navigation.addListener('tabPress', () => {
            setSplitMode('CLOUD');
        });
        return unsub;
    }, [navigation]);
    const [groups, setGroups] = useState<Group[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    // Create/Join modals
    const [showCreateModal, setShowCreateModal] = useState(false);
    const [showJoinModal, setShowJoinModal] = useState(false);
    const [newGroupName, setNewGroupName] = useState('');
    const defaultCreatorName = useMemo(() => {
        if (user?.displayName && user.displayName.toLowerCase() !== 'you') return user.displayName;
        if (user?.email) return user.email.split('@')[0];
        return '';
    }, [user]);
    const [creatorName, setCreatorName] = useState(() => defaultCreatorName);
    const [selectedEmoji, setSelectedEmoji] = useState('👥');
    const [joinCode, setJoinCode] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);

    // Group detail sheet
    const [selectedGroup, setSelectedGroup] = useState<Group | null>(null);
    const selectedGroupId = selectedGroup?.id || null;
    const [groupExpenses, setGroupExpenses] = useState<GroupExpense[]>([]);
    const [loadedExpensesGroupId, setLoadedExpensesGroupId] = useState<string | null>(null);
    const isLoadingExpenses = Boolean(selectedGroupId) && loadedExpensesGroupId !== selectedGroupId;
    const [showGroupDetail, setShowGroupDetail] = useState(false);
    const [showAddExpense, setShowAddExpense] = useState(false);
    const [showGroupInfo, setShowGroupInfo] = useState(false);
    const [detailTab, setDetailTab] = useState<'expenses' | 'balances' | 'spending'>('expenses');

    // Admin Delete modal state
    const [showAdminDeleteModal, setShowAdminDeleteModal] = useState(false);
    const [deleteConfirmText, setDeleteConfirmText] = useState('');
    const [isDeletingGroup, setIsDeletingGroup] = useState(false);

    // Notification & sync state
    const [sendingReminderForUid, setSendingReminderForUid] = useState<string | null>(null);
    const [firestorePermDenied, setFirestorePermDenied] = useState(false);

    // Expense detail modal
    const [selectedExpenseForDetail, setSelectedExpenseForDetail] = useState<GroupExpense | null>(null);
    const selectedExpenseForDetailRef = useRef<GroupExpense | null>(null);
    useEffect(() => {
        selectedExpenseForDetailRef.current = selectedExpenseForDetail;
    }, [selectedExpenseForDetail]);
    const [showExpenseDetailModal, setShowExpenseDetailModal] = useState(false);
    const [editingExpense, setEditingExpense] = useState<GroupExpense | null>(null);

    // Admin state & controls
    const isCurrentUserAdmin = useMemo(() => isUserGroupAdmin(selectedGroup, currentUserId), [selectedGroup, currentUserId]);
    const [showAdminSettingsModal, setShowAdminSettingsModal] = useState(false);
    const [selectedMemberForAction, setSelectedMemberForAction] = useState<GroupMember | null>(null);
    const [showMemberActionModal, setShowMemberActionModal] = useState(false);
    const [showBanModal, setShowBanModal] = useState(false);
    const [banReasonInput, setBanReasonInput] = useState('');
    const [isUpdatingMemberAction, setIsUpdatingMemberAction] = useState(false);
    const [isTogglingSetting, setIsTogglingSetting] = useState(false);

    // Settlement modal
    const [showSettleModal, setShowSettleModal] = useState(false);
    const [settlingBalance, setSettlingBalance] = useState<MemberBalance | null>(null);
    const [settleAmount, setSettleAmount] = useState('');
    const [settleNote, setSettleNote] = useState('');
    const [settleReceiptImage, setSettleReceiptImage] = useState<string | null>(null);
    const [isSubmittingSettlement, setIsSubmittingSettlement] = useState(false);
    const isSubmittingSettlementRef = useRef(false);

    // Personal expenses sync modal & cloud split link state
    const [showAddToPersonalModal, setShowAddToPersonalModal] = useState(false);
    const [cloudImportIouModal, setCloudImportIouModal] = useState<{
        visible: boolean;
        debts: ImportIouDebtItem[];
        groupName: string;
    }>({ visible: false, debts: [], groupName: 'Cloud Groups' });
    const [personalAccounts, setPersonalAccounts] = useState<Account[]>([]);
    const [iouAccounts, setIouAccounts] = useState<Account[]>([]);
    const [personalCategories, setPersonalCategories] = useState<Category[]>([]);
    const [cloudSplitLinks, setCloudSplitLinks] = useState<CloudSplitLinksMap>({});
    const [personalExpenseTitle, setPersonalExpenseTitle] = useState('');
    const [personalExpenseAmount, setPersonalExpenseAmount] = useState('');
    const [selectedPersonalAccountId, setSelectedPersonalAccountId] = useState<number | null>(null);
    const [personalExpenseIsSplitMode, setPersonalExpenseIsSplitMode] = useState(false);
    const [personalExpenseSplitAmounts, setPersonalExpenseSplitAmounts] = useState<Record<number, string>>({});
    const [selectedPersonalCategoryId, setSelectedPersonalCategoryId] = useState<number | null>(null);
    const [personalExpenseNote, setPersonalExpenseNote] = useState('');
    const [personalExpenseLinkTarget, setPersonalExpenseLinkTarget] = useState<{
        groupId: string;
        expenseId: string;
        mode: 'FULL_AMOUNT' | 'SHARE_ONLY';
    } | null>(null);
    const [isSavingPersonalExpense, setIsSavingPersonalExpense] = useState(false);

    // Cloud Add/Edit Expense personal account deduction state
    const [cloudExpDeductAccount, setCloudExpDeductAccount] = useState(true);
    const [cloudExpDeductMode, setCloudExpDeductMode] = useState<'FULL_AMOUNT' | 'SHARE_ONLY'>('FULL_AMOUNT');
    const [cloudExpPersonalAccId, setCloudExpPersonalAccId] = useState<number | null>(null);
    const [cloudExpPersonalCatId, setCloudExpPersonalCatId] = useState<number | null>(null);

    // Cloud Settlement personal account link state
    const [cloudSettleLinkAccount, setCloudSettleLinkAccount] = useState(true);
    const [cloudSettleAccountId, setCloudSettleAccountId] = useState<number | null>(null);

    // Confirm Receipt (incoming settlement) modal state
    const [confirmReceiptModal, setConfirmReceiptModal] = useState<{
        visible: boolean;
        expense: GroupExpense | null;
        depositAccount: boolean;
        accountId: number | null;
    }>({ visible: false, expense: null, depositAccount: true, accountId: null });
    const [isConfirmingReceipt, setIsConfirmingReceipt] = useState(false);

    // Mark Split Settled modal state
    const [splitSettleModal, setSplitSettleModal] = useState<{
        visible: boolean;
        expense: GroupExpense | null;
        splitUid: string;
        memberName: string;
        amount: number;
        depositAccount: boolean;
        accountId: number | null;
    }>({
        visible: false,
        expense: null,
        splitUid: '',
        memberName: '',
        amount: 0,
        depositAccount: true,
        accountId: null,
    });
    const [isUpdatingSplitSettle, setIsUpdatingSplitSettle] = useState(false);

    // Expense receipt & image viewer modal
    const [expenseReceiptImage, setExpenseReceiptImage] = useState<string | null>(null);
    // Inline Add Member from Add Expense Modal
    const [showInlineAddMemberModal, setShowInlineAddMemberModal] = useState<'payer' | 'split' | null>(null);
    const [inlineMemberName, setInlineMemberName] = useState('');
    const [inlineMemberUpi, setInlineMemberUpi] = useState('');
    const [isAddingInlineMember, setIsAddingInlineMember] = useState(false);

    const handleSaveInlineMember = async () => {
        if (!selectedGroup) return;
        const cleanName = inlineMemberName.trim();
        if (!cleanName) {
            Alert.alert('Required', 'Please enter member name.');
            return;
        }
        setIsAddingInlineMember(true);
        try {
            const newMember = await addMemberToGroup(
                selectedGroup.id,
                cleanName,
                inlineMemberUpi.trim() || undefined,
                user ? { uid: user.uid, displayName: user.displayName || 'You', email: user.email || '' } : undefined
            );
            setSelectedGroup(prev => prev ? {
                ...prev,
                members: [...(prev.members || []), newMember],
                memberUids: [...(prev.memberUids || []), newMember.uid],
            } : null);
            setSelectedSplitMembers(prev => [...prev, newMember.uid]);
            if (showInlineAddMemberModal === 'payer') {
                setSelectedExpensePayerUid(newMember.uid);
            }
            setInlineMemberName('');
            setInlineMemberUpi('');
            setShowInlineAddMemberModal(null);
            toast(`Added ${cleanName} to group!`);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to add member.');
        } finally {
            setIsAddingInlineMember(false);
        }
    };

    const [fullScreenImageUri, setFullScreenImageUri] = useState<string | null>(null);
    const [showFullScreenImage, setShowFullScreenImage] = useState(false);
    const [isPickingImage, setIsPickingImage] = useState(false);

    // Restricted image reporting & safety state
    const [showReportModal, setShowReportModal] = useState(false);
    const [reportTargetImageUri, setReportTargetImageUri] = useState<string | null>(null);
    const [reportReason, setReportReason] = useState<ReportReason>('RESTRICTED_CONTENT');
    const [reportCustomNotes, setReportCustomNotes] = useState('');
    const [isSubmittingReport, setIsSubmittingReport] = useState(false);
    const [, setReportedImagesVersion] = useState(0);

    useEffect(() => {
        loadReportedImagesCache().catch(() => {});
    }, []);

    const handleOpenReportModal = (imageUri: string) => {
        setReportTargetImageUri(imageUri);
        setReportReason('RESTRICTED_CONTENT');
        setReportCustomNotes('');
        setShowReportModal(true);
    };

    const handleSubmitImageReport = async () => {
        if (!reportTargetImageUri) return;
        setIsSubmittingReport(true);
        try {
            await reportRestrictedImage({
                imageUri: reportTargetImageUri,
                reporterUid: currentUserId || 'anonymous',
                reporterName: user?.displayName || 'User',
                groupId: selectedGroup?.id,
                reason: reportReason,
                notes: reportCustomNotes.trim() || undefined,
            });
            setReportedImagesVersion(v => v + 1);
            setShowReportModal(false);
            if (showFullScreenImage) setShowFullScreenImage(false);
            Alert.alert(
                'Report Submitted',
                'Thank you for reporting. This image has been hidden on your device to protect community safety. Our safety review team has been notified.'
            );
        } catch (e: any) {
            Alert.alert('Report Failed', e.message || 'Could not submit report.');
        } finally {
            setIsSubmittingReport(false);
        }
    };

    const handleUnflagImage = async (imageUri: string) => {
        await unflagImage(imageUri);
        setReportedImagesVersion(v => v + 1);
        toast('Image display restored on your device');
    };

    // Multi-group debt aggregation & Clickable breakdown
    interface AggregatedDebtItem {
        groupId: string;
        groupName: string;
        groupEmoji: string;
        otherUid: string;
        otherName: string;
        otherUpiId: string | null;
        amount: number;
        direction: 'YOU_OWE' | 'OWED_TO_YOU';
        memberBalance: MemberBalance;
        groupObj: Group;
    }
    const [allAggregatedDebts, setAllAggregatedDebts] = useState<AggregatedDebtItem[]>([]);
    const [isLoadingDebts, setIsLoadingDebts] = useState(false);
    const [showDebtBreakdownModal, setShowDebtBreakdownModal] = useState(false);
    const [debtBreakdownType, setDebtBreakdownType] = useState<'owe' | 'owed'>('owe');

    // Recycle Bin modal state
    const [showRecycleBinModal, setShowRecycleBinModal] = useState(false);
    const [recycleBinGroups, setRecycleBinGroups] = useState<Group[]>([]);
    const [recycleBinTimestamp, setRecycleBinTimestamp] = useState(0);
    const [isLoadingRecycleBin, setIsLoadingRecycleBin] = useState(false);
    const [restoringGroupId, setRestoringGroupId] = useState<string | null>(null);

    // Profile & UPI ID state
    const [showProfileUpiModal, setShowProfileUpiModal] = useState(false);
    const [profileInputKey, setProfileInputKey] = useState(0);
    const [myUpiId, setMyUpiId] = useState<string>('');
    const [tempMyUpiId, setTempMyUpiId] = useState<string>('');
    const [tempCustomName, setTempCustomName] = useState<string>('');
    const [isSavingProfile, setIsSavingProfile] = useState(false);

    const openProfileModal = () => {
        setProfileInputKey(k => k + 1);
        setTempMyUpiId(myUpiId);
        setTempCustomName(user?.customDisplayName || '');
        setShowProfileUpiModal(true);
    };

    // Add expense form
    const [expenseTitle, setExpenseTitle] = useState('');
    const [expenseAmount, setExpenseAmount] = useState('');
    const [expenseCategory, setExpenseCategory] = useState(GROUP_CATEGORIES[0].name);
    const [expenseCategoryIcon, setExpenseCategoryIcon] = useState<string | null>(GROUP_CATEGORIES[0].icon);
    const [expenseCategoryColor, setExpenseCategoryColor] = useState<string | null>(GROUP_CATEGORIES[0].color);
    const [expenseNote, setExpenseNote] = useState('');
    const [selectedSplitMembers, setSelectedSplitMembers] = useState<string[]>([]);
    const [selectedExpensePayerUid, setSelectedExpensePayerUid] = useState<string>('');

    const isMounted = useRef(true);
    const expenseUnsubRef = useRef<(() => void) | null>(null);

    const refreshPersonalFinanceData = useCallback(async () => {
        try {
            const [dbAccs, dbCats, links] = await Promise.all([
                getAccounts(),
                getCategories(),
                getCloudSplitLinks(),
            ]);
            const spendable = dbAccs.filter(a => a.type !== 'IOU');
            const ious = dbAccs.filter(a => a.type === 'IOU');
            if (isMounted.current) {
                setPersonalAccounts(spendable);
                setIouAccounts(ious);
                setPersonalCategories(dbCats);
                setCloudSplitLinks(links);
            }
            return { spendable, dbCats, links };
        } catch (e) {
            console.warn('Failed to load personal finance data for CleverSplit:', e);
            return { spendable: personalAccounts, dbCats: personalCategories, links: cloudSplitLinks };
        }
    }, [personalAccounts, personalCategories, cloudSplitLinks]);

    useEffect(() => {
        isMounted.current = true;
        getUserUpiId().then(saved => {
            if (isMounted.current && saved) {
                setMyUpiId(saved);
                setTempMyUpiId(saved);
            }
        });
        Promise.all([getAccounts(), getCategories(), getCloudSplitLinks()])
            .then(([dbAccs, dbCats, links]) => {
                if (!isMounted.current) return;
                setPersonalAccounts(dbAccs.filter(a => a.type !== 'IOU'));
                setIouAccounts(dbAccs.filter(a => a.type === 'IOU'));
                setPersonalCategories(dbCats);
                setCloudSplitLinks(links);
            })
            .catch(() => {});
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

    useEffect(() => {
        const unsub = onFirestorePermissionDenied(() => {
            if (isMounted.current) {
                setFirestorePermDenied(true);
            }
        });
        return unsub;
    }, []);

    useFocusEffect(
        useCallback(() => {
            if (isAuthLoading) {
                return;
            }
            if (!user) {
                setGroups([]);
                setIsLoading(false);
                setRefreshing(false);
                return;
            }

            refreshPersonalFinanceData();

            if (groups.length === 0) {
                setIsLoading(true);
            }

            // Safety timeout: prevent full-screen loader from freezing if Firestore is slow to connect
            const safetyTimer = setTimeout(() => {
                if (isMounted.current) {
                    setIsLoading(false);
                }
            }, 6000);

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
        }, [user, isAuthLoading]) // eslint-disable-line react-hooks/exhaustive-deps
    );

    // ─── Real-time Settlement & Inactivity Notifications Listener ──
    useEffect(() => {
        if (!user?.uid) return;
        const unsubscribe = subscribeToMyGroupNotifications(user.uid, (notif) => {
            if (!notif.read) {
                if (notif.type === 'SETTLEMENT_RECORDED') {
                    toast(`🔔 ${notif.fromName} recorded settlement of ${formatAmount(notif.amount)} in ${notif.groupName}`);
                } else if (notif.type === 'SETTLEMENT_REMINDER') {
                    toast(`🔔 ${notif.fromName} requested settlement in ${notif.groupName}`);
                } else if (notif.type === 'SETTLEMENT_CONFIRMED') {
                    toast(`🎉 ${notif.fromName} confirmed your settlement of ${formatAmount(notif.amount)}!`);
                } else if (notif.type === 'SETTLEMENT_DECLINED') {
                    toast(`⚠️ Settlement declined by ${notif.fromName}: ${notif.note || 'No reason provided'}`);
                } else if (notif.type === 'GROUP_MOVED_TO_RECYCLE_BIN') {
                    toast(`⚠️ ${notif.note || `Group "${notif.groupName}" moved to Recycle Bin (30d inactive)`}`);
                }
            }
        });
        return () => unsubscribe();
    }, [user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

    // ─── Subscribe to expenses when selected group ID changes ──
    useEffect(() => {
        if (expenseUnsubRef.current) {
            expenseUnsubRef.current();
            expenseUnsubRef.current = null;
        }
        if (selectedGroupId) {
            expenseUnsubRef.current = subscribeToGroupExpenses(selectedGroupId, (expenses) => {
                if (isMounted.current) {
                    setGroupExpenses(expenses);
                    setLoadedExpensesGroupId(selectedGroupId);
                }
            });
        }
        return () => {
            if (expenseUnsubRef.current) {
                expenseUnsubRef.current();
                expenseUnsubRef.current = null;
            }
        };
    }, [selectedGroupId]);

    // ─── Computed balances ───────────────────────────────────────
    useEffect(() => {
        let isCurrent = true;
        const loadAllDebts = async () => {
            await Promise.resolve();
            if (!isCurrent) return;

            if (!user || groups.length === 0) {
                setAllAggregatedDebts([]);
                setIsLoadingDebts(false);
                return;
            }
            setIsLoadingDebts(true);
            try {
                const db = getDb();
                if (!db) return;
                const items: AggregatedDebtItem[] = [];

                await Promise.all(
                    groups.map(async (grp) => {
                        try {
                            const expSnap = await getDocs(collection(db, 'groups', grp.id, 'expenses'));
                            const exps: GroupExpense[] = expSnap.docs.map(d => {
                                const data = d.data() as any;
                                return {
                                    id: d.id,
                                    ...data,
                                    createdAt: data.createdAt?.toMillis?.() ?? (typeof data.createdAt === 'number' ? data.createdAt : Date.now()),
                                };
                            });
                            const bals = calculateGroupBalances(exps);

                            for (const b of bals) {
                                if (b.from === user.uid) {
                                    const toMember = grp.members.find(m => m.uid === b.to);
                                    items.push({
                                        groupId: grp.id,
                                        groupName: grp.name,
                                        groupEmoji: grp.emoji,
                                        otherUid: b.to,
                                        otherName: b.toName,
                                        otherUpiId: toMember?.upiId || null,
                                        amount: b.amount,
                                        direction: 'YOU_OWE',
                                        memberBalance: b,
                                        groupObj: grp,
                                    });
                                } else if (b.to === user.uid) {
                                    const fromMember = grp.members.find(m => m.uid === b.from);
                                    items.push({
                                        groupId: grp.id,
                                        groupName: grp.name,
                                        groupEmoji: grp.emoji,
                                        otherUid: b.from,
                                        otherName: b.fromName,
                                        otherUpiId: fromMember?.upiId || null,
                                        amount: b.amount,
                                        direction: 'OWED_TO_YOU',
                                        memberBalance: b,
                                        groupObj: grp,
                                    });
                                }
                            }
                        } catch (e: any) {
                            if (isFirestorePermissionDeniedError(e)) {
                                if (isCurrent && isMounted.current) setFirestorePermDenied(true);
                            } else {
                                console.warn(`Error calculating debts for group ${grp.id}:`, e);
                            }
                        }
                    })
                );

                if (isCurrent && isMounted.current) {
                    setAllAggregatedDebts(items);
                }
            } catch (err: any) {
                if (isFirestorePermissionDeniedError(err)) {
                    if (isCurrent && isMounted.current) setFirestorePermDenied(true);
                } else {
                    console.warn('Error aggregating all debts:', err);
                }
            } finally {
                if (isCurrent && isMounted.current) {
                    setIsLoadingDebts(false);
                }
            }
        };

        loadAllDebts();
        return () => { isCurrent = false; };
    }, [groups, user]);

    const totalAggregatedOwe = useMemo(() => {
        return allAggregatedDebts
            .filter(d => d.direction === 'YOU_OWE')
            .reduce((sum, d) => sum + d.amount, 0);
    }, [allAggregatedDebts]);

    const totalAggregatedOwed = useMemo(() => {
        return allAggregatedDebts
            .filter(d => d.direction === 'OWED_TO_YOU')
            .reduce((sum, d) => sum + d.amount, 0);
    }, [allAggregatedDebts]);

    const [onlineQrModalData, setOnlineQrModalData] = useState<{
        visible: boolean;
        upiId: string;
        amount: number;
        payeeName: string;
        groupName?: string;
    }>({
        visible: false,
        upiId: '',
        amount: 0,
        payeeName: '',
    });

    const handleOpenOnlineQrModal = (upiId: string | null | undefined, payeeName: string, amount: number, groupName?: string) => {
        if (!upiId || !upiId.trim()) {
            Alert.alert('No UPI ID', `${payeeName} has not added a UPI ID in their profile yet.`);
            return;
        }
        setOnlineQrModalData({
            visible: true,
            upiId: upiId.trim(),
            amount,
            payeeName,
            groupName: groupName || selectedGroup?.name || 'Group Settlement',
        });
    };

    const handleShowMyQrToFriends = (amount?: number, customNote?: string) => {
        const currentUserMember = selectedGroup?.members.find(m => m.uid === user?.uid);
        const upi = myUpiId || currentUserMember?.upiId;
        const myName = user?.displayName || currentUserMember?.displayName || 'You';

        if (!upi || !upi.trim()) {
            Alert.alert(
                'Set Your UPI ID',
                'Please set your UPI ID so your friends can scan your QR code and transfer money directly to your account.',
                [
                    { text: 'Cancel', style: 'cancel' },
                    {
                        text: 'Set UPI ID',
                        onPress: () => {
                            setProfileInputKey(k => k + 1);
                            setTempMyUpiId(myUpiId || '');
                            setShowProfileUpiModal(true);
                        }
                    }
                ]
            );
            return;
        }

        setOnlineQrModalData({
            visible: true,
            upiId: upi.trim(),
            amount: amount || 0,
            payeeName: myName,
            groupName: customNote || (selectedGroup ? `${selectedGroup.name} Settlement` : 'CleverCash Settlement'),
        });
    };

    const handlePayViaUpi = async (upiId: string | null | undefined, payeeName: string, amount: number) => {
        if (!upiId || !upiId.trim()) {
            Alert.alert('No UPI ID', `${payeeName} has not added a UPI ID in their profile yet.`);
            return;
        }
        await runGroupAction(
            async () => {
                try {
                    const res = await executeUpiPayment({
                        upiId,
                        name: payeeName,
                        amount,
                        note: 'CleverCash Settlement',
                    });
                    if (!res.launched) {
                        Alert.alert('Cannot Open UPI', 'No UPI payment app found. Please ensure Google Pay, PhonePe, Paytm, PayZapp, or BHIM is installed.');
                    } else if (res.status === 'FAILURE') {
                        await handleUpiFailureRecovery({
                            upiId,
                            payeeName,
                            amount,
                            note: 'CleverCash Settlement',
                            alreadyOmittedAmount: Boolean(res.omittedUnsignedAmount),
                        });
                    } else if (res.omittedUnsignedAmount && amount > 0 && Platform.OS === 'android') {
                        ToastAndroid.show(
                            `Recipient ready — enter ₹${amount.toFixed(2)} in UPI app (safe P2P mode).`,
                            ToastAndroid.LONG
                        );
                    }
                } catch (e: any) {
                    Alert.alert('UPI Error', e.message || 'Failed to open UPI app.');
                }
            },
            { busyMessage: 'Opening UPI app...' }
        );
    };

    const handleStartSettleFromBreakdown = async (item: AggregatedDebtItem) => {
        setShowDebtBreakdownModal(false);
        setSelectedGroup(item.groupObj);
        setSettlingBalance(item.memberBalance);
        setSettleAmount(item.amount.toFixed(2));
        setSettleNote(`Settlement for ${item.groupName}`);
        setSettleReceiptImage(null);
        const { spendable } = await refreshPersonalFinanceData();
        setCloudSettleLinkAccount(spendable.length > 0);
        setCloudSettleAccountId(spendable[0]?.id || null);
        setShowSettleModal(true);
    };

    const handleSendSettlementReminderFromBreakdown = async (item: AggregatedDebtItem) => {
        if (sendingReminderForUid) {
            showActionFeedback('Sending reminder, please wait...');
            return;
        }
        setSendingReminderForUid(item.otherUid);
        try {
            await sendGroupNotification(
                {
                    groupId: item.groupId,
                    groupName: item.groupName,
                    toUid: item.otherUid,
                    toName: item.otherName,
                    amount: item.amount,
                    type: 'SETTLEMENT_REMINDER',
                    note: `Reminder to settle balance in ${item.groupName}`,
                },
                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
            );
            toast(`Reminder sent to ${item.otherName}! 🔔`);
        } catch (e: any) {
            if (isMounted.current) Alert.alert('Notice', e.message || 'Could not send reminder.');
        } finally {
            if (isMounted.current) setSendingReminderForUid(null);
        }
    };

    const openCloudImportIouModal = async (debts: ImportIouDebtItem[], groupName: string) => {
        let accs = personalAccounts;
        let ious = iouAccounts;
        if (accs.length === 0 || ious.length === 0) {
            try {
                const dbAccs = await getAccounts();
                const spendable = dbAccs.filter(a => a.type !== 'IOU');
                const foundIous = dbAccs.filter(a => a.type === 'IOU');
                accs = spendable;
                ious = foundIous;
                setPersonalAccounts(spendable);
                setIouAccounts(foundIous);
            } catch {
                // ignore
            }
        }
        if ((accs.length > 0 && debts.some(d => d.direction === 'THEY_OWE_YOU')) || ious.length > 0) {
            setCloudImportIouModal({ visible: true, debts, groupName });
            return true;
        }
        return false;
    };

    const handleConfirmCloudImportIou = async (
        sourceAccountId: number | null,
        detail?: ImportIouConfirmResult
    ) => {
        const { debts, groupName: targetGroup } = cloudImportIouModal;
        if (!debts.length) {
            setCloudImportIouModal(prev => ({ ...prev, visible: false }));
            return;
        }
        await runGroupAction(
            async () => {
                try {
                    if (debts.length === 1) {
                        const d = debts[0];
                        const allocs =
                            d.direction === 'THEY_OWE_YOU' ? (detail?.allocationsByDebtIndex?.[0] || []) : [];
                        const targetIouId =
                            detail?.targetIouAccountIdByDebtIndex &&
                            Object.prototype.hasOwnProperty.call(detail.targetIouAccountIdByDebtIndex, 0)
                                ? detail.targetIouAccountIdByDebtIndex[0]
                                : (d.targetIouAccountId ?? null);
                        const debtGroupName = d.groupName || targetGroup;
                        const res =
                            d.direction === 'THEY_OWE_YOU' && allocs.length > 1
                                ? await syncGroupBalanceToLocalIou(
                                    d.personName,
                                    d.amount,
                                    d.direction,
                                    debtGroupName,
                                    null,
                                    allocs,
                                    targetIouId
                                )
                                : await syncGroupBalanceToLocalIou(
                                    d.personName,
                                    d.amount,
                                    d.direction,
                                    debtGroupName,
                                    d.direction === 'THEY_OWE_YOU' ? (allocs[0]?.accountId ?? sourceAccountId) : null,
                                    null,
                                    targetIouId
                                );
                        if (isMounted.current) {
                            setCloudImportIouModal(prev => ({ ...prev, visible: false }));
                            if (res.amountAdded === 0) {
                                toast(`${res.accountName}'s IOU is already up to date! ✓`);
                            } else {
                                toast(`Imported to ${res.accountName}'s IOU account! ✅`);
                            }
                        }
                    } else {
                        const enrichedDebts = debts.map((d, idx) => {
                            const allocs =
                                d.direction === 'THEY_OWE_YOU' ? (detail?.allocationsByDebtIndex?.[idx] || []) : [];
                            const targetIouId =
                                detail?.targetIouAccountIdByDebtIndex &&
                                Object.prototype.hasOwnProperty.call(detail.targetIouAccountIdByDebtIndex, idx)
                                    ? detail.targetIouAccountIdByDebtIndex[idx]
                                    : (d.targetIouAccountId ?? null);
                            return {
                                ...d,
                                groupName: d.groupName || targetGroup,
                                sourceAccountId:
                                    d.direction === 'THEY_OWE_YOU'
                                        ? (allocs.length === 1 ? allocs[0].accountId : sourceAccountId)
                                        : null,
                                ...(allocs.length > 1 ? { sourceAllocations: allocs } : {}),
                                targetIouAccountId: targetIouId,
                            };
                        });
                        const res = await syncMultipleGroupBalancesToLocalIou(enrichedDebts, targetGroup, sourceAccountId);
                        if (isMounted.current) {
                            setCloudImportIouModal(prev => ({ ...prev, visible: false }));
                            Alert.alert(
                                'IOUs Imported',
                                `Successfully imported ${res.length} balance(s) into CleverCash IOU Accounts! 🎉`
                            );
                        }
                    }
                } catch (e: any) {
                    if (isMounted.current) Alert.alert('Error', e.message || 'Failed to import debt.');
                }
            },
            { busyMessage: debts.length === 1 ? 'Importing to IOU...' : 'Importing balances...' }
        );
    };

    const handleImportSingleCloudDebtToIou = async (item: AggregatedDebtItem) => {
        if (isGroupActionBusy) {
            showActionFeedback('Action already in progress...');
            return;
        }
        const direction = item.direction === 'OWED_TO_YOU' ? 'THEY_OWE_YOU' : 'YOU_OWE_THEM';
        const opened = await openCloudImportIouModal(
            [{ personName: item.otherName, amount: item.amount, direction }],
            item.groupName
        );
        if (opened) return;

        const directionText = item.direction === 'OWED_TO_YOU' ? `${item.otherName} owes you` : `You owe ${item.otherName}`;

        Alert.alert(
            'Import to IOU Accounts',
            `Import "${directionText} ${formatAmount(item.amount)}" into CleverCash IOU Accounts?\n\nThis will sync ${item.otherName}'s ledger in the main app.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Import to IOU',
                    onPress: () => {
                        runGroupAction(
                            async () => {
                                try {
                                    const res = await syncGroupBalanceToLocalIou(item.otherName, item.amount, direction, item.groupName);
                                    if (res.amountAdded === 0) {
                                        toast(`${item.otherName}'s IOU is already up to date! ✓`);
                                    } else {
                                        toast(`Imported to ${item.otherName}'s IOU account! ✅`);
                                    }
                                } catch (e: any) {
                                    if (isMounted.current) Alert.alert('Error', e.message || 'Failed to import debt.');
                                }
                            },
                            { busyMessage: 'Importing to IOU...' }
                        );
                    },
                },
            ]
        );
    };

    const handleImportAllCloudDebtsToIou = async (debts: AggregatedDebtItem[], _type: 'owe' | 'owed') => {
        if (!debts.length) return;
        if (isGroupActionBusy) {
            showActionFeedback('Import already in progress...');
            return;
        }
        const items: ImportIouDebtItem[] = debts.map(d => ({
            personName: d.otherName,
            amount: d.amount,
            direction: d.direction === 'OWED_TO_YOU' ? 'THEY_OWE_YOU' : 'YOU_OWE_THEM',
            groupName: d.groupName,
        }));
        const uniqueGroupNames = Array.from(new Set(debts.map(d => d.groupName).filter(Boolean)));
        const headerGroupLabel = uniqueGroupNames.length === 1 ? uniqueGroupNames[0] : 'Cloud Groups';
        const opened = await openCloudImportIouModal(items, headerGroupLabel);
        if (opened) return;

        Alert.alert(
            'Import All to IOU Accounts',
            `Import all ${debts.length} pending cloud balance(s) into CleverCash IOU Accounts?\n\nBalances with your group members will be synced into your personal IOU ledgers.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Import All',
                    onPress: () => {
                        runGroupAction(
                            async () => {
                                try {
                                    const res = await syncMultipleGroupBalancesToLocalIou(items, 'Cloud Groups');
                                    if (isMounted.current) {
                                        Alert.alert(
                                            'IOUs Imported',
                                            `Successfully imported ${res.length} balance(s) into CleverCash IOU Accounts! 🎉`
                                        );
                                    }
                                } catch (e: any) {
                                    if (isMounted.current) Alert.alert('Error', e.message || 'Failed to import debts.');
                                }
                            },
                            { busyMessage: 'Importing balances...' }
                        );
                    },
                },
            ]
        );
    };

    const openRecycleBin = async () => {
        setRecycleBinTimestamp(Date.now());
        setShowRecycleBinModal(true);
        setIsLoadingRecycleBin(true);
        try {
            const deleted = await getRecycleBinGroupsOnce(user?.uid, user?.email);
            if (isMounted.current) {
                setRecycleBinGroups(deleted);
            }
        } catch (e) {
            console.warn('Error fetching recycle bin:', e);
        } finally {
            if (isMounted.current) setIsLoadingRecycleBin(false);
        }
    };

    const handleRestoreGroup = async (group: Group) => {
        setRestoringGroupId(group.id);
        try {
            await restoreGroup(
                group.id,
                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
            );
            toast(`"${group.name}" restored! 🎉`);
            const deleted = await getRecycleBinGroupsOnce(user?.uid, user?.email);
            if (isMounted.current) setRecycleBinGroups(deleted);
            await refreshGroups();
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to restore group.');
        } finally {
            if (isMounted.current) setRestoringGroupId(null);
        }
    };

    const handlePermanentDeleteFromRecycleBin = (group: Group) => {
        if (isGroupActionBusy) {
            showActionFeedback('Deletion already in progress...');
            return;
        }
        Alert.alert(
            'Delete Permanently',
            `Are you sure you want to permanently delete "${group.name}" from Firestore? All expenses, splits, and notifications will be deleted forever. This cannot be undone.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete Forever',
                    style: 'destructive',
                    onPress: () => {
                        runGroupAction(
                            async () => {
                                try {
                                    await permanentlyDeleteGroup(
                                        group.id,
                                        user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
                                    );
                                    toast(`"${group.name}" permanently deleted.`);
                                    const deleted = await getRecycleBinGroupsOnce(user?.uid, user?.email);
                                    if (isMounted.current) setRecycleBinGroups(deleted);
                                } catch (e: any) {
                                    if (isMounted.current) Alert.alert('Error', e.message || 'Failed to delete permanently.');
                                }
                            },
                            { busyMessage: 'Deleting group permanently...' }
                        );
                    },
                },
            ]
        );
    };

    const handleSaveProfile = async () => {
        setIsSavingProfile(true);
        try {
            // 1. Save custom display name (or revert to google name if empty or matches googleName)
            const newActiveName = await saveUserCustomDisplayName(tempCustomName);

            // 2. Save UPI ID
            const cleanedUpi = tempMyUpiId.trim();
            const savedUpi = await saveUserUpiId(cleanedUpi);
            setMyUpiId(savedUpi || '');

            // 3. Sync to all online groups in Firestore
            if (user?.uid) {
                await updateUserNameInAllGroups(user.uid, newActiveName);
                if (savedUpi !== null) {
                    await updateUserUpiInAllGroups(user.uid, savedUpi || '');
                }
            }

            // 4. Sync to all offline groups in SQLite
            await updateYourNameToAllGroups(newActiveName);
            if (savedUpi !== null) {
                await updateYourUpiToAllGroups(savedUpi || '');
            }

            // 5. Refresh auth context so all screens update active displayName
            await refreshAuth();
            if (user?.uid) {
                await refreshGroups();
            }

            setShowProfileUpiModal(false);
            toast('Group Profile updated successfully!');
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to update profile.');
        } finally {
            if (isMounted.current) setIsSavingProfile(false);
        }
    };

    const groupBalances = useMemo(() => {
        if (!selectedGroup) return [];
        return calculateGroupBalances(groupExpenses);
    }, [selectedGroup, groupExpenses]);

    const memberSpendingSummary: MemberSpendingSummary[] = useMemo(() => {
        if (!selectedGroup) return [];
        return calculateMemberSpendingSummary(selectedGroup.members, groupExpenses);
    }, [selectedGroup, groupExpenses]);

    // Pending settlements awaiting handshake
    const pendingIncomingSettlements = useMemo(() => {
        if (!selectedGroup || !currentUserId) return [];
        return groupExpenses.filter(exp =>
            exp.isSettlement &&
            exp.settlementStatus === 'PENDING' &&
            exp.splits?.some(s => s.uid === currentUserId)
        );
    }, [selectedGroup, groupExpenses, currentUserId]);

    const pendingOutgoingSettlements = useMemo(() => {
        if (!selectedGroup || !currentUserId) return [];
        return groupExpenses.filter(exp =>
            exp.isSettlement &&
            exp.settlementStatus === 'PENDING' &&
            exp.paidBy === currentUserId
        );
    }, [selectedGroup, groupExpenses, currentUserId]);

    // Real shared bill expenses only (excludes settlements so Expenses tab remains clean and unbloated)
    const pureExpenses = useMemo(() => {
        return groupExpenses.filter(exp => !exp.isSettlement);
    }, [groupExpenses]);

    // Confirmed two-party settlements for the balances/settlements tab
    const confirmedSettlements = useMemo(() => {
        return groupExpenses
            .filter(exp => exp.isSettlement && exp.settlementStatus === 'CONFIRMED')
            .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }, [groupExpenses]);

    // ─── Handlers ────────────────────────────────────────────────
    const onRefresh = useCallback(async () => {
        setRefreshing(true);
        await refreshGroups();
    }, [refreshGroups]);

    const handleCreateGroup = async () => {
        if (!user?.uid) {
            Alert.alert('Google Sign-In Required', 'CleverSplit strictly requires a verified Google account to create and manage shared groups for safety and accountability.');
            return;
        }
        if (!newGroupName.trim()) {
            Alert.alert('Oops', 'Give your group a name!');
            return;
        }

        const cleanCreatorName = creatorName.trim() || defaultCreatorName || '';
        if (!cleanCreatorName || cleanCreatorName.toLowerCase() === 'you') {
            Alert.alert('Your Name Required', 'Please enter your name so group members can identify you.');
            return;
        }

        await runGroupAction(
            async () => {
                setIsSubmitting(true);
                try {
                    const created = await createGroup(
                        newGroupName.trim(),
                        selectedEmoji,
                        user ? { uid: user.uid, displayName: cleanCreatorName, email: user.email || '' } : undefined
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
                    if (isMounted.current) Alert.alert('Error', e.message);
                } finally {
                    if (isMounted.current) setIsSubmitting(false);
                }
            },
            { busyMessage: 'Creating group, please wait...' }
        );
    };

    const handleJoinGroup = async () => {
        if (!user?.uid) {
            Alert.alert('Google Sign-In Required', 'CleverSplit strictly requires a verified Google account to join shared groups for safety and accountability.');
            return;
        }
        if (joinCode.trim().length < 4) {
            Alert.alert('Oops', 'Enter a valid invite code.');
            return;
        }
        await runGroupAction(
            async () => {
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
                    if (isMounted.current) Alert.alert('Error', e.message);
                } finally {
                    if (isMounted.current) setIsSubmitting(false);
                }
            },
            { busyMessage: 'Joining group, please wait...' }
        );
    };

    const handleDeleteGroup = (group: Group) => {
        if (group.createdBy !== currentUserId) {
            Alert.alert('Permission Denied', `Only the group creator (${group.createdByName}) can delete this group. You can leave the group instead.`);
            return;
        }
        setSelectedGroup(group);
        setDeleteConfirmText('');
        setShowAdminDeleteModal(true);
    };

    const handleConfirmAdminDeleteGroup = async () => {
        if (!selectedGroup) return;
        if (deleteConfirmText.trim().toLowerCase() !== selectedGroup.name.trim().toLowerCase()) {
            Alert.alert('Name Mismatch', 'Please type the exact group name to confirm moving to Recycle Bin.');
            return;
        }

        await runGroupAction(
            async () => {
                setIsDeletingGroup(true);
                try {
                    await deleteGroup(
                        selectedGroup.id,
                        user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
                    );
                    if (!isMounted.current) return;
                    setShowAdminDeleteModal(false);
                    setShowGroupDetail(false);
                    setShowGroupInfo(false);
                    setSelectedGroup(null);
                    setDeleteConfirmText('');
                    toast('Group moved to Recycle Bin. You can restore or delete it permanently anytime!');
                    await refreshGroups();
                } catch (e: any) {
                    if (isMounted.current) Alert.alert('Error', e.message || 'Failed to move group to Recycle Bin.');
                } finally {
                    if (isMounted.current) setIsDeletingGroup(false);
                }
            },
            { busyMessage: 'Deleting group, please wait...' }
        );
    };

    const handleLeaveGroup = (group: Group) => {
        if (isGroupActionBusy) {
            showActionFeedback('Action already in progress...');
            return;
        }
        Alert.alert('Leave Group', `Leave "${group.name}"? You can rejoin with the invite code.`, [
            { text: 'Cancel', style: 'cancel' },
            {
                text: 'Leave', style: 'destructive', onPress: () => {
                    runGroupAction(
                        async () => {
                            try {
                                await leaveGroup(
                                    group.id,
                                    user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
                                );
                                if (!isMounted.current) return;
                                setShowGroupDetail(false);
                                setShowGroupInfo(false);
                                setSelectedGroup(null);
                                toast('Left group');
                            } catch (e: any) {
                                if (isMounted.current) Alert.alert('Error', e.message);
                            }
                        },
                        { busyMessage: 'Leaving group...' }
                    );
                },
            },
        ]);
    };

    const handlePickReceipt = async (target: 'expense' | 'settlement', source: 'camera' | 'gallery') => {
        setIsPickingImage(true);
        try {
            const dataUri = await pickAndCompressReceipt(source);
            if (dataUri) {
                if (target === 'expense') {
                    setExpenseReceiptImage(dataUri);
                } else {
                    setSettleReceiptImage(dataUri);
                }
            }
        } finally {
            setIsPickingImage(false);
        }
    };

    const handlePickCustomExpenseIcon = async () => {
        try {
            const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (status !== 'granted') {
                Alert.alert('Permission Required', 'Camera roll permission is required to choose a custom icon.');
                return;
            }
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ImagePicker.MediaTypeOptions.Images,
                allowsEditing: true,
                aspect: [1, 1],
                quality: 0.7,
            });
            if (!result.canceled && result.assets && result.assets.length > 0) {
                const rawUri = result.assets[0].uri;
                const compressed = await compressCategoryIconForFirestore(rawUri);
                setExpenseCategoryIcon(compressed);
                setExpenseCategoryColor(colors.primary);
                if (!expenseCategory || expenseCategory === 'Miscellaneous') {
                    setExpenseCategory('Custom');
                }
            }
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to select custom icon.');
        }
    };

    const handleAddExpense = async () => {
        if (!user?.uid) {
            Alert.alert('Google Sign-In Required', 'CleverSplit strictly requires a verified Google account to record and split expenses.');
            return;
        }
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

        const payerMember = selectedGroup.members.find(m => m.uid === (selectedExpensePayerUid || currentUserId)) ||
            (user ? { uid: user.uid, displayName: user.displayName || 'You', email: user.email || '' } : selectedGroup.members[0]);
        const isPayerYou = Boolean(payerMember && payerMember.uid === currentUserId);
        const resolvedPersonalAccId =
            cloudExpPersonalAccId && personalAccounts.some(a => a.id === cloudExpPersonalAccId)
                ? cloudExpPersonalAccId
                : (personalAccounts[0]?.id || null);

        if (cloudExpDeductAccount && isPayerYou && personalAccounts.length > 0 && !resolvedPersonalAccId) {
            Alert.alert('Select Account', 'Please choose a personal account to deduct this expense from.');
            return;
        }

        const matchedPersonalCat =
            personalCategories.find(c => c.id === cloudExpPersonalCatId) ||
            personalCategories.find(c => c.name.toLowerCase() === expenseCategory.toLowerCase()) ||
            personalCategories[0] ||
            null;

        const computeDeductAmount = (splits: { uid: string; amount: number }[]) => {
            if (cloudExpDeductMode === 'FULL_AMOUNT') {
                return Math.round(amount * 100) / 100;
            }
            const mySplit = splits.find(s => s.uid === currentUserId);
            return mySplit ? Math.round(mySplit.amount * 100) / 100 : 0;
        };

        await runGroupAction(
            async () => {
                setIsSubmitting(true);
                try {
                    if (editingExpense) {
                        const updated = await updateGroupExpense(
                            selectedGroup.id,
                            editingExpense.id,
                            {
                                title: expenseTitle,
                                amount,
                                splitAmong: membersToSplit,
                                category: expenseCategory,
                                categoryIcon: expenseCategoryIcon || undefined,
                                categoryColor: expenseCategoryColor || undefined,
                                note: expenseNote || undefined,
                                paidByUser: payerMember ? { uid: payerMember.uid, displayName: payerMember.displayName, email: payerMember.email || '' } : undefined,
                                receiptImage: expenseReceiptImage,
                            },
                            user ? { uid: user.uid, displayName: user.displayName || 'You', email: user.email || '' } : undefined
                        );

                        const linkKey = buildCloudExpenseLinkKey(selectedGroup.id, editingExpense.id);
                        const existingLink = cloudSplitLinks[linkKey];
                        if (cloudExpDeductAccount && isPayerYou && resolvedPersonalAccId) {
                            const txAmount = computeDeductAmount(updated.splits || []);
                            const txTitle = `CleverSplit: ${expenseTitle.trim()}`;
                            const txNote = expenseNote.trim() || `CleverSplit (${selectedGroup.name}) • ${cloudExpDeductMode === 'FULL_AMOUNT' ? 'Full bill paid' : 'My share'}`;
                            try {
                                if (txAmount > 0) {
                                    const existingTx = existingLink ? await getTransactionById(existingLink.txId) : null;
                                    if (existingLink?.extraLinks?.length) {
                                        for (const extra of existingLink.extraLinks) {
                                            await deleteTransaction(extra.txId).catch(() => {});
                                        }
                                    }
                                    let linkedTxId: number;
                                    if (existingTx) {
                                        await updateTransaction(
                                            existingTx.id,
                                            txAmount,
                                            'EXPENSE',
                                            resolvedPersonalAccId,
                                            txTitle,
                                            existingTx.date,
                                            matchedPersonalCat?.id ?? null,
                                            expenseReceiptImage ?? existingTx.image_uri ?? null,
                                            txNote,
                                            true
                                        );
                                        linkedTxId = existingTx.id;
                                    } else {
                                        linkedTxId = await addTransaction(
                                            txAmount,
                                            'EXPENSE',
                                            resolvedPersonalAccId,
                                            txTitle,
                                            matchedPersonalCat?.id ?? null,
                                            txNote,
                                            expenseReceiptImage || null,
                                            new Date(editingExpense.createdAt || Date.now()).toISOString()
                                        );
                                    }
                                    const nextLinks = await setCloudSplitLink(linkKey, {
                                        txId: linkedTxId,
                                        accountId: resolvedPersonalAccId,
                                        categoryId: matchedPersonalCat?.id ?? null,
                                        kind: 'EXPENSE',
                                        mode: cloudExpDeductMode,
                                        amount: txAmount,
                                        updatedAt: Date.now(),
                                    });
                                    if (isMounted.current) setCloudSplitLinks(nextLinks);
                                    await refreshPersonalFinanceData();
                                } else if (existingLink) {
                                    await deleteTransaction(existingLink.txId).catch(() => {});
                                    if (existingLink.extraLinks?.length) {
                                        for (const extra of existingLink.extraLinks) {
                                            await deleteTransaction(extra.txId).catch(() => {});
                                        }
                                    }
                                    const nextLinks = await removeCloudSplitLink(linkKey);
                                    if (isMounted.current) setCloudSplitLinks(nextLinks);
                                    await refreshPersonalFinanceData();
                                }
                            } catch (syncErr: any) {
                                if (isMounted.current) {
                                    Alert.alert('Account Sync Notice', `Group expense was updated, but updating your personal account failed: ${syncErr?.message || 'Unknown error'}`);
                                }
                            }
                        } else if (existingLink) {
                            await deleteTransaction(existingLink.txId).catch(() => {});
                            if (existingLink.extraLinks?.length) {
                                for (const extra of existingLink.extraLinks) {
                                    await deleteTransaction(extra.txId).catch(() => {});
                                }
                            }
                            const nextLinks = await removeCloudSplitLink(linkKey);
                            if (isMounted.current) setCloudSplitLinks(nextLinks);
                            await refreshPersonalFinanceData();
                        }

                        if (isMounted.current && selectedExpenseForDetailRef.current?.id === editingExpense.id) {
                            setSelectedExpenseForDetail(updated);
                        }
                        if (isMounted.current) {
                            setShowAddExpense(false);
                            setEditingExpense(null);
                            resetExpenseForm();
                        }
                        toast('Expense updated!');
                    } else {
                        const created = await addGroupExpense(
                            selectedGroup.id,
                            expenseTitle,
                            amount,
                            membersToSplit,
                            expenseCategory,
                            expenseNote || undefined,
                            payerMember ? { uid: payerMember.uid, displayName: payerMember.displayName, email: payerMember.email || '' } : undefined,
                            expenseReceiptImage || undefined,
                            user ? { uid: user.uid, displayName: user.displayName || 'You', email: user.email || '' } : undefined,
                            expenseCategoryIcon || undefined,
                            expenseCategoryColor || undefined
                        );

                        let deductedAccName: string | null = null;
                        if (cloudExpDeductAccount && isPayerYou && resolvedPersonalAccId) {
                            const txAmount = computeDeductAmount(created.splits || []);
                            if (txAmount > 0) {
                                try {
                                    const txTitle = `CleverSplit: ${expenseTitle.trim()}`;
                                    const txNote = expenseNote.trim() || `CleverSplit (${selectedGroup.name}) • ${cloudExpDeductMode === 'FULL_AMOUNT' ? 'Full bill paid' : 'My share'}`;
                                    const txId = await addTransaction(
                                        txAmount,
                                        'EXPENSE',
                                        resolvedPersonalAccId,
                                        txTitle,
                                        matchedPersonalCat?.id ?? null,
                                        txNote,
                                        expenseReceiptImage || null,
                                        new Date().toISOString()
                                    );
                                    const linkKey = buildCloudExpenseLinkKey(selectedGroup.id, created.id);
                                    const nextLinks = await setCloudSplitLink(linkKey, {
                                        txId,
                                        accountId: resolvedPersonalAccId,
                                        categoryId: matchedPersonalCat?.id ?? null,
                                        kind: 'EXPENSE',
                                        mode: cloudExpDeductMode,
                                        amount: txAmount,
                                        updatedAt: Date.now(),
                                    });
                                    if (isMounted.current) setCloudSplitLinks(nextLinks);
                                    deductedAccName = personalAccounts.find(a => a.id === resolvedPersonalAccId)?.name || 'Account';
                                    await refreshPersonalFinanceData();
                                } catch (syncErr: any) {
                                    if (isMounted.current) {
                                        Alert.alert('Account Sync Notice', `Group expense was saved, but deducting from your personal account failed: ${syncErr?.message || 'Unknown error'}`);
                                    }
                                }
                            }
                        }

                        if (isMounted.current) {
                            setShowAddExpense(false);
                            resetExpenseForm();
                        }
                        toast(deductedAccName ? `Expense added & deducted from ${deductedAccName}!` : 'Expense added!');
                    }
                } catch (e: any) {
                    if (isMounted.current) Alert.alert('Error', e.message);
                } finally {
                    if (isMounted.current) setIsSubmitting(false);
                }
            },
            { busyMessage: 'Saving expense, please wait...' }
        );
    };

    const handleUnlinkCloudExpense = useCallback((expense: GroupExpense) => {
        const linkKey = buildCloudExpenseLinkKey(expense.groupId, expense.id);
        const link = cloudSplitLinks[linkKey];
        if (!link) return;
        Alert.alert(
            'Unlink from Personal Account',
            `Remove the linked transaction (${formatAmount(link.amount)}) from your personal account and revert its balance? The group expense will remain.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Unlink & Revert',
                    style: 'destructive',
                    onPress: () => {
                        runGroupAction(
                            async () => {
                                try {
                                    await deleteTransaction(link.txId).catch(() => {});
                                    if (link.extraLinks?.length) {
                                        for (const extra of link.extraLinks) {
                                            await deleteTransaction(extra.txId).catch(() => {});
                                        }
                                    }
                                    const nextLinks = await removeCloudSplitLink(linkKey);
                                    if (isMounted.current) setCloudSplitLinks(nextLinks);
                                    await refreshPersonalFinanceData();
                                    toast('Unlinked & personal balance reverted');
                                } catch (e: any) {
                                    if (isMounted.current) Alert.alert('Error', e.message || 'Failed to unlink expense.');
                                }
                            },
                            { busyMessage: 'Unlinking expense...' }
                        );
                    },
                },
            ]
        );
    }, [cloudSplitLinks, formatAmount, refreshPersonalFinanceData, runGroupAction]);

    const handleDeleteExpense = useCallback((expense: GroupExpense) => {
        if (isGroupActionBusy) {
            showActionFeedback('Action already in progress...');
            return;
        }
        const isSettlement = !!expense.isSettlement;
        Alert.alert(
            isSettlement ? 'Delete Settlement' : 'Delete Expense',
            `Delete "${expense.title}"? Any linked personal transaction will also be removed and reverted.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: () => {
                        runGroupAction(
                            async () => {
                                try {
                                    await deleteGroupExpense(
                                        expense.groupId,
                                        expense.id,
                                        expense.amount,
                                        expense.isSettlement,
                                        user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
                                    );
                                    const relatedLinks = await getCloudExpenseRelatedLinks(expense.groupId, expense.id);
                                    if (relatedLinks.length > 0) {
                                        for (const { link } of relatedLinks) {
                                            await deleteTransaction(link.txId).catch(() => {});
                                            if (link.extraLinks?.length) {
                                                for (const extra of link.extraLinks) {
                                                    await deleteTransaction(extra.txId).catch(() => {});
                                                }
                                            }
                                        }
                                        const nextLinks = await removeCloudSplitLinksByKeys(relatedLinks.map(r => r.key));
                                        if (isMounted.current) setCloudSplitLinks(nextLinks);
                                        await refreshPersonalFinanceData();
                                    }
                                    if (isMounted.current && selectedExpenseForDetailRef.current?.id === expense.id) {
                                        setShowExpenseDetailModal(false);
                                        setSelectedExpenseForDetail(null);
                                    }
                                    toast(isSettlement ? 'Settlement deleted' : 'Expense deleted');
                                } catch (e: any) {
                                    if (isMounted.current) Alert.alert('Error', e.message);
                                }
                            },
                            { busyMessage: 'Deleting expense...' }
                        );
                    },
                },
            ]
        );
    }, [isGroupActionBusy, runGroupAction, user, refreshPersonalFinanceData]);

    // Deliberate status toggling with personal account deposit/revert when you paid the bill
    const handleToggleSplitSettled = useCallback(async (expense: GroupExpense, splitUid: string, currentlyPaid: boolean) => {
        if (isGroupActionBusy) {
            showActionFeedback('Updating split status...');
            return;
        }
        const targetSplit = expense.splits.find(s => s.uid === splitUid);
        const linkKey = buildCloudSplitSettledLinkKey(expense.groupId, expense.id, splitUid);

        if (!currentlyPaid && expense.paidBy === currentUserId && targetSplit && targetSplit.amount > 0) {
            const { spendable } = await refreshPersonalFinanceData();
            if (spendable.length > 0) {
                setSplitSettleModal({
                    visible: true,
                    expense,
                    splitUid,
                    memberName: targetSplit.displayName || 'Member',
                    amount: targetSplit.amount,
                    depositAccount: true,
                    accountId: spendable[0]?.id || null,
                });
                return;
            }
        }

        const actionText = currentlyPaid ? 'mark as pending' : 'mark as settled';
        Alert.alert(
            'Confirm Status Change',
            `Are you sure you want to ${actionText} for this member?${currentlyPaid && cloudSplitLinks[linkKey] ? '\n\nThe linked deposit in your personal account will also be reverted.' : ''}`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Confirm',
                    onPress: () => {
                        runGroupAction(
                            async () => {
                                try {
                                    await setExpenseSplitSettled(expense.groupId, expense.id, splitUid, !currentlyPaid);
                                    if (currentlyPaid && cloudSplitLinks[linkKey]) {
                                        await deleteTransaction(cloudSplitLinks[linkKey].txId).catch(() => {});
                                        const nextLinks = await removeCloudSplitLink(linkKey);
                                        if (isMounted.current) setCloudSplitLinks(nextLinks);
                                        await refreshPersonalFinanceData();
                                    }
                                    if (isMounted.current) {
                                        setSelectedExpenseForDetail(prev => {
                                            if (!prev) return null;
                                            return {
                                                ...prev,
                                                splits: prev.splits.map(s => s.uid === splitUid ? { ...s, isPaid: !currentlyPaid } : s),
                                            };
                                        });
                                    }
                                    toast(currentlyPaid ? 'Marked as pending' : 'Marked as settled');
                                } catch (e: any) {
                                    if (isMounted.current) Alert.alert('Error', e.message || 'Failed to update split status.');
                                }
                            },
                            { busyMessage: 'Updating split status...' }
                        );
                    },
                },
            ]
        );
    }, [isGroupActionBusy, runGroupAction, currentUserId, cloudSplitLinks, refreshPersonalFinanceData]);

    const handleConfirmSplitSettledModal = async () => {
        const { expense, splitUid, memberName, amount, depositAccount, accountId } = splitSettleModal;
        if (!expense) return;
        const resolvedAccId = depositAccount ? (accountId || personalAccounts[0]?.id || null) : null;
        if (depositAccount && !resolvedAccId) {
            Alert.alert('Select Account', 'Please choose a personal account to deposit this repayment into.');
            return;
        }
        setIsUpdatingSplitSettle(true);
        try {
            await setExpenseSplitSettled(expense.groupId, expense.id, splitUid, true);
            if (depositAccount && resolvedAccId && amount > 0) {
                const txId = await addTransaction(
                    Math.round(amount * 100) / 100,
                    'INCOME',
                    resolvedAccId,
                    `Settlement from ${memberName}`,
                    null,
                    `CleverSplit (${selectedGroup?.name || 'Group'}): ${expense.title}`,
                    null,
                    new Date().toISOString()
                );
                const linkKey = buildCloudSplitSettledLinkKey(expense.groupId, expense.id, splitUid);
                const nextLinks = await setCloudSplitLink(linkKey, {
                    txId,
                    accountId: resolvedAccId,
                    kind: 'SPLIT_SETTLED',
                    amount: Math.round(amount * 100) / 100,
                    updatedAt: Date.now(),
                });
                if (isMounted.current) setCloudSplitLinks(nextLinks);
                await refreshPersonalFinanceData();
            }
            if (isMounted.current) {
                setSelectedExpenseForDetail(prev => {
                    if (!prev) return null;
                    return {
                        ...prev,
                        splits: prev.splits.map(s => s.uid === splitUid ? { ...s, isPaid: true } : s),
                    };
                });
                setSplitSettleModal(prev => ({ ...prev, visible: false }));
            }
            toast(depositAccount && resolvedAccId ? 'Marked settled & deposited!' : 'Marked as settled');
        } catch (e: any) {
            if (isMounted.current) Alert.alert('Error', e.message || 'Failed to update split status.');
        } finally {
            if (isMounted.current) setIsUpdatingSplitSettle(false);
        }
    };

    // ─── Settlement Workflow Handlers ────────────────────────────
    const openSettleModal = useCallback(async (bal: MemberBalance) => {
        if (selectedGroup?.settings?.allowMemberSettle === false && !isCurrentUserAdmin) {
            Alert.alert('Permission Restricted', 'Only group admins are permitted to record settlements in this group.');
            return;
        }
        setSettlingBalance(bal);
        setSettleAmount(bal.amount > 0 ? bal.amount.toFixed(2) : '');
        setSettleNote('');
        setSettleReceiptImage(null);
        const { spendable } = await refreshPersonalFinanceData();
        setCloudSettleLinkAccount(spendable.length > 0);
        setCloudSettleAccountId(spendable[0]?.id || null);
        setShowSettleModal(true);
    }, [selectedGroup, isCurrentUserAdmin, refreshPersonalFinanceData]);

    const handleRecordSettlement = async () => {
        if (!user?.uid) {
            Alert.alert('Google Sign-In Required', 'CleverSplit strictly requires a verified Google account to record settlements.');
            return;
        }
        if (!selectedGroup || !settlingBalance) return;
        if (isSubmittingSettlementRef.current || isSubmittingSettlement) return;

        const amt = parseFloat(settleAmount);
        if (isNaN(amt) || amt <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid settlement amount.');
            return;
        }

        const isUserPayer = settlingBalance.from === currentUserId;
        const isUserReceiver = settlingBalance.to === currentUserId;
        const resolvedSettleAccId =
            cloudSettleLinkAccount && (isUserPayer || isUserReceiver)
                ? (cloudSettleAccountId && personalAccounts.some(a => a.id === cloudSettleAccountId)
                    ? cloudSettleAccountId
                    : (personalAccounts[0]?.id || null))
                : null;
        if (cloudSettleLinkAccount && (isUserPayer || isUserReceiver) && personalAccounts.length > 0 && !resolvedSettleAccId) {
            Alert.alert('Select Account', 'Please choose a personal account for this settlement.');
            return;
        }

        isSubmittingSettlementRef.current = true;
        setIsSubmittingSettlement(true);
        try {
            const createdSettlement = await recordGroupSettlement(
                selectedGroup.id,
                { uid: settlingBalance.from, displayName: settlingBalance.fromName },
                { uid: settlingBalance.to, displayName: settlingBalance.toName },
                amt,
                settleNote || undefined,
                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined,
                settleReceiptImage || undefined
            );

            let syncedAccName: string | null = null;
            if (resolvedSettleAccId && (isUserPayer || isUserReceiver)) {
                try {
                    const txId = await addTransaction(
                        Math.round(amt * 100) / 100,
                        isUserPayer ? 'EXPENSE' : 'INCOME',
                        resolvedSettleAccId,
                        isUserPayer
                            ? `Settlement to ${settlingBalance.toName}`
                            : `Settlement from ${settlingBalance.fromName}`,
                        null,
                        `CleverSplit (${selectedGroup.name}) settlement${settleNote ? ` • ${settleNote}` : ''}`,
                        settleReceiptImage || null,
                        new Date().toISOString()
                    );
                    const linkKey = buildCloudSettlementLinkKey(selectedGroup.id, createdSettlement.id);
                    const nextLinks = await setCloudSplitLink(linkKey, {
                        txId,
                        accountId: resolvedSettleAccId,
                        kind: 'SETTLEMENT',
                        amount: Math.round(amt * 100) / 100,
                        updatedAt: Date.now(),
                    });
                    if (isMounted.current) setCloudSplitLinks(nextLinks);
                    syncedAccName = personalAccounts.find(a => a.id === resolvedSettleAccId)?.name || 'Account';
                    await refreshPersonalFinanceData();
                } catch (syncErr: any) {
                    if (isMounted.current) {
                        Alert.alert('Account Sync Notice', `Settlement recorded in group, but updating your personal account failed: ${syncErr?.message || 'Unknown error'}`);
                    }
                }
            }

            // Counterpart identification: notify the other party
            const counterpartUid = isUserPayer ? settlingBalance.to : settlingBalance.from;
            const counterpartName = isUserPayer ? settlingBalance.toName : settlingBalance.fromName;

            setShowSettleModal(false);
            setSettlingBalance(null);
            setSettleAmount('');
            setSettleNote('');
            setSettleReceiptImage(null);

            const notifType = isUserPayer ? 'SETTLEMENT_RECORDED' : 'SETTLEMENT_CONFIRMED';

            if (counterpartUid && counterpartUid !== currentUserId) {
                try {
                    await sendGroupNotification({
                        groupId: selectedGroup.id,
                        groupName: selectedGroup.name,
                        toUid: counterpartUid,
                        toName: counterpartName,
                        amount: amt,
                        type: notifType,
                        note: settleNote || undefined,
                    }, user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined);
                    toast(isUserPayer
                        ? `Payment recorded${syncedAccName ? ` & deducted from ${syncedAccName}` : ''}! Notified ${counterpartName}.`
                        : `Receipt confirmed${syncedAccName ? ` & deposited to ${syncedAccName}` : ''}! Notified ${counterpartName}.`
                    );
                } catch (notifErr: any) {
                    toast(`Settlement recorded${syncedAccName ? ` (${syncedAccName} updated)` : ''}! (${notifErr.message || 'Notification skipped'})`);
                }
            } else {
                toast(syncedAccName ? `Settlement recorded & ${syncedAccName} updated!` : 'Settlement recorded!');
            }
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to record settlement.');
        } finally {
            isSubmittingSettlementRef.current = false;
            setIsSubmittingSettlement(false);
        }
    };

    const executeConfirmSettlement = useCallback(async (
        expense: GroupExpense,
        depositAccountId: number | null
    ) => {
        if (!selectedGroup) return;
        await confirmGroupSettlement(
            expense.groupId,
            expense.id,
            user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
        );

        let depositedName: string | null = null;
        if (depositAccountId && expense.splits?.[0]?.uid === currentUserId) {
            try {
                const txId = await addTransaction(
                    Math.round(expense.amount * 100) / 100,
                    'INCOME',
                    depositAccountId,
                    `Settlement from ${expense.paidByName}`,
                    null,
                    `CleverSplit (${selectedGroup.name}) settlement`,
                    expense.receiptImage || null,
                    new Date().toISOString()
                );
                const linkKey = buildCloudSettlementLinkKey(expense.groupId, expense.id);
                const nextLinks = await setCloudSplitLink(linkKey, {
                    txId,
                    accountId: depositAccountId,
                    kind: 'SETTLEMENT',
                    amount: Math.round(expense.amount * 100) / 100,
                    updatedAt: Date.now(),
                });
                if (isMounted.current) setCloudSplitLinks(nextLinks);
                depositedName = personalAccounts.find(a => a.id === depositAccountId)?.name || 'Account';
                await refreshPersonalFinanceData();
            } catch (syncErr: any) {
                if (isMounted.current) {
                    Alert.alert('Account Sync Notice', `Settlement confirmed, but depositing into your personal account failed: ${syncErr?.message || 'Unknown error'}`);
                }
            }
        }

        try {
            await sendGroupNotification({
                groupId: expense.groupId,
                groupName: selectedGroup.name,
                toUid: expense.paidBy,
                toName: expense.paidByName,
                amount: expense.amount,
                type: 'SETTLEMENT_CONFIRMED',
            }, user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined);
        } catch (nErr) {
            console.warn('Failed to send confirmed notification:', nErr);
        }

        if (isMounted.current && selectedExpenseForDetailRef.current?.id === expense.id) {
            setSelectedExpenseForDetail(prev => prev ? {
                ...prev,
                settlementStatus: 'CONFIRMED',
                settlementConfirmedBy: currentUserId || '',
                settlementConfirmedByName: user?.displayName || 'You',
                settlementConfirmedAt: Date.now(),
            } : null);
        }

        toast(depositedName ? `Confirmed & deposited to ${depositedName}!` : 'Settlement confirmed! Balance cleared.');
    }, [selectedGroup, user, currentUserId, personalAccounts, refreshPersonalFinanceData]);

    const handleConfirmSettlement = useCallback(async (expense: GroupExpense) => {
        if (!user?.uid) {
            Alert.alert('Google Sign-In Required', 'CleverSplit strictly requires a verified Google account to confirm settlements.');
            return;
        }
        if (!selectedGroup) return;
        if (isGroupActionBusy) {
            showActionFeedback('Processing settlement...');
            return;
        }
        const isRecipientYou = expense.splits?.[0]?.uid === currentUserId;
        if (isRecipientYou) {
            const { spendable } = await refreshPersonalFinanceData();
            if (spendable.length > 0) {
                setConfirmReceiptModal({
                    visible: true,
                    expense,
                    depositAccount: true,
                    accountId: spendable[0]?.id || null,
                });
                return;
            }
        }
        Alert.alert(
            'Confirm Cash Receipt 🤝',
            `Did you receive ${formatAmount(expense.amount, { forcedDecimals: 2 })} in cash from ${expense.paidByName}?\n\nConfirming will clear this debt from both your balances.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Confirm Received ✅',
                    onPress: () => {
                        runGroupAction(
                            async () => {
                                try {
                                    await executeConfirmSettlement(expense, null);
                                } catch (err: any) {
                                    if (isMounted.current) Alert.alert('Error', err.message || 'Failed to confirm settlement.');
                                }
                            },
                            { busyMessage: 'Confirming cash receipt...' }
                        );
                    },
                },
            ]
        );
    }, [selectedGroup, user, currentUserId, isGroupActionBusy, runGroupAction, formatAmount, refreshPersonalFinanceData, executeConfirmSettlement]);

    const handleSubmitConfirmReceiptModal = async () => {
        const { expense, depositAccount, accountId } = confirmReceiptModal;
        if (!expense) return;
        const resolvedAccId = depositAccount ? (accountId || personalAccounts[0]?.id || null) : null;
        if (depositAccount && !resolvedAccId) {
            Alert.alert('Select Account', 'Please choose a personal account to deposit this payment into.');
            return;
        }
        setIsConfirmingReceipt(true);
        try {
            await executeConfirmSettlement(expense, resolvedAccId);
            if (isMounted.current) {
                setConfirmReceiptModal({ visible: false, expense: null, depositAccount: true, accountId: null });
            }
        } catch (err: any) {
            if (isMounted.current) Alert.alert('Error', err.message || 'Failed to confirm settlement.');
        } finally {
            if (isMounted.current) setIsConfirmingReceipt(false);
        }
    };

    const handleDeclineSettlement = useCallback(async (expense: GroupExpense) => {
        if (!user?.uid) {
            Alert.alert('Google Sign-In Required', 'CleverSplit strictly requires a verified Google account to decline settlements.');
            return;
        }
        if (!selectedGroup) return;
        if (isGroupActionBusy) {
            showActionFeedback('Processing settlement...');
            return;
        }

        if (expense.settlementStatus === 'CANCELLED') {
            Alert.alert('Notice', 'This settlement was already auto-resolved because the debt was cleared.');
            return;
        }

        // Check if there is already a confirmed settlement for this payer in this group
        const isDebtAlreadySettled = groupExpenses.some(e =>
            e.isSettlement &&
            e.settlementStatus === 'CONFIRMED' &&
            e.paidBy === expense.paidBy &&
            e.splits?.[0]?.uid === currentUserId
        );

        Alert.alert(
            'Decline Settlement ❌',
            isDebtAlreadySettled
                ? `This debt from ${expense.paidByName} was already confirmed settled.\n\nDo you want to dismiss this duplicate claim?`
                : `Are you sure you want to decline this ${formatAmount(expense.amount, { forcedDecimals: 2 })} cash settlement claim from ${expense.paidByName}?\n\nThe outstanding debt will NOT be cleared.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: isDebtAlreadySettled ? 'Dismiss Claim' : 'Decline Claim',
                    style: 'destructive',
                    onPress: () => {
                        runGroupAction(
                            async () => {
                                try {
                                    await declineGroupSettlement(
                                        expense.groupId,
                                        expense.id,
                                        undefined,
                                        user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
                                    );

                                    if (!isDebtAlreadySettled) {
                                        try {
                                            await sendGroupNotification({
                                                groupId: expense.groupId,
                                                groupName: selectedGroup.name,
                                                toUid: expense.paidBy,
                                                toName: expense.paidByName,
                                                amount: expense.amount,
                                                type: 'SETTLEMENT_DECLINED',
                                            }, user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined);
                                        } catch (nErr) {
                                            console.warn('Failed to send declined notification:', nErr);
                                        }
                                    }

                                    if (isMounted.current && selectedExpenseForDetailRef.current?.id === expense.id) {
                                        setSelectedExpenseForDetail(prev => prev ? {
                                            ...prev,
                                            settlementStatus: 'DECLINED',
                                            settlementDeclinedBy: currentUserId || '',
                                            settlementDeclinedByName: user?.displayName || 'You',
                                            settlementDeclinedAt: Date.now(),
                                        } : null);
                                    }

                                    toast(isDebtAlreadySettled ? 'Duplicate claim dismissed.' : 'Settlement claim declined.');
                                } catch (err: any) {
                                    if (isMounted.current) Alert.alert('Error', err.message || 'Failed to decline settlement.');
                                }
                            },
                            { busyMessage: 'Declining settlement claim...' }
                        );
                    },
                },
            ]
        );
    }, [selectedGroup, user, currentUserId, groupExpenses, isGroupActionBusy, runGroupAction, formatAmount]);

    const handleSendSettlementReminder = async (bal: MemberBalance) => {
        if (!selectedGroup) return;
        const counterpartUid = bal.from === currentUserId ? bal.to : bal.from;
        const counterpartName = bal.from === currentUserId ? bal.toName : bal.fromName;

        if (!counterpartUid || counterpartUid === currentUserId) return;

        setSendingReminderForUid(counterpartUid);
        try {
            await sendGroupNotification({
                groupId: selectedGroup.id,
                groupName: selectedGroup.name,
                toUid: counterpartUid,
                toName: counterpartName,
                amount: bal.amount,
                type: 'SETTLEMENT_REMINDER',
            }, user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined);
            toast(`Reminder sent to ${counterpartName}!`);
        } catch (e: any) {
            Alert.alert('Notification Notice', e.message || 'Failed to send reminder.');
        } finally {
            setSendingReminderForUid(null);
        }
    };


    // ─── Add to Personal CleverCash Expenses ─────────────────────
    const openAddToPersonalModal = async (params: {
        title: string;
        amount: number;
        categoryName?: string;
        note?: string;
        linkTarget?: {
            groupId: string;
            expenseId: string;
            mode: 'FULL_AMOUNT' | 'SHARE_ONLY';
        };
    }) => {
        const { spendable: accs, dbCats: cats } = await refreshPersonalFinanceData();

        let matchedCatId: number | null = null;
        if (params.categoryName && cats.length > 0) {
            const found = cats.find(
                c => c.name.toLowerCase() === params.categoryName?.toLowerCase()
            );
            if (found) matchedCatId = found.id;
        }
        if (!matchedCatId && cats.length > 0) {
            matchedCatId = cats[0].id;
        }

        setSelectedPersonalCategoryId(matchedCatId);
        setSelectedPersonalAccountId(accs.length > 0 ? accs[0].id : null);
        setPersonalExpenseIsSplitMode(false);
        setPersonalExpenseSplitAmounts({});
        setPersonalExpenseTitle(params.title);
        setPersonalExpenseAmount(params.amount > 0 ? params.amount.toFixed(2) : '');
        setPersonalExpenseNote(params.note || '');
        setPersonalExpenseLinkTarget(params.linkTarget || null);
        setShowAddToPersonalModal(true);
    };

    const handleSavePersonalExpense = async () => {
        const amt = parseFloat(personalExpenseAmount);
        if (isNaN(amt) || amt <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid expense amount.');
            return;
        }

        const useSplitPersonal = personalExpenseIsSplitMode && personalAccounts.length >= 2;
        let allocs: { accountId: number; amount: number }[] = [];
        if (useSplitPersonal) {
            allocs = parseSplitAmountsToAllocations(personalExpenseSplitAmounts);
            const check = validateAllocations(amt, allocs);
            if (!check.valid) {
                Alert.alert('Check Account Split', check.error || 'Allocated amounts must equal the expense amount.');
                return;
            }
        } else {
            if (!selectedPersonalAccountId) {
                Alert.alert('No Account Selected', 'Please select a personal account to record this expense.');
                return;
            }
            allocs = [{ accountId: selectedPersonalAccountId, amount: Math.round(amt * 100) / 100 }];
        }

        setIsSavingPersonalExpense(true);
        try {
            const baseTitle = personalExpenseTitle.trim() || 'Group Expense Share';
            const createdSlices: { txId: number; accountId: number; amount: number }[] = [];
            for (const slice of allocs) {
                const sliceAccName = personalAccounts.find(a => a.id === slice.accountId)?.name || 'Account';
                const sliceTitle = allocs.length > 1 ? `${baseTitle} (${sliceAccName})` : baseTitle;
                const txId = await addTransaction(
                    slice.amount,
                    'EXPENSE',
                    slice.accountId,
                    sliceTitle,
                    selectedPersonalCategoryId,
                    personalExpenseNote.trim() || null,
                    null,
                    new Date().toISOString()
                );
                createdSlices.push({ txId, accountId: slice.accountId, amount: slice.amount });
            }

            if (personalExpenseLinkTarget && createdSlices.length > 0) {
                const linkKey = buildCloudExpenseLinkKey(
                    personalExpenseLinkTarget.groupId,
                    personalExpenseLinkTarget.expenseId
                );
                const primary = createdSlices[0];
                const extras = createdSlices.slice(1);
                const nextLinks = await setCloudSplitLink(linkKey, {
                    txId: primary.txId,
                    accountId: primary.accountId,
                    categoryId: selectedPersonalCategoryId,
                    kind: 'EXPENSE',
                    mode: personalExpenseLinkTarget.mode,
                    amount: Math.round(amt * 100) / 100,
                    ...(extras.length > 0 ? { extraLinks: extras } : {}),
                    updatedAt: Date.now(),
                });
                if (isMounted.current) setCloudSplitLinks(nextLinks);
            }
            await refreshPersonalFinanceData();
            setShowAddToPersonalModal(false);
            setPersonalExpenseLinkTarget(null);
            setPersonalExpenseIsSplitMode(false);
            setPersonalExpenseSplitAmounts({});
            toast(
                allocs.length > 1
                    ? `Saved across ${formatAllocatedAccountNames(allocs, personalAccounts)}!`
                    : 'Saved to personal expenses!'
            );
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to save personal expense.');
        } finally {
            setIsSavingPersonalExpense(false);
        }
    };

    const handleShareCloudSettlementWhatsApp = async () => {
        if (!selectedGroup) return;
        try {
            const totalSpent = groupExpenses.reduce((sum, e) => sum + (e.isSettlement ? 0 : e.amount), 0);
            const text = formatCloudGroupSettlementSummary(
                selectedGroup.name,
                currencySymbol,
                totalSpent,
                groupBalances
            );
            await Share.share({ message: text });
        } catch { /* cancelled */ }
    };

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
        setExpenseCategoryIcon(GROUP_CATEGORIES[0].icon);
        setExpenseCategoryColor(GROUP_CATEGORIES[0].color);
        setExpenseNote('');
        setSelectedSplitMembers([]);
        setSelectedExpensePayerUid(currentUserId || '');
        setExpenseReceiptImage(null);
        setCloudExpDeductAccount(personalAccounts.length > 0);
        setCloudExpDeductMode('FULL_AMOUNT');
        setCloudExpPersonalAccId(personalAccounts[0]?.id || null);
        setCloudExpPersonalCatId(null);
    };

    const openGroupDetail = useCallback((group: Group, initialTab: 'expenses' | 'balances' | 'spending' = 'expenses') => {
        setGroupExpenses([]);
        setLoadedExpensesGroupId(null);
        setSelectedGroup(group);
        setSelectedSplitMembers(group.memberUids);
        setDetailTab(initialTab);
        setShowGroupDetail(true);
        refreshPersonalFinanceData();
    }, [refreshPersonalFinanceData]);

    // ─── Deep Linking & Notification Parameter Handling ─────────
    useEffect(() => {
        const openGroupId = localParams.openGroupId;
        const openTab = localParams.openTab;
        if (openGroupId && groups.length > 0) {
            const target = groups.find(g => g.id === openGroupId);
            if (target) {
                const timer = setTimeout(() => {
                    openGroupDetail(target, openTab === 'balances' ? 'balances' : 'expenses');
                    router.setParams({ openGroupId: '', openTab: '' });
                }, 0);
                return () => clearTimeout(timer);
            }
        }
    }, [localParams.openGroupId, localParams.openTab, groups, router, openGroupDetail]);

    const openAddExpense = useCallback(() => {
        if (!selectedGroup) return;
        if (selectedGroup.settings?.allowMemberAddExpense === false && !isCurrentUserAdmin) {
            Alert.alert('Permission Restricted', 'Only group admins are permitted to add shared expenses in this group.');
            return;
        }
        setEditingExpense(null);
        setExpenseTitle('');
        setExpenseAmount('');
        setExpenseNote('');
        setSelectedSplitMembers(selectedGroup.memberUids);
        setSelectedExpensePayerUid(currentUserId || selectedGroup.members[0]?.uid || '');
        setExpenseCategory(GROUP_CATEGORIES[0].name);
        setExpenseCategoryIcon(GROUP_CATEGORIES[0].icon);
        setExpenseCategoryColor(GROUP_CATEGORIES[0].color);
        setExpenseReceiptImage(null);
        setCloudExpDeductAccount(personalAccounts.length > 0);
        setCloudExpDeductMode('FULL_AMOUNT');
        setCloudExpPersonalAccId(personalAccounts[0]?.id || null);
        setCloudExpPersonalCatId(null);
        refreshPersonalFinanceData().then(({ spendable }) => {
            if (!isMounted.current) return;
            setCloudExpPersonalAccId(prev => (prev && spendable.some(a => a.id === prev) ? prev : (spendable[0]?.id || null)));
            if (spendable.length > 0) {
                setCloudExpDeductAccount(true);
            } else {
                setCloudExpDeductAccount(false);
            }
        }).catch(() => {});
        setShowAddExpense(true);
    }, [selectedGroup, currentUserId, isCurrentUserAdmin, personalAccounts, refreshPersonalFinanceData]);

    const handleStartEditExpense = (expense: GroupExpense) => {
        if (!selectedGroup) return;
        if (selectedGroup.settings?.onlyAdminCanEditExpense && !isCurrentUserAdmin) {
            Alert.alert('Permission Restricted', 'Only group admins are permitted to edit expenses in this group.');
            return;
        }
        const linkKey = buildCloudExpenseLinkKey(expense.groupId, expense.id);
        const existingLink = cloudSplitLinks[linkKey];
        setEditingExpense(expense);
        setExpenseTitle(expense.title);
        setExpenseAmount(expense.amount.toString());
        setExpenseCategory(expense.category);
        setExpenseCategoryIcon(expense.categoryIcon || null);
        setExpenseCategoryColor(expense.categoryColor || null);
        setExpenseNote(expense.note || '');
        setSelectedExpensePayerUid(expense.paidBy);
        setSelectedSplitMembers(expense.splits.map(s => s.uid));
        setExpenseReceiptImage(expense.receiptImage || null);
        setCloudExpDeductAccount(Boolean(existingLink));
        setCloudExpDeductMode(existingLink?.mode || 'FULL_AMOUNT');
        setCloudExpPersonalAccId(existingLink?.accountId ?? personalAccounts[0]?.id ?? null);
        setCloudExpPersonalCatId(existingLink?.categoryId ?? null);
        refreshPersonalFinanceData().then(({ spendable, links }) => {
            if (!isMounted.current) return;
            const latestLink = links[linkKey];
            if (latestLink) {
                setCloudExpDeductAccount(true);
                setCloudExpDeductMode(latestLink.mode || 'FULL_AMOUNT');
                setCloudExpPersonalAccId(
                    spendable.some(a => a.id === latestLink.accountId)
                        ? latestLink.accountId
                        : (spendable[0]?.id || null)
                );
                setCloudExpPersonalCatId(latestLink.categoryId ?? null);
            } else {
                setCloudExpPersonalAccId(prev => (prev && spendable.some(a => a.id === prev) ? prev : (spendable[0]?.id || null)));
            }
        }).catch(() => {});
        setShowExpenseDetailModal(false);
        setShowAddExpense(true);
    };

    // ─── Admin Member & Permissions Handlers ─────────────────────
    const handlePromoteAdmin = async (member: GroupMember) => {
        if (!selectedGroup) return;
        setIsUpdatingMemberAction(true);
        try {
            await setMemberAdminRole(
                selectedGroup.id,
                member.uid,
                'admin',
                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
            );
            toast(`${member.displayName} is now an Admin! 👑`);
            setShowMemberActionModal(false);
            setSelectedMemberForAction(null);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to promote member.');
        } finally {
            if (isMounted.current) setIsUpdatingMemberAction(false);
        }
    };

    const handleDemoteAdmin = async (member: GroupMember) => {
        if (!selectedGroup) return;
        setIsUpdatingMemberAction(true);
        try {
            await setMemberAdminRole(
                selectedGroup.id,
                member.uid,
                'member',
                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
            );
            toast(`${member.displayName} is now a regular Member.`);
            setShowMemberActionModal(false);
            setSelectedMemberForAction(null);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to demote admin.');
        } finally {
            if (isMounted.current) setIsUpdatingMemberAction(false);
        }
    };

    const handleKickMember = (member: GroupMember) => {
        if (!selectedGroup) return;
        Alert.alert(
            'Kick Member',
            `Are you sure you want to remove "${member.displayName}" from this group?\n\nThey will be removed from the member list, but past expenses will remain intact for balance tracking. They can rejoin with the invite code.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Kick Member',
                    style: 'destructive',
                    onPress: async () => {
                        setIsUpdatingMemberAction(true);
                        try {
                            await kickGroupMember(
                                selectedGroup.id,
                                member.uid,
                                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
                            );
                            toast(`${member.displayName} was removed from the group.`);
                            setShowMemberActionModal(false);
                            setSelectedMemberForAction(null);
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Failed to kick member.');
                        } finally {
                            if (isMounted.current) setIsUpdatingMemberAction(false);
                        }
                    },
                },
            ]
        );
    };

    const handleBanMember = async () => {
        if (!selectedGroup || !selectedMemberForAction) return;
        setIsUpdatingMemberAction(true);
        try {
            await banGroupMember(
                selectedGroup.id,
                selectedMemberForAction.uid,
                banReasonInput.trim() || undefined,
                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
            );
            toast(`${selectedMemberForAction.displayName} was banned from the group.`);
            setShowBanModal(false);
            setBanReasonInput('');
            setShowMemberActionModal(false);
            setSelectedMemberForAction(null);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to ban member.');
        } finally {
            if (isMounted.current) setIsUpdatingMemberAction(false);
        }
    };

    const handleUnbanMember = async (banned: BannedMember) => {
        if (!selectedGroup) return;
        Alert.alert(
            'Unban Member',
            `Unban "${banned.displayName}"? They will be allowed to rejoin the group using the invite code.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Unban',
                    onPress: async () => {
                        try {
                            await unbanGroupMember(
                                selectedGroup.id,
                                banned.uid,
                                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
                            );
                            toast(`${banned.displayName} was unbanned.`);
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Failed to unban member.');
                        }
                    },
                },
            ]
        );
    };

    const handleToggleSetting = async (key: keyof GroupSettings, newValue: boolean) => {
        if (!selectedGroup || isTogglingSetting) return;
        setIsTogglingSetting(true);
        try {
            await updateGroupSettings(
                selectedGroup.id,
                { [key]: newValue },
                user ? { uid: user.uid, displayName: user.displayName, email: user.email } : undefined
            );
            // Optimistically update selectedGroup settings in state
            setSelectedGroup(prev => prev ? {
                ...prev,
                settings: {
                    ...(prev.settings || {}),
                    [key]: newValue,
                },
            } : null);
            toast('Permission updated');
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to update setting.');
        } finally {
            if (isMounted.current) setIsTogglingSetting(false);
        }
    };

    const openExpenseDetail = useCallback((expense: GroupExpense) => {
        setSelectedExpenseForDetail(expense);
        setShowExpenseDetailModal(true);
    }, []);

    const toggleSplitMember = (uid: string) => {
        setSelectedSplitMembers(prev =>
            prev.includes(uid) ? prev.filter(id => id !== uid) : [...prev, uid]
        );
    };

    const formatCurrency = (amount: number) => formatAmount(Math.abs(amount));
    const formatDate = useCallback((timestamp: number) => {
        const d = new Date(timestamp);
        const dd = String(d.getDate()).padStart(2, '0');
        return `${dd} ${MONTH_NAMES[d.getMonth()]}`;
    }, []);

    const expDetail = selectedExpenseForDetail;
    const expDetailCatMeta = useMemo(() => expDetail ? getCategoryMeta(expDetail.category, expDetail.categoryIcon, expDetail.categoryColor) : null, [expDetail]);
    const isMyExpDetail = expDetail ? expDetail.paidBy === currentUserId : false;
    const mySplitDetail = useMemo(() => expDetail ? expDetail.splits.find(s => s.uid === currentUserId) : null, [expDetail, currentUserId]);

    // ─── Reusable Profile & Settings Modal ───────────────────────
    const renderProfileModal = () => (
        <Modal visible={showProfileUpiModal} animationType="fade" transparent onRequestClose={() => setShowProfileUpiModal(false)}>
            <KeyboardModalContainer
                active={showProfileUpiModal}
                style={styles.centerModalAvoidContainer}
            >
                <Pressable style={styles.modalBackdrop} onPress={() => setShowProfileUpiModal(false)} />
                <View style={[styles.centerJoinCard, { maxHeight: '90%' }]}>
                    <ScrollView
                        showsVerticalScrollIndicator={false}
                        bounces={false}
                        keyboardShouldPersistTaps="handled"
                    >
                        {/* Header: User Info & Close */}
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                                {user?.photoURL ? (
                                    <Image source={{ uri: user.photoURL }} style={{ width: 44, height: 44, borderRadius: 22 }} />
                                ) : (
                                    <View style={[styles.userHeaderAvatarFallback, { backgroundColor: isDark ? '#6366f1' : colors.primary, width: 44, height: 44, borderRadius: 22 }]}>
                                        <Text style={[styles.userHeaderAvatarInitial, { fontSize: 18 }]}>
                                            {(user?.displayName || user?.email || 'U')[0].toUpperCase()}
                                        </Text>
                                    </View>
                                )}
                                <View style={{ flex: 1 }}>
                                    <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text }} numberOfLines={1}>
                                        {user?.displayName || 'Group Profile'}
                                    </Text>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                                        {user?.googleName ? (
                                            <>
                                                <MaterialCommunityIcons name="google" size={11} color="#4285F4" />
                                                <Text style={{ fontSize: 11, color: colors.textSecondary }} numberOfLines={1}>
                                                    Google: {user.googleName}
                                                </Text>
                                            </>
                                        ) : (
                                            <Text style={{ fontSize: 11, color: colors.textSecondary }}>{user?.email || 'Offline Profile'}</Text>
                                        )}
                                    </View>
                                </View>
                            </View>
                            <TouchableOpacity onPress={() => setShowProfileUpiModal(false)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                                <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        {/* SECTION 1: GROUP DISPLAY NAME */}
                        <View style={{ marginBottom: 16 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                                <Text style={styles.inputLabel}>GROUP DISPLAY NAME</Text>
                                {tempCustomName && user?.googleName && tempCustomName !== user.googleName ? (
                                    <TouchableOpacity
                                        onPress={() => {
                                            setProfileInputKey(k => k + 1);
                                            setTempCustomName('');
                                        }}
                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                    >
                                        <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? '#818cf8' : colors.primary }}>
                                            Reset to Google Name
                                        </Text>
                                    </TouchableOpacity>
                                ) : null}
                            </View>
                            <Text style={{ fontSize: 11, color: colors.textSecondary, marginBottom: 8, lineHeight: 16 }}>
                                By default, your Google name ({user?.googleName || user?.displayName || 'Google Account'}) is used everywhere. Set a custom name below to use a different name in groups.
                            </Text>
                            <TextInput
                                key={`custom-name-${profileInputKey}`}
                                style={[styles.textInput, { fontSize: 15, fontWeight: '700' }]}
                                placeholder={user?.googleName ? `Default: ${user.googleName}` : 'Enter your name'}
                                placeholderTextColor={colors.textMuted}
                                defaultValue={tempCustomName}
                                onChangeText={setTempCustomName}
                                autoCapitalize="words"
                                autoCorrect={false}
                                spellCheck={false}
                            />
                        </View>

                        {/* SECTION 2: MY UPI ID */}
                        <View style={{ marginBottom: 16 }}>
                            <Text style={styles.inputLabel}>MY UPI ID (FOR SETTLEMENTS & QR)</Text>
                            <Text style={{ fontSize: 11, color: colors.textSecondary, marginBottom: 8, lineHeight: 16 }}>
                                When other group members owe you money, CleverSplit generates your personal UPI QR code and payment link so they can pay you instantly.
                            </Text>
                            <TextInput
                                key={`my-upi-${profileInputKey}`}
                                style={[styles.textInput, { fontSize: 15, fontWeight: '700' }]}
                                placeholder="e.g. name@okhdfcbank or 9876543210@paytm"
                                placeholderTextColor={colors.textMuted}
                                defaultValue={tempMyUpiId}
                                onChangeText={setTempMyUpiId}
                                autoCapitalize="none"
                                autoCorrect={false}
                                spellCheck={false}
                            />
                        </View>

                        {/* Action Buttons */}
                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                            <Button
                                mode="outlined"
                                style={{ flex: 1, borderRadius: 12, borderColor: colors.border }}
                                textColor={colors.textSecondary}
                                onPress={() => setShowProfileUpiModal(false)}
                                disabled={isSavingProfile}
                            >
                                Cancel
                            </Button>
                            <Button
                                mode="contained"
                                buttonColor={isDark ? '#6366f1' : colors.primary}
                                textColor="#ffffff"
                                style={{ flex: 2, borderRadius: 12 }}
                                loading={isSavingProfile}
                                disabled={isSavingProfile}
                                onPress={handleSaveProfile}
                            >
                                Save Profile
                            </Button>
                        </View>
                    </ScrollView>
                </View>
            </KeyboardModalContainer>
        </Modal>
    );

    // ─── Top Mode Switcher Component ─────────────────────────────
    const renderModeSwitcher = () => (
        <View style={styles.topModeBar}>
            {/* Online (Firebase Cloud Sync) - Left side */}
            <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => setSplitMode('CLOUD')}
                style={[styles.topModePill, splitMode === 'CLOUD' && styles.topModePillActive]}
            >
                <MaterialCommunityIcons
                    name="cloud-sync-outline"
                    size={16}
                    color={splitMode === 'CLOUD' ? colors.primary : colors.textSecondary}
                />
                <Text style={[styles.topModePillText, splitMode === 'CLOUD' && styles.topModePillTextActive]}>
                    Online
                </Text>
            </TouchableOpacity>

            {/* Offline (Local on Device) - Right side */}
            <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => setSplitMode('LOCAL')}
                style={[styles.topModePill, splitMode === 'LOCAL' && styles.topModePillActive]}
            >
                <MaterialCommunityIcons
                    name="cloud-off-outline"
                    size={16}
                    color={splitMode === 'LOCAL' ? colors.primary : colors.textSecondary}
                />
                <Text style={[styles.topModePillText, splitMode === 'LOCAL' && styles.topModePillTextActive]}>
                    Offline
                </Text>
            </TouchableOpacity>
        </View>
    );

    // ─── LOCAL MODE: MANAGE FOR ALL (100% OFFLINE) ───────────────
    if (splitMode === 'LOCAL') {
        return (
            <View style={styles.container}>
                {renderModeSwitcher()}
                <LocalSplitGroupsList userUpiId={myUpiId} onOpenProfile={openProfileModal} />
                {renderProfileModal()}
            </View>
        );
    }

    // ─── Loading (Cloud Mode) ────────────────────────────────────
    if (isLoading) {
        return (
            <View style={styles.container}>
                {renderModeSwitcher()}
                <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                    <ActivityIndicator size="large" color={colors.primary} />
                </View>
            </View>
        );
    }

    // ─── Unauthenticated / Google Login Screen (Cloud Mode) ──────
    if (!user) {
        return (
            <View style={styles.container}>
                {renderModeSwitcher()}
                <ScrollView contentContainerStyle={styles.authScrollContent} showsVerticalScrollIndicator={false}>
                    {/* Header */}
                    <View style={styles.headerSection}>
                        <Text style={styles.screenSubtitle}>SHARED EXPENSES & SETTLEMENTS</Text>
                    </View>

                    {/* Hero Card */}
                    <View style={styles.authHeroCard}>
                        <GlassSheenOverlay borderRadius={24} />
                        <View style={styles.authIconCircle}>
                            <MaterialCommunityIcons name="account-group" size={42} color={colors.primary} />
                        </View>
                        <Text style={styles.authHeroTitle}>CleverSplit — Shared Expenses</Text>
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

                    {/* Google Account Security Requirement Notice */}
                    <View style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                        backgroundColor: isDark ? colors.surfaceVariant : '#eff6ff',
                        padding: 14,
                        borderRadius: 14,
                        borderWidth: 1,
                        borderColor: isDark ? colors.border : '#bfdbfe',
                        marginHorizontal: 16,
                        marginTop: 12,
                    }}>
                        <MaterialCommunityIcons name="shield-check" size={22} color={colors.primary} />
                        <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 12, fontWeight: '800', color: colors.text, marginBottom: 2 }}>
                                Verified Google Account Strictly Required
                            </Text>
                            <Text style={{ fontSize: 11, color: colors.textSecondary, lineHeight: 16 }}>
                                For peer safety, fraud prevention, and audit accountability across multi-member groups, anonymous or guest usage is strictly disabled in CleverSplit.
                            </Text>
                        </View>
                    </View>
                </ScrollView>
            </View>
        );
    }

    // ─── RENDER (Authenticated Cloud Mode) ──────────────────────
    return (
        <View style={styles.container}>
            {renderModeSwitcher()}
            <ScrollView
                showsVerticalScrollIndicator={false}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} />}
            >
                {/* ── Header Section ── */}
                <View style={styles.headerSection}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <View>
                            <Text style={styles.screenSubtitle}>SHARED EXPENSES & SETTLEMENTS</Text>
                            <Text style={styles.screenTitle}>Active Groups</Text>
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <TouchableOpacity
                                onPress={openRecycleBin}
                                style={styles.recycleBinHeaderBtn}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                                <MaterialCommunityIcons name="delete-restore" size={20} color={colors.textSecondary} />
                            </TouchableOpacity>

                            <TouchableOpacity
                                activeOpacity={0.8}
                                onPress={openProfileModal}
                                style={styles.userProfilePill}
                            >
                                {user.photoURL ? (
                                    <Image source={{ uri: user.photoURL }} style={styles.userHeaderAvatar} resizeMode="cover" />
                                ) : (
                                    <View style={[styles.userHeaderAvatarFallback, { backgroundColor: isDark ? '#6366f1' : colors.primary }]}>
                                        <Text style={styles.userHeaderAvatarInitial}>
                                            {(user.displayName || user.email || 'U')[0].toUpperCase()}
                                        </Text>
                                    </View>
                                )}
                                <Text style={styles.userHeaderName} numberOfLines={1}>
                                    {user.displayName?.split(' ')[0] || 'User'}
                                </Text>
                                <MaterialCommunityIcons name="chevron-down" size={14} color={colors.textSecondary} style={{ marginLeft: 2 }} />
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>

                {/* ── Quick Summary Cards (Clickable for Breakdown & UPI) ── */}
                {groups.length > 0 && (
                    <View style={styles.summaryRow}>
                        <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={() => {
                                setDebtBreakdownType('owe');
                                setShowDebtBreakdownModal(true);
                            }}
                            style={styles.summaryCard}
                        >
                            <GlassSheenOverlay borderRadius={16} variant="subtle" />
                            <View style={styles.summaryHeader}>
                                <MaterialCommunityIcons name="arrow-top-right" size={14} color={colors.error} />
                                <Text style={styles.summaryLabelDark}>{t('groups.youOwe').toUpperCase()}</Text>
                            </View>
                            <Text style={[styles.summaryAmountDark, { color: totalAggregatedOwe > 0 ? colors.error : colors.text }]}>
                                {formatAmount(totalAggregatedOwe)}
                            </Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2, gap: 2 }}>
                                <Text style={{ fontSize: 10, color: colors.textSecondary, fontWeight: '700' }}>Tap for breakdown →</Text>
                            </View>
                        </TouchableOpacity>

                        <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={() => {
                                setDebtBreakdownType('owed');
                                setShowDebtBreakdownModal(true);
                            }}
                            style={styles.summaryCard}
                        >
                            <GlassSheenOverlay borderRadius={16} variant="subtle" />
                            <View style={styles.summaryHeader}>
                                <MaterialCommunityIcons name="arrow-bottom-left" size={14} color={colors.success} />
                                <Text style={styles.summaryLabelDark}>{t('groups.owesYou').toUpperCase()}</Text>
                            </View>
                            <Text style={[styles.summaryAmountDark, { color: totalAggregatedOwed > 0 ? colors.success : colors.text }]}>
                                {formatAmount(totalAggregatedOwed)}
                            </Text>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2, gap: 2 }}>
                                <Text style={{ fontSize: 10, color: colors.textSecondary, fontWeight: '700' }}>Tap for breakdown →</Text>
                            </View>
                        </TouchableOpacity>
                    </View>
                )}

                {/* ── Action Buttons ── */}
                <View style={styles.actionRow}>
                    <Button
                        mode="contained"
                        compact
                        icon="plus"
                        buttonColor={isDark ? '#6366f1' : colors.primary}
                        style={styles.actionBtnPrimary}
                        textColor="#ffffff"
                        contentStyle={styles.actionBtnContent}
                        onPress={() => setShowCreateModal(true)}
                    >
                        New Group
                    </Button>
                    <Button
                        mode="outlined"
                        compact
                        icon="account-plus"
                        buttonColor={isDark ? colors.surfaceElevated : colors.surface}
                        style={styles.actionBtnSecondary}
                        textColor={colors.text}
                        contentStyle={styles.actionBtnContent}
                        onPress={() => setShowJoinModal(true)}
                    >
                        Join Group
                    </Button>
                </View>

                {/* ── Firestore Security Rules Notice Banner ── */}
                {firestorePermDenied && (
                    <Card style={[styles.adminDangerBanner, { backgroundColor: isDark ? '#451a03' : '#fff7ed', borderColor: '#d97706', marginHorizontal: 12, marginBottom: 16 }]}>
                        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                            <MaterialCommunityIcons name="cloud-alert" size={22} color="#d97706" style={{ marginTop: 2 }} />
                            <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 13, fontWeight: '800', color: '#d97706', marginBottom: 2 }}>
                                    Cloud Sync Permission Notice
                                </Text>
                                <Text style={{ fontSize: 11, color: colors.textSecondary, lineHeight: 16 }}>
                                    Firebase Firestore rules in project clevercash-2bd22 need to be deployed. A ready-to-use &quot;firestore.rules&quot; file has been prepared in the CleverCash project. Deploy it in Firebase Console to enable online syncing.
                                </Text>
                            </View>
                            <TouchableOpacity onPress={() => setFirestorePermDenied(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                                <MaterialCommunityIcons name="close" size={18} color={colors.textSecondary} />
                            </TouchableOpacity>
                        </View>
                    </Card>
                )}

                {/* ── Groups List ── */}
                {groups.length === 0 ? (
                    <View style={styles.emptyCard}>
                        <GlassSheenOverlay borderRadius={16} variant="subtle" />
                        <View style={{ padding: 24, alignItems: 'center' }}>
                            <AppIcon3D name="groups" size="large" />
                            <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text, marginTop: 12, marginBottom: 6 }}>
                                No Groups Yet
                            </Text>
                            <Text variant="bodySmall" style={{ textAlign: 'center', color: colors.textSecondary, marginBottom: 16, lineHeight: 18 }}>
                                {t('groups.createFirst')}
                            </Text>
                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                <Button 
                                    mode="contained" 
                                    buttonColor={isDark ? '#6366f1' : colors.primary} 
                                    textColor="#ffffff"
                                    compact 
                                    icon="plus"
                                    onPress={() => setShowCreateModal(true)}
                                >
                                    Create Group
                                </Button>
                                <Button 
                                    mode="outlined" 
                                    compact 
                                    buttonColor={isDark ? colors.surfaceElevated : colors.surface}
                                    style={{ borderColor: colors.border }} 
                                    icon="account-plus" 
                                    textColor={colors.text} 
                                    onPress={() => setShowJoinModal(true)}
                                >
                                    Join Group
                                </Button>
                            </View>
                        </View>
                    </View>
                ) : (
                    <View style={{ marginHorizontal: 12 }}>
                        <Text style={styles.sectionLabel}>YOUR GROUPS</Text>
                        {groups.map(group => (
                            <GroupCardItem
                                key={group.id}
                                group={group}
                                onPress={openGroupDetail}
                                styles={styles}
                            />
                        ))}
                    </View>
                )}

                <View style={{ height: Math.max(insets.bottom, 16) + 100 }} />
            </ScrollView>

            {/* ─── FAB ─── */}
            {groups.length > 0 && (
                <FAB 
                    icon="plus" 
                    color={colors.fabIcon} 
                    style={[styles.fab, { bottom: Math.max(insets.bottom, 16) }]} 
                    onPress={() => setShowCreateModal(true)}
                />
            )}

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── CREATE GROUP MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showCreateModal} animationType="slide" transparent onRequestClose={() => setShowCreateModal(false)}>
                <KeyboardModalContainer
                    active={showCreateModal}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => setShowCreateModal(false)} />
                    <View style={[styles.bottomSheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                        >
                            <View style={styles.handleBar} />
                            <Text variant="titleMedium" style={styles.modalTitle}>Create Group</Text>

                            <Text style={styles.inputLabel}>YOUR NAME (IN THIS GROUP)</Text>
                            <TextInput
                                key={showCreateModal ? 'creator-name-open' : 'creator-name-closed'}
                                style={styles.textInput}
                                placeholder="e.g. Rahul, Priya"
                                placeholderTextColor={colors.textMuted}
                                defaultValue={creatorName}
                                onChangeText={setCreatorName}
                                autoCorrect={false}
                                spellCheck={false}
                                maxLength={30}
                            />

                            <Text style={[styles.inputLabel, { marginTop: 12 }]}>GROUP NAME</Text>
                            <TextInput
                                key={showCreateModal ? 'group-name-open' : 'group-name-closed'}
                                style={styles.textInput}
                                placeholder="e.g. Goa Trip, Flatmates..."
                                placeholderTextColor={colors.textMuted}
                                defaultValue={newGroupName}
                                onChangeText={setNewGroupName}
                                autoCorrect={false}
                                spellCheck={false}
                                maxLength={40}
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
                                buttonColor={isDark ? '#6366f1' : colors.primary}
                                textColor="#ffffff"
                                loading={isSubmitting}
                                disabled={isSubmitting || !newGroupName.trim()}
                                onPress={handleCreateGroup}
                                style={styles.primaryBtn}
                            >
                                Create Group
                            </Button>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── JOIN GROUP MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showJoinModal} animationType="fade" transparent onRequestClose={() => setShowJoinModal(false)}>
                <KeyboardModalContainer
                    active={showJoinModal}
                    style={styles.centerModalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => setShowJoinModal(false)} />
                    <View style={styles.centerJoinCard}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff', alignItems: 'center', justifyContent: 'center' }}>
                                    <MaterialCommunityIcons name="account-plus" size={22} color={colors.primary} />
                                </View>
                                <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text }}>Join a Group</Text>
                            </View>
                            <TouchableOpacity onPress={() => setShowJoinModal(false)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                                <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
                            </TouchableOpacity>
                        </View>
                        <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: 18, lineHeight: 18 }}>
                            Enter the 6-character invite code shared by the group creator.
                        </Text>

                        <TextInput
                            key={showJoinModal ? 'join-code-open' : 'join-code-closed'}
                            style={[
                                styles.textInput,
                                {
                                    textAlign: 'center',
                                    fontSize: 24,
                                    letterSpacing: 8,
                                    fontWeight: '900',
                                    height: 56,
                                    borderWidth: 1.5,
                                    borderColor: joinCode.length === 6 ? colors.primary : colors.border,
                                }
                            ]}
                            placeholder="ABCD12"
                            placeholderTextColor={colors.textMuted}
                            defaultValue={joinCode}
                            onChangeText={(t) => setJoinCode(t.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                            maxLength={6}
                            autoCapitalize="characters"
                            autoCorrect={false}
                            spellCheck={false}
                            autoFocus
                        />

                        <Button
                            mode="contained"
                            buttonColor={isDark ? '#6366f1' : colors.primary}
                            textColor="#ffffff"
                            loading={isSubmitting}
                            disabled={isSubmitting || joinCode.trim().length < 4}
                            onPress={handleJoinGroup}
                            style={[styles.primaryBtn, { marginTop: 20, height: 46, justifyContent: 'center' }]}
                            contentStyle={{ height: 46 }}
                        >
                            Join Group
                        </Button>
                    </View>
                </KeyboardModalContainer>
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
                                <Text
                                    style={[styles.tabBtnText, { flexShrink: 1 }, detailTab === 'expenses' && styles.tabBtnTextActive]}
                                    numberOfLines={1}
                                    adjustsFontSizeToFit
                                    minimumFontScale={0.8}
                                >
                                    {t('groups.expenses')} ({pureExpenses.length})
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
                                <Text
                                    style={[styles.tabBtnText, { flexShrink: 1 }, detailTab === 'balances' && styles.tabBtnTextActive]}
                                    numberOfLines={1}
                                    adjustsFontSizeToFit
                                    minimumFontScale={0.8}
                                >
                                    {t('groups.balances')}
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
                                <Text
                                    style={[styles.tabBtnText, { flexShrink: 1 }, detailTab === 'spending' && styles.tabBtnTextActive]}
                                    numberOfLines={1}
                                    adjustsFontSizeToFit
                                    minimumFontScale={0.8}
                                >
                                    {t('analytics.spending')}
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
                                            {formatAmount(selectedGroup.totalExpenses || 0)} total
                                        </Text>
                                    </View>

                                    {isLoadingExpenses && pureExpenses.length === 0 ? (
                                        <View style={[styles.emptyExpenseCard, { padding: 36, alignItems: 'center' }]}>
                                            <GlassSheenOverlay borderRadius={16} variant="subtle" />
                                            <ActivityIndicator size="small" color={colors.primary} />
                                            <Text style={{ marginTop: 10, color: colors.textSecondary, fontSize: 12 }}>
                                                Loading group expenses...
                                            </Text>
                                        </View>
                                    ) : pureExpenses.length === 0 ? (
                                        <View style={styles.emptyExpenseCard}>
                                            <GlassSheenOverlay borderRadius={16} variant="subtle" />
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
                                                    buttonColor={isDark ? '#6366f1' : colors.primary}
                                                    textColor="#ffffff"
                                                    icon="plus"
                                                    onPress={openAddExpense}
                                                    style={{ borderRadius: 12 }}
                                                    contentStyle={{ paddingHorizontal: 8, height: 44 }}
                                                >
                                                    Add First Expense
                                                </Button>
                                            </View>
                                        </View>
                                    ) : (
                                        <View style={styles.expenseListCard}>
                                            <GlassSheenOverlay borderRadius={16} variant="subtle" />
                                            {pureExpenses.map((expense, idx) => (
                                                <GroupExpenseItem
                                                    key={expense.id}
                                                    expense={expense}
                                                    currentUserId={currentUserId}
                                                    isLast={idx === pureExpenses.length - 1}
                                                    isLinkedPersonal={Boolean(cloudSplitLinks[buildCloudExpenseLinkKey(expense.groupId, expense.id)])}
                                                    onPress={openExpenseDetail}
                                                    onLongPress={handleDeleteExpense}
                                                    formatDate={formatDate}
                                                    styles={styles}
                                                />
                                            ))}
                                        </View>
                                    )}

                                    {pureExpenses.length > 0 && (
                                        <Text style={{ textAlign: 'center', color: colors.textMuted, fontSize: 11, marginTop: 12 }}>
                                            Tap any expense to view full breakdown, settled status & notes
                                        </Text>
                                    )}
                                </View>
                            )}

                            {/* ─── TAB 2: WHO OWES WHOM ─── */}
                            {detailTab === 'balances' && (
                                <View style={{ marginHorizontal: 12, marginBottom: 24 }}>
                                    {/* ─── PENDING CASH SETTLEMENT APPROVALS (TWO-PARTY HANDSHAKE) ─── */}
                                    {pendingIncomingSettlements.length > 0 && (
                                        <View style={{ marginBottom: 12 }}>
                                            <Text style={[styles.sectionLabel, { marginLeft: 0, color: '#d97706', marginBottom: 6 }]}>
                                                ACTION REQUIRED • CONFIRM CASH RECEIPTS ({pendingIncomingSettlements.length})
                                            </Text>
                                            {pendingIncomingSettlements.map((exp) => (
                                                <Card key={exp.id} style={styles.pendingSettlementCard}>
                                                    <View style={styles.pendingSettlementHeader}>
                                                        <MaterialCommunityIcons name="hand-coin-outline" size={20} color="#d97706" />
                                                        <Text style={styles.pendingSettlementTitle}>
                                                            {exp.paidByName} claims they paid you {formatAmount(exp.amount, { forcedDecimals: 2 })}
                                                        </Text>
                                                    </View>
                                                    <Text style={styles.pendingSettlementDesc}>
                                                        {exp.note ? `Note: "${exp.note}"\n` : ''}Did you receive this cash in person? Debt will only be cleared after your confirmation.
                                                    </Text>
                                                    {exp.receiptImage && (
                                                        <TouchableOpacity
                                                            activeOpacity={0.85}
                                                            onPress={() => {
                                                                setFullScreenImageUri(exp.receiptImage || null);
                                                                setShowFullScreenImage(true);
                                                            }}
                                                            style={{
                                                                flexDirection: 'row',
                                                                alignItems: 'center',
                                                                gap: 10,
                                                                backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#ffffff',
                                                                padding: 8,
                                                                borderRadius: 10,
                                                                marginBottom: 10,
                                                                borderWidth: 1,
                                                                borderColor: colors.border,
                                                            }}
                                                        >
                                                            <Image
                                                                source={{ uri: exp.receiptImage }}
                                                                style={{ width: 44, height: 44, borderRadius: 8, backgroundColor: colors.surfaceVariant }}
                                                                resizeMode="cover"
                                                            />
                                                            <View style={{ flex: 1 }}>
                                                                <Text style={{ fontSize: 12, fontWeight: '800', color: colors.text }}>
                                                                    Payment Screenshot Attached
                                                                </Text>
                                                                <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '700' }}>
                                                                    Tap to inspect full proof &rarr;
                                                                </Text>
                                                            </View>
                                                            <MaterialCommunityIcons name="magnify-plus-outline" size={20} color={colors.primary} />
                                                        </TouchableOpacity>
                                                    )}
                                                    <View style={styles.pendingSettlementActions}>
                                                        <TouchableOpacity
                                                            style={styles.pendingConfirmBtn}
                                                            onPress={() => handleConfirmSettlement(exp)}
                                                            activeOpacity={0.8}
                                                        >
                                                            <MaterialCommunityIcons name="check-circle-outline" size={16} color="#ffffff" />
                                                            <Text style={styles.pendingConfirmBtnText}>Confirm Received ✅</Text>
                                                        </TouchableOpacity>
                                                        <TouchableOpacity
                                                            style={styles.pendingDeclineBtn}
                                                            onPress={() => handleDeclineSettlement(exp)}
                                                            activeOpacity={0.8}
                                                        >
                                                            <MaterialCommunityIcons name="close-circle-outline" size={16} color={colors.error} />
                                                            <Text style={styles.pendingDeclineBtnText}>Decline ❌</Text>
                                                        </TouchableOpacity>
                                                    </View>
                                                </Card>
                                            ))}
                                        </View>
                                    )}

                                    {pendingOutgoingSettlements.length > 0 && (
                                        <View style={{ marginBottom: 12 }}>
                                            {pendingOutgoingSettlements.map((exp) => (
                                                <View key={exp.id} style={styles.outgoingPendingCard}>
                                                    <MaterialCommunityIcons name="clock-outline" size={18} color="#d97706" />
                                                    <View style={{ flex: 1 }}>
                                                        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                                                            Awaiting Confirmation: {formatAmount(exp.amount, { forcedDecimals: 2 })} to {exp.splits[0]?.displayName || 'Recipient'}
                                                        </Text>
                                                        <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                                            Waiting for recipient to confirm cash receipt • Debt remains active until verified
                                                        </Text>
                                                    </View>
                                                </View>
                                            ))}
                                        </View>
                                    )}

                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                        <Text style={styles.sectionLabel}>OUTSTANDING SETTLEMENTS</Text>
                                        <TouchableOpacity
                                            onPress={handleShareCloudSettlementWhatsApp}
                                            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#25D36622', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 }}
                                        >
                                            <MaterialCommunityIcons name="whatsapp" size={14} color="#25D366" />
                                            <Text style={{ fontSize: 12, fontWeight: '700', color: '#25D366' }}>Share</Text>
                                        </TouchableOpacity>
                                    </View>

                                    {isLoadingExpenses && groupExpenses.length === 0 ? (
                                        <Card style={styles.emptyExpenseCard}>
                                            <View style={{ padding: 32, alignItems: 'center' }}>
                                                <ActivityIndicator size="small" color={colors.primary} />
                                                <Text style={{ marginTop: 10, color: colors.textSecondary, fontSize: 12 }}>
                                                    Calculating balances...
                                                </Text>
                                            </View>
                                        </Card>
                                    ) : groupBalances.length === 0 ? (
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

                                                        {isYouPaying && (() => {
                                                            const toMember = selectedGroup.members.find(m => m.uid === bal.to);
                                                            if (toMember?.upiId) {
                                                                return (
                                                                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                                                                        <TouchableOpacity
                                                                            style={[styles.settleBalanceBtn, { flex: 1, backgroundColor: '#7c3aed', marginBottom: 0 }]}
                                                                            onPress={() => handlePayViaUpi(toMember.upiId, bal.toName, bal.amount)}
                                                                            activeOpacity={0.8}
                                                                        >
                                                                            <MaterialCommunityIcons name="lightning-bolt" size={16} color="#ffffff" />
                                                                            <Text style={styles.settleBalanceBtnText} numberOfLines={1}>
                                                                                Pay UPI
                                                                            </Text>
                                                                        </TouchableOpacity>
                                                                        <TouchableOpacity
                                                                            style={[styles.settleBalanceBtn, { flex: 1, backgroundColor: '#059669', marginBottom: 0 }]}
                                                                            onPress={() => handleOpenOnlineQrModal(toMember.upiId, bal.toName, bal.amount, selectedGroup?.name)}
                                                                            activeOpacity={0.8}
                                                                        >
                                                                            <MaterialCommunityIcons name="qrcode-scan" size={16} color="#ffffff" />
                                                                            <Text style={styles.settleBalanceBtnText} numberOfLines={1}>
                                                                                Show QR
                                                                            </Text>
                                                                        </TouchableOpacity>
                                                                    </View>
                                                                );
                                                            }
                                                            return null;
                                                        })()}

                                                        {isYouReceiving && (
                                                            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                                                                <TouchableOpacity
                                                                    style={[styles.settleBalanceBtn, { flex: 1, backgroundColor: '#059669', marginBottom: 0 }]}
                                                                    onPress={() => handleShowMyQrToFriends(bal.amount, `${selectedGroup?.name} Settlement from ${bal.fromName}`)}
                                                                    activeOpacity={0.8}
                                                                >
                                                                    <MaterialCommunityIcons name="qrcode-scan" size={16} color="#ffffff" />
                                                                    <Text style={styles.settleBalanceBtnText} numberOfLines={1}>
                                                                        Show My QR ({formatCurrency(bal.amount)})
                                                                    </Text>
                                                                </TouchableOpacity>
                                                            </View>
                                                        )}

                                                        <TouchableOpacity
                                                            style={styles.settleBalanceBtn}
                                                            onPress={() => openSettleModal(bal)}
                                                            activeOpacity={0.8}
                                                        >
                                                            <MaterialCommunityIcons name="handshake-outline" size={16} color="#ffffff" />
                                                            <Text style={styles.settleBalanceBtnText}>
                                                                {isYouPaying
                                                                    ? `Pay & Settle ${formatCurrency(bal.amount)} (Cash)`
                                                                    : isYouReceiving
                                                                    ? `Record Received ${formatCurrency(bal.amount)}`
                                                                    : `Settle Balance`}
                                                            </Text>
                                                        </TouchableOpacity>

                                                        {isYouReceiving && (
                                                            <View style={styles.debtActionRow}>
                                                                <TouchableOpacity
                                                                    style={[styles.debtSecondaryBtn, { flex: 1 }]}
                                                                    onPress={() => handleSendSettlementReminder(bal)}
                                                                    disabled={sendingReminderForUid === bal.from}
                                                                    activeOpacity={0.7}
                                                                >
                                                                    {sendingReminderForUid === bal.from ? (
                                                                        <ActivityIndicator size={12} color={colors.primary} />
                                                                    ) : (
                                                                        <MaterialCommunityIcons name="bell-ring-outline" size={14} color={colors.primary} />
                                                                    )}
                                                                    <Text style={[styles.debtSecondaryBtnText, { color: colors.primary }]}>
                                                                        Remind to Settle
                                                                    </Text>
                                                                </TouchableOpacity>
                                                            </View>
                                                        )}

                                                        {(isYouPaying || isYouReceiving) && (
                                                            <TouchableOpacity
                                                                style={[styles.debtSecondaryBtn, { marginTop: 6, borderColor: '#6366f1' }]}
                                                                onPress={async () => {
                                                                    const personName = isYouReceiving ? bal.fromName : bal.toName;
                                                                    const direction = isYouReceiving ? 'THEY_OWE_YOU' : 'YOU_OWE_THEM';
                                                                    const opened = await openCloudImportIouModal(
                                                                        [{ personName, amount: bal.amount, direction }],
                                                                        selectedGroup?.name || 'Cloud Group'
                                                                    );
                                                                    if (opened) return;
                                                                    Alert.alert(
                                                                        'Import to IOU Accounts',
                                                                        `Import "${isYouReceiving ? `${personName} owes you` : `You owe ${personName}`} ${formatCurrency(bal.amount)}" into CleverCash IOU Accounts?`,
                                                                        [
                                                                            { text: 'Cancel', style: 'cancel' },
                                                                            {
                                                                                text: 'Import to IOU',
                                                                                onPress: async () => {
                                                                                    try {
                                                                                        const res = await syncGroupBalanceToLocalIou(personName, bal.amount, direction, selectedGroup?.name || 'Cloud Group');
                                                                                        if (res.amountAdded === 0) {
                                                                                            toast(`${personName}'s IOU is already up to date! ✓`);
                                                                                        } else {
                                                                                            toast(`Imported to ${personName}'s IOU account! ✅`);
                                                                                        }
                                                                                    } catch (e: any) {
                                                                                        Alert.alert('Error', e.message || 'Failed to import to IOU.');
                                                                                    }
                                                                                },
                                                                            },
                                                                        ]
                                                                    );
                                                                }}
                                                                activeOpacity={0.8}
                                                            >
                                                                <MaterialCommunityIcons name="account-arrow-right-outline" size={15} color="#6366f1" />
                                                                <Text style={[styles.debtSecondaryBtnText, { color: '#6366f1', fontWeight: '800' }]}>
                                                                    Import to CleverCash IOU
                                                                </Text>
                                                            </TouchableOpacity>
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
                                                                {formatGroupMemberName(m.displayName, m.uid === currentUserId)}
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

                                    {/* ─── CONFIRMED SETTLEMENT HISTORY (TWO-PARTY HANDSHAKES) ─── */}
                                    {confirmedSettlements.length > 0 && (
                                        <View style={{ marginTop: 20 }}>
                                            <Text style={styles.sectionLabel}>SETTLEMENT HISTORY (CONFIRMED HANDSHAKES)</Text>
                                            <Card style={styles.balancesCard}>
                                                {confirmedSettlements.map((setExp, idx) => (
                                                    <View key={setExp.id}>
                                                        <TouchableOpacity
                                                            style={[styles.standingRow, { paddingVertical: 12 }]}
                                                            onPress={() => openExpenseDetail(setExp)}
                                                            activeOpacity={0.7}
                                                        >
                                                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                                                                <View style={[styles.memberAvatarSmall, { backgroundColor: isDark ? '#052e16' : '#ecfdf5' }]}>
                                                                    <MaterialCommunityIcons name="handshake" size={16} color={isDark ? '#34d399' : '#059669'} />
                                                                </View>
                                                                <View style={{ flex: 1 }}>
                                                                    <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                                                                        {setExp.paidByName} paid {setExp.splits?.[0]?.displayName || 'Member'}
                                                                    </Text>
                                                                    <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                                                        {formatDate(setExp.createdAt)} • Confirmed Receipt
                                                                    </Text>
                                                                </View>
                                                            </View>
                                                            <View style={{ alignItems: 'flex-end' }}>
                                                                <Text style={{ fontSize: 14, fontWeight: '900', color: colors.success }}>
                                                                    {formatCurrency(setExp.amount)}
                                                                </Text>
                                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                                                                    <MaterialCommunityIcons name="check-decagram" size={12} color={colors.success} />
                                                                    <Text style={{ fontSize: 10, fontWeight: '700', color: colors.success }}>Cleared</Text>
                                                                </View>
                                                            </View>
                                                        </TouchableOpacity>
                                                        {idx < confirmedSettlements.length - 1 && <Divider style={{ marginLeft: 44, backgroundColor: colors.divider }} />}
                                                    </View>
                                                ))}
                                            </Card>
                                        </View>
                                    )}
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
                                                <Text style={styles.spendingStatValue}>{formatAmount(selectedGroup.totalExpenses || 0)}</Text>
                                            </View>
                                            <View style={styles.spendingStatDivider} />
                                            <View style={styles.spendingStatBox}>
                                                <Text style={styles.spendingStatLabel}>PER PERSON AVG</Text>
                                                <Text style={styles.spendingStatValue}>
                                                    {formatAmount(selectedGroup.members.length > 0
                                                        ? ((selectedGroup.totalExpenses || 0) / selectedGroup.members.length)
                                                        : 0)}
                                                </Text>
                                            </View>
                                            <View style={styles.spendingStatDivider} />
                                            <View style={styles.spendingStatBox}>
                                                <Text style={styles.spendingStatLabel}>EXPENSES</Text>
                                                <Text style={styles.spendingStatValue}>{pureExpenses.length}</Text>
                                            </View>
                                        </View>
                                    </Card>

                                    {(() => {
                                        const mySpending = memberSpendingSummary.find(m => m.uid === currentUserId);
                                        if (!mySpending || mySpending.actualExpense <= 0) return null;
                                        return (
                                            <Card style={styles.personalBannerCard}>
                                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                                                    <View style={{ flex: 1, paddingRight: 8 }}>
                                                        <Text style={styles.personalBannerTitle}>YOUR PERSONAL GROUP SHARE</Text>
                                                        <Text style={styles.personalBannerAmount}>{formatAmount(mySpending.actualExpense, { forcedDecimals: 2 })}</Text>
                                                        <Text style={styles.personalBannerSub}>
                                                            Your pure bill spending share across this group (excluding debt transfers)
                                                        </Text>
                                                    </View>
                                                    <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary + (isDark ? '35' : '18'), alignItems: 'center', justifyContent: 'center' }}>
                                                        <MaterialCommunityIcons name="wallet-outline" size={24} color={colors.primary} />
                                                    </View>
                                                </View>
                                                <Button
                                                    mode="contained"
                                                    icon="wallet-plus"
                                                    buttonColor={isDark ? '#6366f1' : colors.primary}
                                                    textColor="#ffffff"
                                                    style={styles.personalBannerBtn}
                                                    onPress={() => {
                                                        openAddToPersonalModal({
                                                            title: `${selectedGroup.name} • Group Share`,
                                                            amount: mySpending.actualExpense,
                                                            categoryName: 'Miscellaneous',
                                                            note: `Calculated total personal share from "${selectedGroup.name}".`,
                                                        });
                                                    }}
                                                >
                                                    Add to Personal Expenses
                                                </Button>
                                            </Card>
                                        );
                                    })()}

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
                                                                    {formatGroupMemberName(member.displayName, isUser)}
                                                                </Text>
                                                                {isUser && (
                                                                    <View style={styles.youBadge}>
                                                                        <Text style={styles.youBadgeText}>YOU</Text>
                                                                    </View>
                                                                )}
                                                            </View>
                                                            <Text style={styles.memberSpendingSub}>
                                                                Pure share: {formatAmount(member.actualExpense)} • Total split: {formatAmount(member.totalShare)}
                                                            </Text>
                                                            {isUser && member.actualExpense > 0 && (
                                                                <TouchableOpacity
                                                                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 }}
                                                                    onPress={() => {
                                                                        openAddToPersonalModal({
                                                                            title: `${selectedGroup.name} • My Share`,
                                                                            amount: member.actualExpense,
                                                                            categoryName: 'Miscellaneous',
                                                                            note: `Personal share from "${selectedGroup.name}".`,
                                                                        });
                                                                    }}
                                                                >
                                                                    <MaterialCommunityIcons name="wallet-plus-outline" size={14} color={colors.primary} />
                                                                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>
                                                                        Add to Personal Expenses
                                                                    </Text>
                                                                </TouchableOpacity>
                                                            )}
                                                        </View>
                                                    </View>

                                                    <View style={{ alignItems: 'flex-end' }}>
                                                        <Text style={styles.memberSpendingPaidAmount}>
                                                            {formatAmount(member.totalPaid)}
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
                                                                ? `+${formatAmount(member.netBalance)} (Gets back)`
                                                                : member.netBalance < 0
                                                                ? `-${formatAmount(Math.abs(member.netBalance))} (Owes)`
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
                                                                        <CategoryIcon icon={catMeta.icon} size={15} color={catMeta.color} />
                                                                    </View>
                                                                    <Text style={styles.catNameText} numberOfLines={1}>
                                                                        {catMeta.name}
                                                                    </Text>
                                                                    <Text style={styles.catCountText}>
                                                                        {catItem.count} {catItem.count === 1 ? 'bill' : 'bills'}
                                                                    </Text>
                                                                    <Text style={styles.catAmountText}>
                                                                        {formatAmount(catItem.amount)}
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

                            <View style={{ height: Math.max(insets.bottom, 16) + 100 }} />
                        </ScrollView>

                        {/* Add Expense FAB */}
                        <FAB 
                            icon="plus" 
                            color={colors.fabIcon} 
                            style={[styles.fab, { bottom: Math.max(insets.bottom, 16) }]} 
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
                <View style={styles.modalAvoidContainer}>
                    <Pressable
                        style={styles.modalBackdrop}
                        onPress={() => {
                            setShowExpenseDetailModal(false);
                            setSelectedExpenseForDetail(null);
                        }}
                    />
                    <View style={[styles.bottomSheetTall, { paddingBottom: Math.max(insets.bottom, 20) }]}>
                        <View style={styles.handleBar} />

                        {expDetail && expDetailCatMeta && (
                            <ScrollView showsVerticalScrollIndicator={false}>
                                {/* Top Hero: Icon, Category Pill, Title, Amount */}
                                <View style={{ alignItems: 'center', marginBottom: 16 }}>
                                    <View style={[styles.detailHeroIconCircle, { backgroundColor: expDetailCatMeta.color + (isDark ? '30' : '18') }]}>
                                        {expDetail.isSettlement ? (
                                            <MaterialCommunityIcons name="handshake-outline" size={30} color="#10b981" />
                                        ) : (
                                            <CategoryIcon icon={expDetailCatMeta.icon} size={30} color={expDetailCatMeta.color} />
                                        )}
                                    </View>
                                    <View style={[styles.categoryBadgePill, { backgroundColor: (expDetail.isSettlement ? '#10b981' : expDetailCatMeta.color) + (isDark ? '25' : '15') }]}>
                                        {expDetail.isSettlement ? (
                                            <MaterialCommunityIcons name="handshake-outline" size={12} color="#10b981" style={{ marginRight: 4 }} />
                                        ) : (
                                            <View style={{ marginRight: 4 }}>
                                                <CategoryIcon icon={expDetailCatMeta.icon} size={12} color={expDetailCatMeta.color} />
                                            </View>
                                        )}
                                        <Text style={[styles.categoryBadgeText, { color: expDetail.isSettlement ? '#10b981' : expDetailCatMeta.color }]}>
                                            {expDetail.isSettlement ? 'Settlement' : expDetailCatMeta.name}
                                        </Text>
                                    </View>
                                    <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text, textAlign: 'center', marginTop: 4 }}>
                                        {sanitizeText(expDetail.title)}
                                    </Text>
                                    <Text variant="headlineMedium" style={{ fontWeight: '900', color: colors.text, marginTop: 2 }}>
                                        {formatAmount(expDetail.amount, { forcedDecimals: 2 })}
                                    </Text>
                                </View>

                                <Divider style={{ marginBottom: 12, backgroundColor: colors.divider }} />

                                {/* Settlement Handshake Verification Banner */}
                                {expDetail.isSettlement && (
                                    <View style={{
                                        backgroundColor: expDetail.settlementStatus === 'PENDING'
                                            ? (isDark ? '#451a03' : '#fffbeb')
                                            : expDetail.settlementStatus === 'DECLINED'
                                            ? (isDark ? '#450a0a' : '#fef2f2')
                                            : (isDark ? '#052e16' : '#ecfdf5'),
                                        borderRadius: 14,
                                        padding: 14,
                                        marginBottom: 14,
                                        borderWidth: 1,
                                        borderColor: expDetail.settlementStatus === 'PENDING'
                                            ? '#f59e0b'
                                            : expDetail.settlementStatus === 'DECLINED'
                                            ? colors.error
                                            : '#10b981',
                                    }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                                            <MaterialCommunityIcons
                                                name={
                                                    expDetail.settlementStatus === 'PENDING'
                                                        ? 'clock-outline'
                                                        : expDetail.settlementStatus === 'DECLINED'
                                                        ? 'close-circle-outline'
                                                        : expDetail.settlementStatus === 'CANCELLED'
                                                        ? 'cancel'
                                                        : 'check-circle-outline'
                                                }
                                                size={18}
                                                color={
                                                    expDetail.settlementStatus === 'PENDING'
                                                        ? '#d97706'
                                                        : expDetail.settlementStatus === 'DECLINED'
                                                        ? colors.error
                                                        : expDetail.settlementStatus === 'CANCELLED'
                                                        ? colors.textMuted
                                                        : '#10b981'
                                                }
                                            />
                                            <Text style={{
                                                fontSize: 13,
                                                fontWeight: '900',
                                                color: expDetail.settlementStatus === 'PENDING'
                                                    ? '#d97706'
                                                    : expDetail.settlementStatus === 'DECLINED'
                                                    ? colors.error
                                                    : expDetail.settlementStatus === 'CANCELLED'
                                                    ? colors.textMuted
                                                    : '#10b981',
                                            }}>
                                                {expDetail.settlementStatus === 'PENDING'
                                                    ? 'AWAITING RECIPIENT CONFIRMATION'
                                                    : expDetail.settlementStatus === 'DECLINED'
                                                    ? 'SETTLEMENT DECLINED'
                                                    : expDetail.settlementStatus === 'CANCELLED'
                                                    ? 'SETTLEMENT AUTO-RESOLVED'
                                                    : 'VERIFIED CASH SETTLEMENT'}
                                            </Text>
                                        </View>

                                        <Text style={{ fontSize: 12, color: colors.text, lineHeight: 18 }}>
                                            {expDetail.settlementStatus === 'PENDING'
                                                ? (expDetail.splits[0]?.uid === currentUserId
                                                    ? `${expDetail.paidByName} claims they paid you ${formatAmount(expDetail.amount, { forcedDecimals: 2 })}. Please confirm receipt to clear this debt.`
                                                    : expDetail.paidBy === currentUserId
                                                    ? `You recorded paying ${formatAmount(expDetail.amount, { forcedDecimals: 2 })} to ${expDetail.splits[0]?.displayName}. Waiting for recipient to confirm receipt before debt is cleared.`
                                                    : `${expDetail.paidByName} recorded payment to ${expDetail.splits[0]?.displayName}. Waiting for receiver confirmation.`)
                                                : expDetail.settlementStatus === 'DECLINED'
                                                ? `Declined by ${expDetail.settlementDeclinedByName || 'recipient'}. The outstanding debt remains active in this group.${expDetail.declineReason ? `\nReason: "${expDetail.declineReason}"` : ''}`
                                                : expDetail.settlementStatus === 'CANCELLED'
                                                ? `This settlement claim was auto-resolved because the debt between both parties was confirmed settled by another payment.`
                                                : `Confirmed by ${expDetail.settlementConfirmedByName || expDetail.splits[0]?.displayName || 'recipient'}. Both balances have been cleared.`}
                                        </Text>

                                        {/* If user is receiver OR an admin, and status is PENDING, show Action Buttons directly in detail modal */}
                                        {expDetail.settlementStatus === 'PENDING' && (expDetail.splits[0]?.uid === currentUserId || isCurrentUserAdmin) && (
                                            <View style={{ marginTop: 12 }}>
                                                {expDetail.splits[0]?.uid !== currentUserId && isCurrentUserAdmin && (
                                                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary, marginBottom: 6 }}>
                                                        🛡️ ADMIN OVERRIDE (Resolve Dispute / Confirm for Receiver)
                                                    </Text>
                                                )}
                                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                                    <TouchableOpacity
                                                        style={styles.pendingConfirmBtn}
                                                        onPress={() => handleConfirmSettlement(expDetail)}
                                                        activeOpacity={0.8}
                                                    >
                                                        <MaterialCommunityIcons name="check-circle-outline" size={16} color="#ffffff" />
                                                        <Text style={styles.pendingConfirmBtnText}>
                                                            {expDetail.splits[0]?.uid === currentUserId ? 'Confirm Received ✅' : 'Admin Confirm ✅'}
                                                        </Text>
                                                    </TouchableOpacity>
                                                    <TouchableOpacity
                                                        style={styles.pendingDeclineBtn}
                                                        onPress={() => handleDeclineSettlement(expDetail)}
                                                        activeOpacity={0.8}
                                                    >
                                                        <MaterialCommunityIcons name="close-circle-outline" size={16} color={colors.error} />
                                                        <Text style={styles.pendingDeclineBtnText}>
                                                            {expDetail.splits[0]?.uid === currentUserId ? 'Decline ❌' : 'Admin Decline ❌'}
                                                        </Text>
                                                    </TouchableOpacity>
                                                </View>
                                            </View>
                                        )}
                                    </View>
                                )}

                                {/* Metadata list */}
                                <View style={{ gap: 8, marginBottom: 14 }}>
                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Paid By</Text>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <View style={[styles.memberAvatarTiny, { backgroundColor: isMyExpDetail ? (isDark ? '#6366f1' : colors.primary) : colors.surfaceVariant }]}>
                                                <Text style={[styles.memberAvatarTinyText, isMyExpDetail && { color: '#ffffff' }]}>
                                                    {(isMyExpDetail ? 'Y' : (expDetail.paidByName || 'U'))[0].toUpperCase()}
                                                </Text>
                                            </View>
                                            <Text style={[styles.detailValue, { fontWeight: '700' }]}>
                                                {formatGroupMemberName(expDetail.paidByName, isMyExpDetail)}
                                            </Text>
                                        </View>
                                    </View>

                                    {expDetail.createdBy && expDetail.createdBy !== expDetail.paidBy && (
                                        <View style={styles.detailRow}>
                                            <Text style={styles.detailLabel}>Added By</Text>
                                            <Text style={[styles.detailValue, { fontWeight: '600' }]}>
                                                {expDetail.createdBy === currentUserId ? 'You' : (expDetail.createdByName || 'Member')}
                                            </Text>
                                        </View>
                                    )}

                                    <View style={styles.detailRow}>
                                        <Text style={styles.detailLabel}>Date & Time</Text>
                                        <Text style={styles.detailValue}>
                                            {formatTxDateTime(expDetail.createdAt)}
                                        </Text>
                                    </View>

                                    {!expDetail.isSettlement && (
                                        <View style={styles.detailRow}>
                                            <Text style={styles.detailLabel}>Total Share Per Person</Text>
                                            <Text style={[styles.detailValue, { color: colors.primary, fontWeight: '700' }]}>
                                                {formatAmount(expDetail.amount / expDetail.splits.length, { forcedDecimals: 2 })}
                                            </Text>
                                        </View>
                                    )}
                                </View>

                                {/* Notes (matching transaction details) */}
                                {expDetail.note && expDetail.note.trim().length > 0 ? (
                                    <View style={styles.detailNotesCard}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                            <MaterialCommunityIcons name="note-text-outline" size={14} color={colors.primary} />
                                            <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary, textTransform: 'uppercase' }}>
                                                Notes
                                            </Text>
                                        </View>
                                        <Text style={{ fontSize: 13, color: colors.text, fontStyle: 'italic', lineHeight: 18 }}>
                                            {`"${sanitizeText(expDetail.note)}"`}
                                        </Text>
                                    </View>
                                ) : null}

                                {/* Attached Receipt / Payment Proof */}
                                {expDetail.receiptImage ? (
                                    <View style={{ marginBottom: 14 }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                                            <Text style={styles.detailLabel}>
                                                {expDetail.isSettlement ? 'PAYMENT PROOF / SCREENSHOT' : 'ATTACHED RECEIPT / BILL'}
                                            </Text>
                                            {!isImageReported(expDetail.receiptImage) && (
                                                <TouchableOpacity
                                                    activeOpacity={0.7}
                                                    onPress={() => handleOpenReportModal(expDetail.receiptImage!)}
                                                    style={styles.reportImageBadge}
                                                >
                                                    <MaterialCommunityIcons name="flag-outline" size={12} color={isDark ? '#f87171' : '#dc2626'} />
                                                    <Text style={styles.reportImageBadgeText}>Report</Text>
                                                </TouchableOpacity>
                                            )}
                                        </View>
                                        {isImageReported(expDetail.receiptImage) ? (
                                            <View style={styles.reportedImageContainer}>
                                                <MaterialCommunityIcons name="shield-alert-outline" size={28} color={isDark ? '#f87171' : '#dc2626'} />
                                                <Text style={styles.reportedImageTitle}>Restricted / Reported Content</Text>
                                                <Text style={styles.reportedImageDesc}>
                                                    This image was reported as vulgar, abusive, or restricted and is hidden on your device.
                                                </Text>
                                                <TouchableOpacity
                                                    onPress={() => handleUnflagImage(expDetail.receiptImage!)}
                                                    style={styles.unflagBtn}
                                                >
                                                    <Text style={styles.unflagBtnText}>Show anyway</Text>
                                                </TouchableOpacity>
                                            </View>
                                        ) : (
                                            <TouchableOpacity
                                                activeOpacity={0.85}
                                                onPress={() => {
                                                    setFullScreenImageUri(expDetail.receiptImage || null);
                                                    setShowFullScreenImage(true);
                                                }}
                                                style={styles.receiptPreviewWrapper}
                                            >
                                                <Image source={{ uri: expDetail.receiptImage }} style={styles.receiptPreviewImg} resizeMode="cover" />
                                                <View style={styles.receiptPreviewOverlay}>
                                                    <MaterialCommunityIcons name="magnify-plus-outline" size={14} color="#ffffff" />
                                                    <Text style={styles.receiptPreviewOverlayText}>Tap to view full</Text>
                                                </View>
                                            </TouchableOpacity>
                                        )}
                                    </View>
                                ) : null}

                                {/* Split Breakdown */}
                                <View style={{ marginTop: 8, marginBottom: 14 }}>
                                    <Text style={[styles.sectionLabel, { marginLeft: 0 }]}>
                                        SPLIT BREAKDOWN ({expDetail.splits.length} MEMBERS)
                                    </Text>
                                    <Card style={styles.balancesCard}>
                                        {expDetail.splits.map((split, sIdx) => {
                                            const isYou = split.uid === currentUserId;
                                            const canToggleSettled = isMyExpDetail && split.uid !== currentUserId && !expDetail.isSettlement;
                                            return (
                                                <View key={split.uid}>
                                                    <View style={styles.detailSplitItem}>
                                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                                                            <View style={[styles.memberAvatarSmall, isYou && { backgroundColor: isDark ? '#6366f1' : colors.primary }]}>
                                                                <Text style={[styles.memberAvatarSmallText, isYou && { color: '#ffffff' }]}>
                                                                    {(isYou ? 'Y' : (split.displayName || 'U'))[0].toUpperCase()}
                                                                </Text>
                                                            </View>
                                                            <View style={{ flex: 1 }}>
                                                                <Text style={[styles.detailSplitName, isYou && { fontWeight: '800', color: colors.primary }]}>
                                                                    {formatGroupMemberName(split.displayName, isYou)}
                                                                </Text>
                                                                <Text style={styles.detailSplitRole}>
                                                                    {expDetail.isSettlement
                                                                        ? (split.uid === expDetail.paidBy ? 'Payer' : 'Receiver')
                                                                        : (split.uid === expDetail.paidBy ? 'Payer' : split.isPaid ? 'Settled' : 'Owes payer')}
                                                                </Text>
                                                            </View>
                                                        </View>

                                                        <View style={{ alignItems: 'flex-end', gap: 4 }}>
                                                            <Text style={styles.detailSplitAmount}>
                                                                {formatAmount(split.amount, { forcedDecimals: 2 })}
                                                            </Text>
                                                            <View style={[
                                                                styles.statusBadge,
                                                                expDetail.isSettlement
                                                                    ? (expDetail.settlementStatus === 'DECLINED' ? styles.settlementBadgeDeclined : (expDetail.settlementStatus === 'PENDING' ? styles.statusBadgePending : styles.statusBadgeSettled))
                                                                    : (split.isPaid ? styles.statusBadgeSettled : styles.statusBadgePending)
                                                            ]}>
                                                                <Text style={[
                                                                    styles.statusBadgeText,
                                                                    {
                                                                        color: expDetail.isSettlement
                                                                            ? (expDetail.settlementStatus === 'DECLINED' ? colors.error : (expDetail.settlementStatus === 'PENDING' ? '#f59e0b' : colors.success))
                                                                            : (split.isPaid ? colors.success : '#f59e0b')
                                                                    }
                                                                ]}>
                                                                    {expDetail.isSettlement
                                                                        ? (expDetail.settlementStatus === 'DECLINED' ? '❌ Declined' : expDetail.settlementStatus === 'PENDING' ? '⏳ Pending' : '✓ Confirmed')
                                                                        : (split.isPaid ? '✓ Settled' : '⏳ Pending')}
                                                                </Text>
                                                            </View>
                                                        </View>

                                                        {canToggleSettled && (
                                                            <TouchableOpacity
                                                                onPress={() => handleToggleSplitSettled(expDetail, split.uid, split.isPaid)}
                                                                style={[
                                                                    styles.settleActionBtn,
                                                                    split.isPaid && { backgroundColor: isDark ? colors.surfaceVariant : '#f3f4f6' },
                                                                ]}
                                                            >
                                                                <Text
                                                                    style={[
                                                                        styles.settleActionBtnText,
                                                                        split.isPaid && { color: colors.textSecondary },
                                                                    ]}
                                                                >
                                                                    {split.isPaid ? 'Mark Unpaid' : 'Mark Settled'}
                                                                </Text>
                                                            </TouchableOpacity>
                                                        )}
                                                    </View>
                                                    {sIdx < expDetail.splits.length - 1 && <Divider style={{ marginLeft: 44, backgroundColor: colors.divider }} />}
                                                </View>
                                            );
                                        })}
                                    </Card>
                                </View>

                                {/* Option to Add My Share / Full Bill to Personal Expenses, or show linked status */}
                                {(() => {
                                    const expLink = expDetail.isSettlement
                                        ? cloudSplitLinks[buildCloudSettlementLinkKey(expDetail.groupId, expDetail.id)]
                                        : cloudSplitLinks[buildCloudExpenseLinkKey(expDetail.groupId, expDetail.id)];
                                    const linkedAccName = expLink
                                        ? formatAllocatedAccountNames(
                                            [
                                                { accountId: expLink.accountId, amount: expLink.amount },
                                                ...(expLink.extraLinks || []).map(x => ({ accountId: x.accountId, amount: x.amount })),
                                            ],
                                            personalAccounts
                                        )
                                        : null;

                                    if (expLink) {
                                        return (
                                            <View
                                                style={{
                                                    flexDirection: 'row',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    gap: 10,
                                                    padding: 12,
                                                    marginBottom: 14,
                                                    borderRadius: 12,
                                                    backgroundColor: isDark ? 'rgba(16, 185, 129, 0.14)' : '#ecfdf5',
                                                    borderWidth: 1,
                                                    borderColor: isDark ? 'rgba(16, 185, 129, 0.35)' : '#a7f3d0',
                                                }}
                                            >
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                                                    <MaterialCommunityIcons
                                                        name="check-circle-outline"
                                                        size={18}
                                                        color={isDark ? '#34d399' : '#059669'}
                                                    />
                                                    <View style={{ flex: 1 }}>
                                                        <Text style={{ fontSize: 12, fontWeight: '700', color: isDark ? '#6ee7b7' : '#065f46' }}>
                                                            {expDetail.isSettlement ? 'Synced with' : 'Deducted from'} {linkedAccName}
                                                        </Text>
                                                        <Text style={{ fontSize: 11, color: isDark ? '#a7f3d0' : '#047857' }}>
                                                            {formatAmount(expLink.amount, { forcedDecimals: 2 })}
                                                            {!expDetail.isSettlement && expLink.mode
                                                                ? ` • ${expLink.mode === 'FULL_AMOUNT' ? 'Full bill paid' : 'My share'}`
                                                                : ''}
                                                        </Text>
                                                    </View>
                                                </View>
                                                {!expDetail.isSettlement && (
                                                    <TouchableOpacity
                                                        onPress={() => handleUnlinkCloudExpense(expDetail)}
                                                        style={{
                                                            paddingHorizontal: 10,
                                                            paddingVertical: 6,
                                                            borderRadius: 8,
                                                            backgroundColor: isDark ? '#450a0a' : '#fee2e2',
                                                        }}
                                                    >
                                                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.error }}>
                                                            Unlink
                                                        </Text>
                                                    </TouchableOpacity>
                                                )}
                                            </View>
                                        );
                                    }

                                    if (mySplitDetail && mySplitDetail.amount > 0 && !expDetail.isSettlement) {
                                        return (
                                            <View style={{ gap: 8, marginBottom: 14 }}>
                                                {isMyExpDetail && expDetail.amount > mySplitDetail.amount && (
                                                    <Button
                                                        mode="contained"
                                                        icon="wallet-plus"
                                                        buttonColor={isDark ? '#6366f1' : colors.primary}
                                                        textColor="#ffffff"
                                                        style={{ borderRadius: 12 }}
                                                        onPress={() => {
                                                            openAddToPersonalModal({
                                                                title: `${expDetail.title} (${selectedGroup?.name || 'Group'})`,
                                                                amount: expDetail.amount,
                                                                categoryName: expDetail.category,
                                                                note: `Full bill paid for "${expDetail.title}" in ${selectedGroup?.name || 'Group'}.`,
                                                                linkTarget: {
                                                                    groupId: expDetail.groupId,
                                                                    expenseId: expDetail.id,
                                                                    mode: 'FULL_AMOUNT',
                                                                },
                                                            });
                                                        }}
                                                    >
                                                        Import Full Bill Paid ({formatAmount(expDetail.amount, { forcedDecimals: 2 })})
                                                    </Button>
                                                )}
                                                <Button
                                                    mode="contained-tonal"
                                                    icon="wallet-plus-outline"
                                                    style={{ borderRadius: 12 }}
                                                    textColor={colors.primary}
                                                    onPress={() => {
                                                        openAddToPersonalModal({
                                                            title: `${expDetail.title} (${selectedGroup?.name || 'Group'})`,
                                                            amount: mySplitDetail.amount,
                                                            categoryName: expDetail.category,
                                                            note: `My share of "${expDetail.title}" in ${selectedGroup?.name || 'Group'}. Paid by ${expDetail.paidByName}.`,
                                                            linkTarget: {
                                                                groupId: expDetail.groupId,
                                                                expenseId: expDetail.id,
                                                                mode: 'SHARE_ONLY',
                                                            },
                                                        });
                                                    }}
                                                >
                                                    Add My Share ({formatAmount(mySplitDetail.amount, { forcedDecimals: 2 })}) to Personal Expenses
                                                </Button>
                                            </View>
                                        );
                                    }

                                    return null;
                                })()}

                                {/* Bottom Action Buttons */}
                                <View style={{ flexDirection: 'row', gap: 10, marginTop: 4, alignItems: 'center' }}>
                                    {(isCurrentUserAdmin || (!selectedGroup?.settings?.onlyAdminCanDeleteExpense && (isMyExpDetail || expDetail.createdBy === currentUserId))) && (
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
                                                handleDeleteExpense(expDetail);
                                            }}
                                        />
                                    )}
                                    {!expDetail.isSettlement && (isCurrentUserAdmin || (!selectedGroup?.settings?.onlyAdminCanEditExpense && (isMyExpDetail || expDetail.createdBy === currentUserId))) && (
                                        <Button
                                            mode="contained-tonal"
                                            icon="pencil-outline"
                                            style={{ borderRadius: 12 }}
                                            textColor={colors.primary}
                                            onPress={() => handleStartEditExpense(expDetail)}
                                        >
                                            Edit
                                        </Button>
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
                        )}
                    </View>
                </View>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── ADD EXPENSE MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showAddExpense} animationType="slide" transparent onRequestClose={() => { setShowAddExpense(false); setEditingExpense(null); }}>
                <KeyboardModalContainer
                    active={showAddExpense}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => { setShowAddExpense(false); setEditingExpense(null); }} />
                    <View style={[styles.bottomSheetTall, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            contentContainerStyle={{ paddingBottom: 24 }}
                        >
                            <View style={styles.handleBar} />
                            <Text variant="titleMedium" style={styles.modalTitle}>{editingExpense ? 'Edit Expense' : 'Add Expense'}</Text>

                            <Text style={styles.inputLabel}>WHAT FOR?</Text>
                            <TextInput
                                key={showAddExpense ? `exp-title-${editingExpense?.id || 'new'}` : 'exp-title-closed'}
                                style={styles.textInput}
                                placeholder="e.g. Dinner, Uber, Groceries..."
                                placeholderTextColor={colors.textMuted}
                                defaultValue={expenseTitle}
                                onChangeText={setExpenseTitle}
                                autoCorrect={false}
                                spellCheck={false}
                                maxLength={60}
                            />

                            <Text style={[styles.inputLabel, { marginTop: 12 }]}>AMOUNT ({currencySymbol})</Text>
                            <TextInput
                                key={showAddExpense ? `exp-amt-${editingExpense?.id || 'new'}` : 'exp-amt-closed'}
                                style={[styles.textInput, { fontSize: 24, fontWeight: '900' }]}
                                placeholder="0"
                                placeholderTextColor={colors.textMuted}
                                defaultValue={expenseAmount}
                                onChangeText={setExpenseAmount}
                                keyboardType="numeric"
                                autoCorrect={false}
                                spellCheck={false}
                            />

                            <Text style={[styles.inputLabel, { marginTop: 12 }]}>CATEGORY</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                                <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 2 }}>
                                    {/* Custom Icon upload button */}
                                    <TouchableOpacity
                                        onPress={handlePickCustomExpenseIcon}
                                        style={[
                                            styles.categorySelectChip,
                                            expenseCategoryIcon && isCustomIcon(expenseCategoryIcon) && {
                                                backgroundColor: colors.primary + (isDark ? '35' : '18'),
                                                borderColor: colors.primary,
                                            },
                                        ]}
                                    >
                                        <View style={[styles.catIconCircleSmall, { backgroundColor: colors.primary + (isDark ? '40' : '20') }]}>
                                            {expenseCategoryIcon && isCustomIcon(expenseCategoryIcon) ? (
                                                <CategoryIcon icon={expenseCategoryIcon} size={15} color={colors.primary} />
                                            ) : (
                                                <MaterialCommunityIcons name="image-plus" size={15} color={colors.primary} />
                                            )}
                                        </View>
                                        <Text
                                            style={[
                                                styles.categorySelectChipText,
                                                expenseCategoryIcon && isCustomIcon(expenseCategoryIcon) && { color: colors.primary, fontWeight: '800' },
                                            ]}
                                        >
                                            {expenseCategoryIcon && isCustomIcon(expenseCategoryIcon) ? (expenseCategory || 'Custom') : '+ Custom Icon'}
                                        </Text>
                                    </TouchableOpacity>

                                    {/* Built-in Group Categories */}
                                    {GROUP_CATEGORIES.map(cat => {
                                        const isSelected = expenseCategory === cat.name && (!expenseCategoryIcon || !isCustomIcon(expenseCategoryIcon));
                                        return (
                                            <TouchableOpacity
                                                key={cat.name}
                                                onPress={() => {
                                                    setExpenseCategory(cat.name);
                                                    setExpenseCategoryIcon(cat.icon || null);
                                                    setExpenseCategoryColor(cat.color || null);
                                                }}
                                                style={[
                                                    styles.categorySelectChip,
                                                    isSelected && {
                                                        backgroundColor: cat.color + (isDark ? '35' : '18'),
                                                        borderColor: cat.color,
                                                    },
                                                ]}
                                            >
                                                <View style={[styles.catIconCircleSmall, { backgroundColor: cat.color + (isDark ? '40' : '20') }]}>
                                                    <CategoryIcon icon={cat.icon} size={15} color={cat.color} />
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

                                    {/* User's custom personal categories if any */}
                                    {personalCategories
                                        .filter(pc => isCustomIcon(pc.icon) || !GROUP_CATEGORIES.some(gc => gc.name.toLowerCase() === pc.name.toLowerCase()))
                                        .map(cat => {
                                            const isSelected = expenseCategory === cat.name && expenseCategoryIcon === cat.icon;
                                            return (
                                                <TouchableOpacity
                                                    key={`personal_${cat.id}_${cat.name}`}
                                                    onPress={() => {
                                                        setExpenseCategory(cat.name);
                                                        setExpenseCategoryIcon(cat.icon || null);
                                                        setExpenseCategoryColor(cat.color || null);
                                                    }}
                                                    style={[
                                                        styles.categorySelectChip,
                                                        isSelected && {
                                                            backgroundColor: (cat.color || colors.primary) + (isDark ? '35' : '18'),
                                                            borderColor: cat.color || colors.primary,
                                                        },
                                                    ]}
                                                >
                                                    <View style={[styles.catIconCircleSmall, { backgroundColor: (cat.color || colors.primary) + (isDark ? '40' : '20') }]}>
                                                        <CategoryIcon icon={cat.icon} size={15} color={cat.color || colors.primary} />
                                                    </View>
                                                    <Text
                                                        style={[
                                                            styles.categorySelectChipText,
                                                            isSelected && { color: cat.color || colors.primary, fontWeight: '800' },
                                                        ]}
                                                    >
                                                        {cat.name}
                                                    </Text>
                                                </TouchableOpacity>
                                            );
                                        })}
                                </View>
                            </ScrollView>

                            <Text style={[styles.inputLabel, { marginTop: 4 }]}>PAID BY</Text>
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                                <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 2 }}>
                                    {selectedGroup?.members.map(member => {
                                        const isSelected = (selectedExpensePayerUid || currentUserId) === member.uid;
                                        const isYou = member.uid === currentUserId;
                                        return (
                                            <TouchableOpacity
                                                key={member.uid}
                                                onPress={() => setSelectedExpensePayerUid(member.uid)}
                                            >
                                                <View style={[styles.memberChip, isSelected && styles.memberChipActive]}>
                                                    <MaterialCommunityIcons
                                                        name={isSelected ? 'radiobox-marked' : 'radiobox-blank'}
                                                        size={16}
                                                        color={isSelected ? '#ffffff' : colors.textSecondary}
                                                    />
                                                    <Text style={[styles.memberChipText, isSelected && { color: '#ffffff', fontWeight: '800' }]}>
                                                        {isYou ? 'You' : member.displayName}
                                                    </Text>
                                                </View>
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
                                                    color={isSelected ? '#ffffff' : colors.textSecondary}
                                                />
                                                <Text style={[styles.memberChipText, isSelected && { color: '#ffffff' }]}>
                                                    {member.uid === currentUserId ? 'You' : member.displayName.split(' ')[0]}
                                                </Text>
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>

                            {selectedSplitMembers.length > 0 && expenseAmount && parseFloat(expenseAmount) > 0 && (
                                <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700', marginBottom: 12, textAlign: 'center' }}>
                                    {formatAmount(parseFloat(expenseAmount) / selectedSplitMembers.length, { forcedDecimals: 2 })} per person
                                </Text>
                            )}

                            <Text style={[styles.inputLabel, { marginTop: 4 }]}>NOTES (OPTIONAL)</Text>
                            <TextInput
                                key={showAddExpense ? `exp-note-${editingExpense?.id || 'new'}` : 'exp-note-closed'}
                                style={[styles.textInput, { height: 44 }]}
                                placeholder="e.g. Paid cash, bill split equally..."
                                placeholderTextColor={colors.textMuted}
                                defaultValue={expenseNote}
                                onChangeText={setExpenseNote}
                                autoCorrect={false}
                                spellCheck={false}
                                maxLength={140}
                            />

                            {/* Receipt / Bill Attachment (Optional) */}
                            <Text style={[styles.inputLabel, { marginTop: 14 }]}>RECEIPT / BILL (OPTIONAL)</Text>
                            {expenseReceiptImage ? (
                                <View style={styles.receiptPreviewContainer}>
                                    <View style={styles.receiptPreviewWrapper}>
                                        <Image
                                            source={{ uri: expenseReceiptImage }}
                                            style={styles.receiptPreviewImg}
                                            resizeMode="cover"
                                        />
                                        <TouchableOpacity
                                            style={styles.receiptPreviewOverlay}
                                            onPress={() => {
                                                setFullScreenImageUri(expenseReceiptImage);
                                                setShowFullScreenImage(true);
                                            }}
                                        >
                                            <MaterialCommunityIcons name="eye-outline" size={12} color="#ffffff" />
                                            <Text style={styles.receiptPreviewOverlayText}>Preview</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            style={styles.receiptRemoveBtn}
                                            onPress={() => setExpenseReceiptImage(null)}
                                        >
                                            <MaterialCommunityIcons name="close-circle" size={24} color={colors.error} />
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            ) : (
                                <View style={styles.attachBtnRow}>
                                    <TouchableOpacity
                                        style={[styles.attachBtn, { borderColor: colors.border, backgroundColor: colors.surfaceVariant }]}
                                        onPress={() => handlePickReceipt('expense', 'camera')}
                                        disabled={isPickingImage}
                                    >
                                        <MaterialCommunityIcons name="camera-outline" size={18} color={colors.primary} />
                                        <Text style={[styles.attachBtnText, { color: colors.text }]}>Take Photo</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={[styles.attachBtn, { borderColor: colors.border, backgroundColor: colors.surfaceVariant }]}
                                        onPress={() => handlePickReceipt('expense', 'gallery')}
                                        disabled={isPickingImage}
                                    >
                                        <MaterialCommunityIcons name="image-outline" size={18} color={colors.primary} />
                                        <Text style={[styles.attachBtnText, { color: colors.text }]}>From Gallery</Text>
                                    </TouchableOpacity>
                                </View>
                            )}

                            {/* Deduct from Personal Account */}
                            {(() => {
                                const parsedExpAmt = parseFloat(expenseAmount);
                                const validExpAmt = Number.isFinite(parsedExpAmt) && parsedExpAmt > 0 ? parsedExpAmt : 0;
                                const isExpPayerYou = Boolean(currentUserId && (selectedExpensePayerUid || currentUserId) === currentUserId);
                                const isYouInSplit = Boolean(currentUserId && selectedSplitMembers.includes(currentUserId));
                                const myEstimatedShare =
                                    isYouInSplit && selectedSplitMembers.length > 0
                                        ? Math.round((validExpAmt / selectedSplitMembers.length) * 100) / 100
                                        : 0;
                                const activeAccId =
                                    cloudExpPersonalAccId && personalAccounts.some(a => a.id === cloudExpPersonalAccId)
                                        ? cloudExpPersonalAccId
                                        : (personalAccounts[0]?.id ?? null);

                                if (!isExpPayerYou) {
                                    return (
                                        <View
                                            style={{
                                                marginTop: 14,
                                                padding: 12,
                                                borderRadius: 12,
                                                backgroundColor: colors.surfaceVariant,
                                                borderWidth: 1,
                                                borderColor: colors.border,
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                gap: 8,
                                            }}
                                        >
                                            <MaterialCommunityIcons name="information-outline" size={16} color={colors.textSecondary} />
                                            <Text style={{ flex: 1, fontSize: 12, color: colors.textSecondary }}>
                                                Paid by another member — your personal account balance will not be deducted.
                                            </Text>
                                        </View>
                                    );
                                }

                                if (personalAccounts.length === 0) {
                                    return (
                                        <View
                                            style={{
                                                marginTop: 14,
                                                padding: 12,
                                                borderRadius: 12,
                                                backgroundColor: colors.surfaceVariant,
                                                borderWidth: 1,
                                                borderColor: colors.border,
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                gap: 8,
                                            }}
                                        >
                                            <MaterialCommunityIcons name="bank-off-outline" size={16} color={colors.textSecondary} />
                                            <Text style={{ flex: 1, fontSize: 12, color: colors.textSecondary }}>
                                                Add a Bank, Cash, or Card account in Accounts to deduct CleverSplit expenses from your balance.
                                            </Text>
                                        </View>
                                    );
                                }

                                return (
                                    <View
                                        style={{
                                            marginTop: 14,
                                            padding: 12,
                                            borderRadius: 14,
                                            backgroundColor: isDark ? 'rgba(99, 102, 241, 0.08)' : '#f5f7ff',
                                            borderWidth: 1,
                                            borderColor: isDark ? 'rgba(99, 102, 241, 0.28)' : '#dce3ff',
                                        }}
                                    >
                                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                                            <View style={{ flex: 1 }}>
                                                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                                                    Deduct from Personal Account
                                                </Text>
                                                <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                                                    {cloudExpDeductAccount
                                                        ? `Creates a linked personal expense & updates balance`
                                                        : 'Group expense only (personal account untouched)'}
                                                </Text>
                                            </View>
                                            <NativeSwitch
                                                testID="cloud-add-expense-affect-account-switch"
                                                value={cloudExpDeductAccount}
                                                onValueChange={setCloudExpDeductAccount}
                                            />
                                        </View>

                                        {cloudExpDeductAccount && (
                                            <View style={{ marginTop: 12 }}>
                                                <Text style={[styles.inputLabel, { marginBottom: 6 }]}>DEDUCTION AMOUNT</Text>
                                                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                                                    <TouchableOpacity
                                                        onPress={() => setCloudExpDeductMode('FULL_AMOUNT')}
                                                        style={[
                                                            styles.choiceChip,
                                                            { flex: 1, justifyContent: 'center' },
                                                            cloudExpDeductMode === 'FULL_AMOUNT' && styles.choiceChipActive,
                                                        ]}
                                                    >
                                                        <Text style={[styles.choiceChipText, cloudExpDeductMode === 'FULL_AMOUNT' && styles.choiceChipTextActive]}>
                                                            Full Bill{validExpAmt > 0 ? ` (${formatAmount(validExpAmt, { forcedDecimals: 2 })})` : ''}
                                                        </Text>
                                                    </TouchableOpacity>
                                                    <TouchableOpacity
                                                        onPress={() => setCloudExpDeductMode('SHARE_ONLY')}
                                                        style={[
                                                            styles.choiceChip,
                                                            { flex: 1, justifyContent: 'center' },
                                                            cloudExpDeductMode === 'SHARE_ONLY' && styles.choiceChipActive,
                                                        ]}
                                                    >
                                                        <Text style={[styles.choiceChipText, cloudExpDeductMode === 'SHARE_ONLY' && styles.choiceChipTextActive]}>
                                                            My Share{validExpAmt > 0 ? ` (${formatAmount(myEstimatedShare, { forcedDecimals: 2 })})` : ''}
                                                        </Text>
                                                    </TouchableOpacity>
                                                </View>

                                                {cloudExpDeductMode === 'SHARE_ONLY' && !isYouInSplit && (
                                                    <Text style={{ fontSize: 11, color: '#d97706', marginBottom: 8 }}>
                                                        You are not selected in the split, so your share is 0.
                                                    </Text>
                                                )}

                                                <Text style={[styles.inputLabel, { marginBottom: 6 }]}>ACCOUNT</Text>
                                                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                                                    <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 2 }}>
                                                        {personalAccounts.map(acc => {
                                                            const isSelected = activeAccId === acc.id;
                                                            return (
                                                                <TouchableOpacity
                                                                    key={acc.id}
                                                                    onPress={() => setCloudExpPersonalAccId(acc.id)}
                                                                    style={[
                                                                        styles.choiceChip,
                                                                        isSelected && styles.choiceChipActive,
                                                                    ]}
                                                                >
                                                                    <MaterialCommunityIcons
                                                                        name={acc.type === 'CASH' ? 'cash' : acc.type === 'CREDIT' ? 'credit-card-outline' : 'bank'}
                                                                        size={15}
                                                                        color={isSelected ? '#ffffff' : colors.primary}
                                                                    />
                                                                    <Text style={[styles.choiceChipText, isSelected && styles.choiceChipTextActive]}>
                                                                        {acc.name} ({formatAmount(acc.balance)})
                                                                    </Text>
                                                                </TouchableOpacity>
                                                            );
                                                        })}
                                                    </View>
                                                </ScrollView>

                                                {personalCategories.length > 0 && (
                                                    <>
                                                        <Text style={[styles.inputLabel, { marginBottom: 6 }]}>PERSONAL CATEGORY</Text>
                                                        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                                                            <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 2 }}>
                                                                {personalCategories.map(cat => {
                                                                    const isSelected = cloudExpPersonalCatId === cat.id;
                                                                    return (
                                                                        <TouchableOpacity
                                                                            key={cat.id}
                                                                            onPress={() => setCloudExpPersonalCatId(isSelected ? null : cat.id)}
                                                                            style={[
                                                                                styles.choiceChip,
                                                                                isSelected && styles.choiceChipActive,
                                                                            ]}
                                                                        >
                                                                            <CategoryIcon
                                                                                icon={cat.icon || 'folder-outline'}
                                                                                size={14}
                                                                                color={isSelected ? '#ffffff' : (cat.color || colors.primary)}
                                                                            />
                                                                            <Text style={[styles.choiceChipText, isSelected && styles.choiceChipTextActive]}>
                                                                                {cat.name}
                                                                            </Text>
                                                                        </TouchableOpacity>
                                                                    );
                                                                })}
                                                            </View>
                                                        </ScrollView>
                                                    </>
                                                )}
                                            </View>
                                        )}
                                    </View>
                                );
                            })()}

                            <Button
                                mode="contained"
                                buttonColor={isDark ? '#6366f1' : colors.primary}
                                textColor="#ffffff"
                                loading={isSubmitting}
                                disabled={isSubmitting || !expenseTitle.trim() || !expenseAmount.trim()}
                                onPress={handleAddExpense}
                                style={[styles.primaryBtn, { marginTop: 16 }]}
                            >
                                {editingExpense ? 'Save Changes' : 'Add Expense'}
                            </Button>

                            {/* Inline Add Member Modal */}
                            <Modal
                                visible={!!showInlineAddMemberModal}
                                transparent
                                animationType="fade"
                                onRequestClose={() => setShowInlineAddMemberModal(null)}
                            >
                                <View style={[styles.centerModalAvoidContainer, { backgroundColor: 'rgba(0,0,0,0.6)' }]}>
                                    <View style={[styles.centerJoinCard, { backgroundColor: isDark ? colors.surfaceElevated : colors.surface, marginHorizontal: 24, padding: 20, borderRadius: 16, width: '90%', maxWidth: 360 }]}>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                                            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>Add Group Member</Text>
                                            <IconButton icon="close" size={20} onPress={() => setShowInlineAddMemberModal(null)} />
                                        </View>

                                        <Text style={styles.inputLabel}>MEMBER NAME</Text>
                                        <TextInput
                                            key={showInlineAddMemberModal ? 'inline-name-open' : 'inline-name-closed'}
                                            style={styles.textInput}
                                            placeholder="e.g. Rahul, Priya"
                                            placeholderTextColor={colors.textMuted}
                                            defaultValue={inlineMemberName}
                                            onChangeText={setInlineMemberName}
                                            autoCorrect={false}
                                            spellCheck={false}
                                            autoFocus
                                        />

                                        <Text style={[styles.inputLabel, { marginTop: 12 }]}>UPI ID (OPTIONAL)</Text>
                                        <TextInput
                                            key={showInlineAddMemberModal ? 'inline-upi-open' : 'inline-upi-closed'}
                                            style={styles.textInput}
                                            placeholder="e.g. friend@okhdfcbank"
                                            placeholderTextColor={colors.textMuted}
                                            defaultValue={inlineMemberUpi}
                                            onChangeText={setInlineMemberUpi}
                                            autoCapitalize="none"
                                            autoCorrect={false}
                                            spellCheck={false}
                                        />

                                        <Button
                                            mode="contained"
                                            loading={isAddingInlineMember}
                                            disabled={isAddingInlineMember || !inlineMemberName.trim()}
                                            onPress={handleSaveInlineMember}
                                            style={[styles.primaryBtn, { marginTop: 16 }]}
                                        >
                                            Add & Select
                                        </Button>
                                    </View>
                                </View>
                            </Modal>

                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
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
                            {selectedGroup.settings?.allowMemberInvite === false && !isCurrentUserAdmin ? (
                                <View style={{ padding: 12, backgroundColor: colors.surfaceVariant, borderRadius: 10, marginBottom: 16 }}>
                                    <Text style={{ fontSize: 12, color: colors.textSecondary, textAlign: 'center' }}>
                                        🔒 Member invites are restricted to group admins.
                                    </Text>
                                </View>
                            ) : (
                                <>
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
                                </>
                            )}

                            {/* Members */}
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4, marginBottom: 6 }}>
                                <Text style={styles.inputLabel}>MEMBERS ({selectedGroup.members.length})</Text>
                                {isCurrentUserAdmin && (
                                    <Text style={{ fontSize: 10, color: colors.primary, fontWeight: '700' }}>Tap member to manage</Text>
                                )}
                            </View>
                            <ScrollView style={{ maxHeight: 160 }} showsVerticalScrollIndicator={false}>
                                {selectedGroup.members.map(member => {
                                    const isCreator = member.uid === selectedGroup.createdBy;
                                    const isAdmin = isUserGroupAdmin(selectedGroup, member.uid);
                                    const canManage = isCurrentUserAdmin && !isCreator && member.uid !== currentUserId;

                                    return (
                                        <TouchableOpacity
                                            key={member.uid}
                                            activeOpacity={canManage ? 0.7 : 1}
                                            onPress={() => {
                                                if (canManage) {
                                                    setSelectedMemberForAction(member);
                                                    setShowMemberActionModal(true);
                                                }
                                            }}
                                            style={[styles.memberRow, canManage && { paddingVertical: 6 }]}
                                        >
                                            <View style={styles.memberAvatar}>
                                                <Text style={{ fontSize: 14, fontWeight: '900', color: colors.primary }}>
                                                    {(member.displayName || 'U')[0].toUpperCase()}
                                                </Text>
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={{ fontSize: 14, fontWeight: '600', color: colors.text }}>
                                                    {formatGroupMemberName(member.displayName, member.uid === currentUserId)}
                                                </Text>
                                                <Text style={{ fontSize: 11, color: colors.textSecondary }}>{member.email}</Text>
                                            </View>
                                            {isCreator ? (
                                                <View style={styles.ownerBadge}>
                                                    <Text style={{ fontSize: 10, fontWeight: '800', color: colors.primary }}>OWNER 👑</Text>
                                                </View>
                                            ) : isAdmin ? (
                                                <View style={styles.adminBadge}>
                                                    <Text style={styles.adminBadgeText}>ADMIN 🛡️</Text>
                                                </View>
                                            ) : (
                                                <Text style={styles.memberRoleText}>Member</Text>
                                            )}
                                            {canManage && (
                                                <MaterialCommunityIcons name="dots-vertical" size={18} color={colors.textSecondary} style={{ marginLeft: 4 }} />
                                            )}
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>

                            {/* Admin Settings Button */}
                            {isCurrentUserAdmin && (
                                <Button
                                    mode="contained-tonal"
                                    icon="tune"
                                    textColor={colors.primary}
                                    style={{ borderRadius: 10, marginTop: 12 }}
                                    onPress={() => {
                                        setShowGroupInfo(false);
                                        setShowAdminSettingsModal(true);
                                    }}
                                >
                                    Admin Settings & Permissions
                                </Button>
                            )}

                            <Divider style={{ marginVertical: 14, backgroundColor: colors.divider }} />

                            {/* Actions */}
                            {selectedGroup.createdBy === currentUserId ? (
                                <Button
                                    mode="contained"
                                    buttonColor={isDark ? '#450a0a' : '#ffebee'}
                                    textColor={colors.error}
                                    icon="trash-can-outline"
                                    onPress={() => {
                                        setShowGroupInfo(false);
                                        handleDeleteGroup(selectedGroup);
                                    }}
                                    style={{ borderRadius: 10 }}
                                >
                                    Delete Group
                                </Button>
                            ) : (
                                <Button
                                    mode="contained"
                                    buttonColor={isDark ? '#451a03' : '#fff3e0'}
                                    textColor={isDark ? '#fb923c' : '#c2410c'}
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

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── MEMBER ACTION MODAL (ADMIN ONLY) ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal
                visible={showMemberActionModal}
                animationType="fade"
                transparent
                onRequestClose={() => {
                    setShowMemberActionModal(false);
                    setSelectedMemberForAction(null);
                }}
            >
                <Pressable
                    style={styles.modalBackdrop}
                    onPress={() => {
                        setShowMemberActionModal(false);
                        setSelectedMemberForAction(null);
                    }}
                />
                <View style={styles.centerModal}>
                    {selectedMemberForAction && (
                        <>
                            <View style={{ alignItems: 'center', marginBottom: 16 }}>
                                <View style={[styles.memberAvatar, { width: 50, height: 50, borderRadius: 25, marginBottom: 8 }]}>
                                    <Text style={{ fontSize: 20, fontWeight: '900', color: colors.primary }}>
                                        {(selectedMemberForAction.displayName || 'U')[0].toUpperCase()}
                                    </Text>
                                </View>
                                <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text }}>
                                    {selectedMemberForAction.displayName}
                                </Text>
                                <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 2 }}>
                                    {selectedMemberForAction.email || 'No email registered'}
                                </Text>
                                {isUserGroupAdmin(selectedGroup, selectedMemberForAction.uid) && (
                                    <View style={[styles.adminBadge, { marginTop: 6 }]}>
                                        <Text style={styles.adminBadgeText}>Group Admin 🛡️</Text>
                                    </View>
                                )}
                            </View>

                            <Divider style={{ marginBottom: 16, backgroundColor: colors.divider }} />

                            {/* Promote / Demote */}
                            {isUserGroupAdmin(selectedGroup, selectedMemberForAction.uid) ? (
                                <TouchableOpacity
                                    style={styles.memberActionBtn}
                                    onPress={() => handleDemoteAdmin(selectedMemberForAction)}
                                    disabled={isUpdatingMemberAction}
                                >
                                    <MaterialCommunityIcons name="shield-off-outline" size={22} color="#f59e0b" />
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.memberActionBtnText}>Demote to Member</Text>
                                        <Text style={{ fontSize: 11, color: colors.textSecondary }}>Remove group admin privileges</Text>
                                    </View>
                                </TouchableOpacity>
                            ) : (
                                <TouchableOpacity
                                    style={styles.memberActionBtn}
                                    onPress={() => handlePromoteAdmin(selectedMemberForAction)}
                                    disabled={isUpdatingMemberAction}
                                >
                                    <MaterialCommunityIcons name="shield-crown-outline" size={22} color={colors.primary} />
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.memberActionBtnText}>Promote to Admin 👑</Text>
                                        <Text style={{ fontSize: 11, color: colors.textSecondary }}>Grant full group admin permissions</Text>
                                    </View>
                                </TouchableOpacity>
                            )}

                            {/* Kick */}
                            <TouchableOpacity
                                style={styles.memberActionBtn}
                                onPress={() => handleKickMember(selectedMemberForAction)}
                                disabled={isUpdatingMemberAction}
                            >
                                <MaterialCommunityIcons name="account-remove-outline" size={22} color="#ea580c" />
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.memberActionBtnText, { color: '#ea580c' }]}>Kick Member</Text>
                                    <Text style={{ fontSize: 11, color: colors.textSecondary }}>Remove from group (can rejoin with code)</Text>
                                </View>
                            </TouchableOpacity>

                            {/* Ban */}
                            <TouchableOpacity
                                style={[styles.memberActionBtn, { backgroundColor: isDark ? '#450a0a' : '#ffebee' }]}
                                onPress={() => {
                                    setShowBanModal(true);
                                }}
                                disabled={isUpdatingMemberAction}
                            >
                                <MaterialCommunityIcons name="gavel" size={22} color={colors.error} />
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.memberActionBtnText, { color: colors.error }]}>Ban Member</Text>
                                    <Text style={{ fontSize: 11, color: isDark ? '#fca5a5' : '#b71c1c' }}>Kick and block from rejoining</Text>
                                </View>
                            </TouchableOpacity>

                            <Button
                                mode="outlined"
                                style={{ borderRadius: 10, marginTop: 8, borderColor: colors.border }}
                                textColor={colors.text}
                                onPress={() => {
                                    setShowMemberActionModal(false);
                                    setSelectedMemberForAction(null);
                                }}
                            >
                                Cancel
                            </Button>
                        </>
                    )}
                </View>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── BAN MEMBER CONFIRMATION MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal
                visible={showBanModal}
                animationType="fade"
                transparent
                onRequestClose={() => setShowBanModal(false)}
            >
                <KeyboardModalContainer active={showBanModal} style={styles.centerModalAvoidContainer}>
                <Pressable style={styles.modalBackdrop} onPress={() => setShowBanModal(false)} />
                <View style={styles.centerModal}>
                    <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" bounces={false}>
                    {selectedMemberForAction && (
                        <>
                            <View style={{ alignItems: 'center', marginBottom: 14 }}>
                                <MaterialCommunityIcons name="gavel" size={40} color={colors.error} style={{ marginBottom: 6 }} />
                                <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.error }}>
                                    Ban Member
                                </Text>
                                <Text style={{ color: colors.text, fontSize: 13, textAlign: 'center', marginTop: 4, lineHeight: 18 }}>
                                    Are you sure you want to ban <Text style={{ fontWeight: '700' }}>{selectedMemberForAction.displayName}</Text>?
                                </Text>
                                <Text style={{ color: colors.textSecondary, fontSize: 11, textAlign: 'center', marginTop: 4 }}>
                                    They will be removed immediately and blocked from rejoining until unbanned.
                                </Text>
                            </View>

                            <Text style={styles.inputLabel}>BAN REASON (OPTIONAL)</Text>
                            <TextInput
                                key={showBanModal ? 'ban-reason-open' : 'ban-reason-closed'}
                                style={[styles.textInput, { marginBottom: 16 }]}
                                placeholder="e.g. Unresponsive, duplicate account, rule violation..."
                                placeholderTextColor={colors.textMuted}
                                defaultValue={banReasonInput}
                                onChangeText={setBanReasonInput}
                                autoCorrect={false}
                                spellCheck={false}
                                maxLength={80}
                            />

                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                <Button
                                    mode="outlined"
                                    style={{ flex: 1, borderRadius: 10, borderColor: colors.border }}
                                    textColor={colors.text}
                                    onPress={() => {
                                        setShowBanModal(false);
                                        setBanReasonInput('');
                                    }}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    mode="contained"
                                    buttonColor={colors.error}
                                    textColor="#ffffff"
                                    loading={isUpdatingMemberAction}
                                    disabled={isUpdatingMemberAction}
                                    style={{ flex: 1, borderRadius: 10 }}
                                    onPress={handleBanMember}
                                >
                                    Ban
                                </Button>
                            </View>
                        </>
                    )}
                    </ScrollView>
                </View>
                </KeyboardModalContainer>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── ADMIN SETTINGS & PERMISSIONS MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal
                visible={showAdminSettingsModal}
                animationType="slide"
                transparent
                onRequestClose={() => setShowAdminSettingsModal(false)}
            >
                <KeyboardModalContainer
                    active={showAdminSettingsModal}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => setShowAdminSettingsModal(false)} />
                    <View style={[styles.bottomSheetTall, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
                            <View style={styles.handleBar} />
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                                <MaterialCommunityIcons name="shield-account" size={24} color={colors.primary} />
                                <Text variant="titleMedium" style={styles.modalTitle}>Admin Settings</Text>
                            </View>
                            <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 16 }}>
                                Control member permissions and manage banned users for this group.
                            </Text>

                            <Text style={styles.sectionLabel}>FEATURE PERMISSIONS</Text>
                            <Card style={[styles.balancesCard, { paddingHorizontal: 14, paddingVertical: 4, marginBottom: 16 }]}>
                                {/* Toggle 1: Add Expense */}
                                <View style={styles.settingItemRow}>
                                    <View style={styles.settingItemContent}>
                                        <Text style={styles.settingItemTitle}>Allow Members to Add Expenses</Text>
                                        <Text style={styles.settingItemDesc}>
                                            When off, only group admins can record new shared expenses.
                                        </Text>
                                    </View>
                                    <NativeSwitch
                                        value={selectedGroup?.settings?.allowMemberAddExpense !== false}
                                        onValueChange={v => handleToggleSetting('allowMemberAddExpense', v)}
                                        color={colors.primary}
                                    />
                                </View>

                                {/* Toggle 2: Settle */}
                                <View style={styles.settingItemRow}>
                                    <View style={styles.settingItemContent}>
                                        <Text style={styles.settingItemTitle}>Allow Members to Record Settlements</Text>
                                        <Text style={styles.settingItemDesc}>
                                            When off, only group admins can record settlement payments.
                                        </Text>
                                    </View>
                                    <NativeSwitch
                                        value={selectedGroup?.settings?.allowMemberSettle !== false}
                                        onValueChange={v => handleToggleSetting('allowMemberSettle', v)}
                                        color={colors.primary}
                                    />
                                </View>

                                {/* Toggle 3: Invite */}
                                <View style={styles.settingItemRow}>
                                    <View style={styles.settingItemContent}>
                                        <Text style={styles.settingItemTitle}>Allow Members to Invite Friends</Text>
                                        <Text style={styles.settingItemDesc}>
                                            When off, the invite code and share link are only visible to admins.
                                        </Text>
                                    </View>
                                    <NativeSwitch
                                        value={selectedGroup?.settings?.allowMemberInvite !== false}
                                        onValueChange={v => handleToggleSetting('allowMemberInvite', v)}
                                        color={colors.primary}
                                    />
                                </View>

                                {/* Toggle 4: Only Admin Delete Expense */}
                                <View style={styles.settingItemRow}>
                                    <View style={styles.settingItemContent}>
                                        <Text style={styles.settingItemTitle}>Only Admins Can Delete Expenses</Text>
                                        <Text style={styles.settingItemDesc}>
                                            Prevent regular members from deleting expenses they created.
                                        </Text>
                                    </View>
                                    <NativeSwitch
                                        value={!!selectedGroup?.settings?.onlyAdminCanDeleteExpense}
                                        onValueChange={v => handleToggleSetting('onlyAdminCanDeleteExpense', v)}
                                        color={colors.primary}
                                    />
                                </View>

                                {/* Toggle 5: Only Admin Edit Expense */}
                                <View style={[styles.settingItemRow, { borderBottomWidth: 0 }]}>
                                    <View style={styles.settingItemContent}>
                                        <Text style={styles.settingItemTitle}>Only Admins Can Edit Expenses</Text>
                                        <Text style={styles.settingItemDesc}>
                                            Prevent regular members from editing expenses.
                                        </Text>
                                    </View>
                                    <NativeSwitch
                                        value={!!selectedGroup?.settings?.onlyAdminCanEditExpense}
                                        onValueChange={v => handleToggleSetting('onlyAdminCanEditExpense', v)}
                                        color={colors.primary}
                                    />
                                </View>
                            </Card>

                            {/* Banned Members Section */}
                            <Text style={styles.sectionLabel}>
                                BANNED MEMBERS ({selectedGroup?.bannedMembers?.length || 0})
                            </Text>
                            {selectedGroup?.bannedMembers && selectedGroup.bannedMembers.length > 0 ? (
                                <View style={{ gap: 8, marginBottom: 16 }}>
                                    {selectedGroup.bannedMembers.map(b => (
                                        <View key={b.uid} style={styles.bannedMemberCard}>
                                            <View style={{ flex: 1, marginRight: 8 }}>
                                                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }}>
                                                    {b.displayName}
                                                </Text>
                                                {b.email && (
                                                    <Text style={{ fontSize: 11, color: colors.textSecondary }}>{b.email}</Text>
                                                )}
                                                {b.reason && (
                                                    <Text style={{ fontSize: 11, color: colors.error, fontStyle: 'italic', marginTop: 2 }}>
                                                        Reason: {b.reason}
                                                    </Text>
                                                )}
                                                <Text style={{ fontSize: 10, color: colors.textMuted, marginTop: 2 }}>
                                                    Banned on {formatDate(b.bannedAt)} by {b.bannedByName}
                                                </Text>
                                            </View>
                                            <Button
                                                mode="outlined"
                                                compact
                                                textColor={colors.primary}
                                                style={{ borderColor: colors.primary, borderRadius: 8 }}
                                                onPress={() => handleUnbanMember(b)}
                                            >
                                                Unban
                                            </Button>
                                        </View>
                                    ))}
                                </View>
                            ) : (
                                <View style={{ padding: 16, backgroundColor: colors.surfaceVariant, borderRadius: 12, marginBottom: 16, alignItems: 'center' }}>
                                    <MaterialCommunityIcons name="account-check-outline" size={28} color={colors.textSecondary} style={{ marginBottom: 4 }} />
                                    <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                                        No members are currently banned from this group.
                                    </Text>
                                </View>
                            )}

                            <Button
                                mode="contained"
                                buttonColor={isDark ? '#6366f1' : colors.primary}
                                textColor="#ffffff"
                                style={{ borderRadius: 10, marginTop: 8 }}
                                onPress={() => setShowAdminSettingsModal(false)}
                            >
                                Done
                            </Button>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>
            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── RECORD SETTLEMENT MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showSettleModal} animationType="slide" transparent onRequestClose={() => setShowSettleModal(false)}>
                <KeyboardModalContainer
                    active={showSettleModal}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => setShowSettleModal(false)} />
                    <View style={[styles.bottomSheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                        >
                            <View style={styles.handleBar} />
                            <Text variant="titleMedium" style={styles.modalTitle}>Record Settlement</Text>
                            <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: 16 }}>
                                This records an official payment transfer to offset outstanding debt.
                            </Text>

                            {settlingBalance && (
                                <View style={styles.settleHeroBox}>
                                    <View style={styles.settleHeroRow}>
                                        <View style={styles.settlePersonBox}>
                                            <View style={[styles.memberAvatar, { backgroundColor: settlingBalance.from === currentUserId ? (isDark ? '#450a0a' : '#ffebee') : colors.surfaceVariant }]}>
                                                <Text style={[styles.memberAvatarText, settlingBalance.from === currentUserId && { color: colors.error }]}>
                                                    {(settlingBalance.from === currentUserId ? 'Y' : (settlingBalance.fromName || 'U'))[0].toUpperCase()}
                                                </Text>
                                            </View>
                                            <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text, marginTop: 4 }} numberOfLines={1}>
                                                {settlingBalance.from === currentUserId ? 'You' : settlingBalance.fromName}
                                            </Text>
                                            <Text style={{ fontSize: 11, color: colors.textSecondary }}>Payer</Text>
                                        </View>

                                        <View style={{ alignItems: 'center' }}>
                                            <MaterialCommunityIcons name="arrow-right-bold" size={24} color={colors.primary} />
                                            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.primary, marginTop: 2 }}>PAID</Text>
                                        </View>

                                        <View style={styles.settlePersonBox}>
                                            <View style={[styles.memberAvatar, { backgroundColor: settlingBalance.to === currentUserId ? (isDark ? '#052e16' : '#ecfdf5') : colors.surfaceVariant }]}>
                                                <Text style={[styles.memberAvatarText, settlingBalance.to === currentUserId && { color: colors.success }]}>
                                                    {(settlingBalance.to === currentUserId ? 'Y' : (settlingBalance.toName || 'U'))[0].toUpperCase()}
                                                </Text>
                                            </View>
                                            <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text, marginTop: 4 }} numberOfLines={1}>
                                                {settlingBalance.to === currentUserId ? 'You' : settlingBalance.toName}
                                            </Text>
                                            <Text style={{ fontSize: 11, color: colors.textSecondary }}>Receiver</Text>
                                        </View>
                                    </View>
                                </View>
                            )}

                            {settlingBalance && settlingBalance.from === currentUserId && (() => {
                                const toMember = selectedGroup?.members.find(m => m.uid === settlingBalance.to);
                                if (toMember?.upiId) {
                                    return (
                                        <TouchableOpacity
                                            style={{
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                gap: 8,
                                                backgroundColor: isDark ? '#2e1065' : '#f3e8ff',
                                                borderColor: '#a855f7',
                                                borderWidth: 1,
                                                borderRadius: 12,
                                                paddingVertical: 10,
                                                marginBottom: 14,
                                            }}
                                            onPress={() => {
                                                const amt = parseFloat(settleAmount) || settlingBalance.amount;
                                                handleOpenOnlineQrModal(toMember.upiId, settlingBalance.toName, amt, selectedGroup?.name);
                                            }}
                                            activeOpacity={0.8}
                                        >
                                            <MaterialCommunityIcons name="qrcode-scan" size={18} color="#9333ea" />
                                            <Text style={{ fontSize: 13, fontWeight: '800', color: '#9333ea' }}>
                                                Scan & Pay Receiver via UPI QR
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                }
                                return null;
                            })()}

                            {settlingBalance && settlingBalance.to === currentUserId && (
                                <TouchableOpacity
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        gap: 8,
                                        backgroundColor: isDark ? '#064e3b' : '#ecfdf5',
                                        borderColor: '#059669',
                                        borderWidth: 1,
                                        borderRadius: 12,
                                        paddingVertical: 10,
                                        marginBottom: 14,
                                    }}
                                    onPress={() => {
                                        const amt = parseFloat(settleAmount) || settlingBalance.amount;
                                        handleShowMyQrToFriends(amt, `${selectedGroup?.name} Settlement from ${settlingBalance.fromName}`);
                                    }}
                                    activeOpacity={0.8}
                                >
                                    <MaterialCommunityIcons name="qrcode-scan" size={18} color="#059669" />
                                    <Text style={{ fontSize: 13, fontWeight: '800', color: '#059669' }}>
                                        Show My UPI QR Code to Friend
                                    </Text>
                                </TouchableOpacity>
                            )}

                            <Text style={styles.inputLabel}>AMOUNT TO SETTLE ({currencySymbol})</Text>
                            <TextInput
                                key={`settle-amt-${showSettleModal ? settlingBalance?.from + '-' + settlingBalance?.to : 'closed'}`}
                                style={[styles.textInput, { fontSize: 24, fontWeight: '900' }]}
                                placeholder="0"
                                placeholderTextColor={colors.textMuted}
                                defaultValue={settleAmount}
                                onChangeText={setSettleAmount}
                                keyboardType="numeric"
                                autoCorrect={false}
                                spellCheck={false}
                            />

                            <Text style={[styles.inputLabel, { marginTop: 12 }]}>PAYMENT NOTE (OPTIONAL)</Text>
                            <TextInput
                                key={`settle-note-${showSettleModal ? settlingBalance?.from + '-' + settlingBalance?.to : 'closed'}`}
                                style={[styles.textInput, { height: 44 }]}
                                placeholder="e.g. Paid via Google Pay, Cash, UPI..."
                                placeholderTextColor={colors.textMuted}
                                defaultValue={settleNote}
                                onChangeText={setSettleNote}
                                maxLength={100}
                                autoCorrect={false}
                                spellCheck={false}
                            />

                            {/* Payment Proof / Screenshot Attachment (Optional) */}
                            <Text style={[styles.inputLabel, { marginTop: 14 }]}>PAYMENT PROOF / SCREENSHOT (OPTIONAL)</Text>
                            {settleReceiptImage ? (
                                <View style={styles.receiptPreviewContainer}>
                                    <View style={styles.receiptPreviewWrapper}>
                                        <Image
                                            source={{ uri: settleReceiptImage }}
                                            style={styles.receiptPreviewImg}
                                            resizeMode="cover"
                                        />
                                        <TouchableOpacity
                                            style={styles.receiptPreviewOverlay}
                                            onPress={() => {
                                                setFullScreenImageUri(settleReceiptImage);
                                                setShowFullScreenImage(true);
                                            }}
                                        >
                                            <MaterialCommunityIcons name="eye-outline" size={12} color="#ffffff" />
                                            <Text style={styles.receiptPreviewOverlayText}>Preview</Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity
                                            style={styles.receiptRemoveBtn}
                                            onPress={() => setSettleReceiptImage(null)}
                                        >
                                            <MaterialCommunityIcons name="close-circle" size={24} color={colors.error} />
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            ) : (
                                <View style={styles.attachBtnRow}>
                                    <TouchableOpacity
                                        style={[styles.attachBtn, { borderColor: colors.border, backgroundColor: colors.surfaceVariant }]}
                                        onPress={() => handlePickReceipt('settlement', 'camera')}
                                        disabled={isPickingImage}
                                    >
                                        <MaterialCommunityIcons name="camera-outline" size={18} color={colors.primary} />
                                        <Text style={[styles.attachBtnText, { color: colors.text }]}>Take Photo</Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        style={[styles.attachBtn, { borderColor: colors.border, backgroundColor: colors.surfaceVariant }]}
                                        onPress={() => handlePickReceipt('settlement', 'gallery')}
                                        disabled={isPickingImage}
                                    >
                                        <MaterialCommunityIcons name="image-outline" size={18} color={colors.primary} />
                                        <Text style={[styles.attachBtnText, { color: colors.text }]}>Screenshot / Proof</Text>
                                    </TouchableOpacity>
                                </View>
                            )}

                            {settlingBalance && (settlingBalance.from === currentUserId || settlingBalance.to === currentUserId) && (() => {
                                const isUserPayer = settlingBalance.from === currentUserId;
                                const activeAccId =
                                    cloudSettleAccountId && personalAccounts.some(a => a.id === cloudSettleAccountId)
                                        ? cloudSettleAccountId
                                        : (personalAccounts[0]?.id ?? null);

                                if (personalAccounts.length === 0) {
                                    return (
                                        <View
                                            style={{
                                                marginTop: 14,
                                                padding: 12,
                                                borderRadius: 12,
                                                backgroundColor: colors.surfaceVariant,
                                                borderWidth: 1,
                                                borderColor: colors.border,
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                gap: 8,
                                            }}
                                        >
                                            <MaterialCommunityIcons name="bank-off-outline" size={16} color={colors.textSecondary} />
                                            <Text style={{ flex: 1, fontSize: 12, color: colors.textSecondary }}>
                                                Add a Bank, Cash, or Card account in Accounts to update your personal balance automatically.
                                            </Text>
                                        </View>
                                    );
                                }

                                return (
                                    <View
                                        style={{
                                            marginTop: 14,
                                            padding: 12,
                                            borderRadius: 14,
                                            backgroundColor: isDark ? 'rgba(99, 102, 241, 0.08)' : '#f5f7ff',
                                            borderWidth: 1,
                                            borderColor: isDark ? 'rgba(99, 102, 241, 0.28)' : '#dce3ff',
                                        }}
                                    >
                                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                                            <View style={{ flex: 1 }}>
                                                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                                                    {isUserPayer ? 'Pay from Personal Account' : 'Deposit into Personal Account'}
                                                </Text>
                                                <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                                                    {cloudSettleLinkAccount
                                                        ? (isUserPayer ? 'Records expense & deducts balance' : 'Records income & increases balance')
                                                        : 'Group settlement only (personal balance untouched)'}
                                                </Text>
                                            </View>
                                            <NativeSwitch
                                                testID="cloud-settle-link-account-switch"
                                                value={cloudSettleLinkAccount}
                                                onValueChange={setCloudSettleLinkAccount}
                                            />
                                        </View>

                                        {cloudSettleLinkAccount && (
                                            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
                                                <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 2 }}>
                                                    {personalAccounts.map(acc => {
                                                        const isSelected = activeAccId === acc.id;
                                                        return (
                                                            <TouchableOpacity
                                                                key={acc.id}
                                                                onPress={() => setCloudSettleAccountId(acc.id)}
                                                                style={[
                                                                    styles.choiceChip,
                                                                    isSelected && styles.choiceChipActive,
                                                                ]}
                                                            >
                                                                <MaterialCommunityIcons
                                                                    name={acc.type === 'CASH' ? 'cash' : acc.type === 'CREDIT' ? 'credit-card-outline' : 'bank'}
                                                                    size={15}
                                                                    color={isSelected ? '#ffffff' : colors.primary}
                                                                />
                                                                <Text style={[styles.choiceChipText, isSelected && styles.choiceChipTextActive]}>
                                                                    {acc.name} ({formatAmount(acc.balance)})
                                                                </Text>
                                                            </TouchableOpacity>
                                                        );
                                                    })}
                                                </View>
                                            </ScrollView>
                                        )}
                                    </View>
                                );
                            })()}

                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, paddingHorizontal: 4 }}>
                                <MaterialCommunityIcons name="bell-ring-outline" size={14} color={colors.primary} />
                                <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                    An instant settlement notification will be sent to the other party.
                                </Text>
                            </View>

                            <Button
                                mode="contained"
                                buttonColor={isDark ? '#6366f1' : colors.primary}
                                textColor="#ffffff"
                                loading={isSubmittingSettlement}
                                disabled={isSubmittingSettlement || !settleAmount || parseFloat(settleAmount) <= 0}
                                onPress={handleRecordSettlement}
                                style={[styles.primaryBtn, { marginTop: 16 }]}
                            >
                                Confirm Settlement
                            </Button>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── ADD TO PERSONAL EXPENSES MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal
                visible={showAddToPersonalModal}
                animationType="slide"
                transparent
                onRequestClose={() => {
                    setShowAddToPersonalModal(false);
                    setPersonalExpenseLinkTarget(null);
                }}
            >
                <KeyboardModalContainer
                    active={showAddToPersonalModal}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable
                        style={styles.modalBackdrop}
                        onPress={() => {
                            setShowAddToPersonalModal(false);
                            setPersonalExpenseLinkTarget(null);
                        }}
                    />
                    <View style={[styles.bottomSheetTall, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            contentContainerStyle={{ paddingBottom: 24 }}
                        >
                            <View style={styles.handleBar} />
                            <Text variant="titleMedium" style={styles.modalTitle}>Add to Personal Expenses</Text>
                            <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: 16 }}>
                                Save this expense into CleverCash personal transactions to track your personal budget and analytics.
                            </Text>

                            <Text style={styles.inputLabel}>TITLE</Text>
                            <TextInput
                                key={showAddToPersonalModal ? 'pers-title-open' : 'pers-title-closed'}
                                style={styles.textInput}
                                placeholder="e.g. Dinner share"
                                placeholderTextColor={colors.textMuted}
                                defaultValue={personalExpenseTitle}
                                onChangeText={setPersonalExpenseTitle}
                                autoCorrect={false}
                                spellCheck={false}
                                maxLength={60}
                            />

                            <Text style={[styles.inputLabel, { marginTop: 12 }]}>AMOUNT ({currencySymbol})</Text>
                            <TextInput
                                key={showAddToPersonalModal ? 'pers-amt-open' : 'pers-amt-closed'}
                                style={[styles.textInput, { fontSize: 24, fontWeight: '900' }]}
                                placeholder="0"
                                placeholderTextColor={colors.textMuted}
                                defaultValue={personalExpenseAmount}
                                onChangeText={setPersonalExpenseAmount}
                                keyboardType="numeric"
                                autoCorrect={false}
                                spellCheck={false}
                            />

                            <View style={{ marginTop: 12, marginBottom: 12 }}>
                                {personalAccounts.length === 0 ? (
                                    <>
                                        <Text style={styles.inputLabel}>PAID FROM ACCOUNT</Text>
                                        <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 8 }}>
                                            No personal accounts found.
                                        </Text>
                                    </>
                                ) : (
                                    <MultiAccountAllocationPicker
                                        accounts={personalAccounts}
                                        targetAmount={Math.max(0, parseFloat(personalExpenseAmount) || 0)}
                                        label="PAID FROM ACCOUNT"
                                        selectedAccountId={selectedPersonalAccountId}
                                        onSelectAccountId={setSelectedPersonalAccountId}
                                        isSplitMode={personalExpenseIsSplitMode}
                                        onToggleSplitMode={setPersonalExpenseIsSplitMode}
                                        splitAmounts={personalExpenseSplitAmounts}
                                        onChangeSplitAmounts={setPersonalExpenseSplitAmounts}
                                        testIDPrefix="cloud-personal-import-alloc"
                                        disabled={isSavingPersonalExpense}
                                    />
                                )}
                            </View>

                            <Text style={[styles.inputLabel, { marginTop: 4 }]}>CATEGORY</Text>
                            {personalCategories.length === 0 ? (
                                <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 8 }}>
                                    No categories found.
                                </Text>
                            ) : (
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                                    <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 2 }}>
                                        {personalCategories.map(cat => {
                                            const isSelected = selectedPersonalCategoryId === cat.id;
                                            return (
                                                <TouchableOpacity
                                                    key={cat.id}
                                                    onPress={() => setSelectedPersonalCategoryId(cat.id)}
                                                    style={[
                                                        styles.choiceChip,
                                                        isSelected && styles.choiceChipActive,
                                                    ]}
                                                >
                                                    <CategoryIcon
                                                        icon={cat.icon || 'folder-outline'}
                                                        size={15}
                                                        color={isSelected ? '#ffffff' : (cat.color || colors.primary)}
                                                    />
                                                    <Text style={[styles.choiceChipText, isSelected && styles.choiceChipTextActive]}>
                                                        {cat.name}
                                                    </Text>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </View>
                                </ScrollView>
                            )}

                            <Text style={[styles.inputLabel, { marginTop: 4 }]}>NOTES (OPTIONAL)</Text>
                            <TextInput
                                key={showAddToPersonalModal ? 'pers-note-open' : 'pers-note-closed'}
                                style={[styles.textInput, { height: 44 }]}
                                placeholder="Notes..."
                                placeholderTextColor={colors.textMuted}
                                defaultValue={personalExpenseNote}
                                onChangeText={setPersonalExpenseNote}
                                autoCorrect={false}
                                spellCheck={false}
                                maxLength={140}
                            />

                            <Button
                                mode="contained"
                                buttonColor={isDark ? '#6366f1' : colors.primary}
                                textColor="#ffffff"
                                loading={isSavingPersonalExpense}
                                disabled={
                                    isSavingPersonalExpense ||
                                    !personalExpenseTitle.trim() ||
                                    !personalExpenseAmount.trim() ||
                                    (personalExpenseIsSplitMode && personalAccounts.length >= 2
                                        ? !validateAllocations(
                                            Math.max(0, parseFloat(personalExpenseAmount) || 0),
                                            parseSplitAmountsToAllocations(personalExpenseSplitAmounts)
                                        ).valid
                                        : !selectedPersonalAccountId)
                                }
                                onPress={handleSavePersonalExpense}
                                style={[styles.primaryBtn, { marginTop: 16 }]}
                            >
                                Save to Personal Expenses
                            </Button>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── ADMIN DELETE GROUP CONFIRMATION MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── ADMIN DELETE GROUP TO RECYCLE BIN MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showAdminDeleteModal} animationType="slide" transparent onRequestClose={() => !isDeletingGroup && setShowAdminDeleteModal(false)}>
                <KeyboardModalContainer
                    active={showAdminDeleteModal}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => !isDeletingGroup && setShowAdminDeleteModal(false)} />
                    <View style={[styles.bottomSheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                        >
                            <View style={styles.handleBar} />

                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
                                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: isDark ? '#451a03' : '#fff7ed', alignItems: 'center', justifyContent: 'center' }}>
                                    <MaterialCommunityIcons name="delete-restore" size={26} color="#d97706" />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text }}>
                                        Move to Recycle Bin
                                    </Text>
                                    <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                                        Restore anytime or delete permanently
                                    </Text>
                                </View>
                            </View>

                            <View style={[styles.adminDangerBanner, { backgroundColor: isDark ? '#451a03' : '#fff7ed', borderColor: '#d97706' }]}>
                                <Text style={[styles.adminDangerTitle, { color: '#d97706' }]}>Safe Soft-Delete (No Expiry)</Text>
                                <Text style={styles.adminDangerDesc}>
                                    {`"${selectedGroup?.name || 'This group'}" will be moved to the Recycle Bin. All expense histories, split calculations, and settlement states stay safely intact until you restore or permanently delete it.`}
                                </Text>
                            </View>

                            {/* Verification Input */}
                            <Text style={styles.inputLabel}>
                                {`TO CONFIRM, TYPE "${selectedGroup?.name || ''}" BELOW:`}
                            </Text>
                            <TextInput
                                key={showAdminDeleteModal ? 'delete-confirm-open' : 'delete-confirm-closed'}
                                style={[styles.textInput, { marginBottom: 16 }]}
                                placeholder={`Type "${selectedGroup?.name || ''}"`}
                                placeholderTextColor={colors.textMuted}
                                defaultValue={deleteConfirmText}
                                onChangeText={setDeleteConfirmText}
                                autoCapitalize="none"
                                autoCorrect={false}
                                spellCheck={false}
                            />

                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                <Button
                                    mode="outlined"
                                    style={{ flex: 1, borderRadius: 12, borderColor: colors.border }}
                                    textColor={colors.text}
                                    onPress={() => setShowAdminDeleteModal(false)}
                                    disabled={isDeletingGroup}
                                >
                                    Cancel
                                </Button>
                                <Button
                                    mode="contained"
                                    buttonColor="#d97706"
                                    style={{ flex: 1, borderRadius: 12 }}
                                    textColor="#ffffff"
                                    loading={isDeletingGroup}
                                    disabled={
                                        isDeletingGroup ||
                                        deleteConfirmText.trim().toLowerCase() !== selectedGroup?.name.trim().toLowerCase()
                                    }
                                    onPress={handleConfirmAdminDeleteGroup}
                                    icon="delete-clock"
                                >
                                    Move to Bin
                                </Button>
                            </View>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── DEBT BREAKDOWN MODAL (YOU OWE / YOU'RE OWED) ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showDebtBreakdownModal} animationType="slide" transparent onRequestClose={() => setShowDebtBreakdownModal(false)}>
                <KeyboardModalContainer
                    active={showDebtBreakdownModal}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => setShowDebtBreakdownModal(false)} />
                    <View style={[styles.bottomSheetTall, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <View style={styles.handleBar} />

                        {/* Header */}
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
                                            ? `Total: ${formatAmount(totalAggregatedOwe, { forcedDecimals: 2 })}`
                                            : `Total: ${formatAmount(totalAggregatedOwed, { forcedDecimals: 2 })}`}
                                    </Text>
                                </View>
                            </View>
                            <TouchableOpacity onPress={() => setShowDebtBreakdownModal(false)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                                <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        {/* Debt List */}
                        <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: Math.min(420, windowHeight * 0.56) }}>
                            {(() => {
                                const targetDirection = debtBreakdownType === 'owe' ? 'YOU_OWE' : 'OWED_TO_YOU';
                                const filteredDebts = allAggregatedDebts.filter(d => d.direction === targetDirection);

                                if (isLoadingDebts && filteredDebts.length === 0) {
                                    return (
                                        <Card style={[styles.emptyExpenseCard, { marginVertical: 20 }]}>
                                            <View style={{ padding: 28, alignItems: 'center' }}>
                                                <ActivityIndicator size="small" color={colors.primary} />
                                                <Text style={{ marginTop: 10, color: colors.textSecondary, fontSize: 12 }}>
                                                    Loading balances across groups...
                                                </Text>
                                            </View>
                                        </Card>
                                    );
                                }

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
                                                        ? "You don't owe anyone any money across your groups."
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
                                                    Import all {filteredDebts.length} cloud balance(s) into your personal IOU accounts
                                                </Text>
                                            </View>
                                            <TouchableOpacity
                                                style={[styles.iouQuickSyncBtn, { backgroundColor: debtBreakdownType === 'owe' ? colors.error : '#10b981' }]}
                                                onPress={() => handleImportAllCloudDebtsToIou(filteredDebts, debtBreakdownType)}
                                                activeOpacity={0.8}
                                            >
                                                <MaterialCommunityIcons name="account-arrow-right-outline" size={14} color="#ffffff" />
                                                <Text style={[styles.iouQuickSyncBtnText, { color: '#ffffff' }]}>Import All</Text>
                                            </TouchableOpacity>
                                        </View>

                                        {filteredDebts.map((item, idx) => (
                                            <Card key={`${item.groupId}_${item.otherUid}_${idx}`} style={[styles.debtCard, { padding: 14 }]}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                                    <View style={{ flex: 1 }}>
                                                        <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>
                                                            {item.otherName}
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
                                                        {formatAmount(item.amount, { forcedDecimals: 2 })}
                                                    </Text>
                                                </View>

                                                {/* Action Buttons */}
                                                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                                                    {debtBreakdownType === 'owe' ? (
                                                        <>
                                                            {item.otherUpiId ? (
                                                                <>
                                                                    <TouchableOpacity
                                                                        style={[styles.upiButton, { flex: 1 }]}
                                                                        onPress={() => handlePayViaUpi(item.otherUpiId, item.otherName, item.amount)}
                                                                        activeOpacity={0.8}
                                                                    >
                                                                        <MaterialCommunityIcons name="lightning-bolt" size={15} color="#ffffff" />
                                                                        <Text style={styles.upiButtonText}>Pay UPI</Text>
                                                                    </TouchableOpacity>
                                                                    <TouchableOpacity
                                                                        style={[styles.upiButton, { flex: 1, backgroundColor: '#059669' }]}
                                                                        onPress={() => handleOpenOnlineQrModal(item.otherUpiId, item.otherName, item.amount, item.groupName)}
                                                                        activeOpacity={0.8}
                                                                    >
                                                                        <MaterialCommunityIcons name="qrcode-scan" size={15} color="#ffffff" />
                                                                        <Text style={styles.upiButtonText}>Show QR</Text>
                                                                    </TouchableOpacity>
                                                                </>
                                                            ) : null}
                                                            <TouchableOpacity
                                                                style={[styles.settleBalanceBtn, { flex: 1, backgroundColor: isDark ? '#6366f1' : colors.primary }]}
                                                                onPress={() => handleStartSettleFromBreakdown(item)}
                                                                activeOpacity={0.8}
                                                            >
                                                                <MaterialCommunityIcons name="handshake-outline" size={16} color="#ffffff" />
                                                                <Text style={[styles.settleBalanceBtnText, { color: '#ffffff' }]}>
                                                                    Settle (Cash)
                                                                </Text>
                                                            </TouchableOpacity>
                                                            <TouchableOpacity
                                                                style={[styles.debtSecondaryBtn, { flex: 1 }]}
                                                                onPress={() => handleImportSingleCloudDebtToIou(item)}
                                                                activeOpacity={0.8}
                                                            >
                                                                <MaterialCommunityIcons name="account-arrow-right-outline" size={15} color="#ef4444" />
                                                                <Text style={[styles.debtSecondaryBtnText, { color: '#ef4444', fontWeight: '800' }]}>
                                                                    Import IOU
                                                                </Text>
                                                            </TouchableOpacity>
                                                        </>
                                                    ) : (
                                                        <>
                                                            <TouchableOpacity
                                                                style={[styles.debtSecondaryBtn, { flex: 1, paddingVertical: 10 }]}
                                                                onPress={() => handleSendSettlementReminderFromBreakdown(item)}
                                                                disabled={sendingReminderForUid === item.otherUid}
                                                                activeOpacity={0.7}
                                                            >
                                                                {sendingReminderForUid === item.otherUid ? (
                                                                    <ActivityIndicator size={12} color={colors.primary} />
                                                                ) : (
                                                                    <MaterialCommunityIcons name="bell-ring-outline" size={15} color={colors.primary} />
                                                                )}
                                                                <Text style={[styles.debtSecondaryBtnText, { color: colors.primary, fontWeight: '800' }]}>
                                                                    Remind
                                                                </Text>
                                                            </TouchableOpacity>
                                                            <TouchableOpacity
                                                                style={[styles.debtSecondaryBtn, { flex: 1, paddingVertical: 10, borderColor: '#059669' }]}
                                                                onPress={() => handleShowMyQrToFriends(item.amount, `${item.groupName} Settlement from ${item.otherName}`)}
                                                                activeOpacity={0.7}
                                                            >
                                                                <MaterialCommunityIcons name="qrcode-scan" size={15} color="#059669" />
                                                                <Text style={[styles.debtSecondaryBtnText, { color: '#059669', fontWeight: '800' }]}>
                                                                    Show QR
                                                                </Text>
                                                            </TouchableOpacity>
                                                            <TouchableOpacity
                                                                style={[styles.debtSecondaryBtn, { flex: 1, paddingVertical: 10 }]}
                                                                onPress={() => handleImportSingleCloudDebtToIou(item)}
                                                                activeOpacity={0.8}
                                                            >
                                                                <MaterialCommunityIcons name="account-arrow-right-outline" size={15} color="#10b981" />
                                                                <Text style={[styles.debtSecondaryBtnText, { color: '#10b981', fontWeight: '800' }]}>
                                                                    Import IOU
                                                                </Text>
                                                            </TouchableOpacity>
                                                            <TouchableOpacity
                                                                style={[styles.settleBalanceBtn, { flex: 1, backgroundColor: colors.success }]}
                                                                onPress={() => handleStartSettleFromBreakdown(item)}
                                                                activeOpacity={0.8}
                                                            >
                                                                <MaterialCommunityIcons name="check-circle-outline" size={16} color="#ffffff" />
                                                                <Text style={styles.settleBalanceBtnText}>
                                                                    Record
                                                                </Text>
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
            {/* ─── GROUP RECYCLE BIN MODAL (15 DAYS RETENTION) ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal visible={showRecycleBinModal} animationType="slide" transparent onRequestClose={() => setShowRecycleBinModal(false)}>
                <KeyboardModalContainer
                    active={showRecycleBinModal}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => setShowRecycleBinModal(false)} />
                    <View style={[styles.bottomSheetTall, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <View style={styles.handleBar} />

                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: isDark ? '#451a03' : '#fff7ed', alignItems: 'center', justifyContent: 'center' }}>
                                    <MaterialCommunityIcons name="delete-restore" size={22} color="#d97706" />
                                </View>
                                <View>
                                    <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text }}>
                                        Group Recycle Bin
                                    </Text>
                                    <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                                        Kept until restored or deleted
                                    </Text>
                                </View>
                            </View>
                            <TouchableOpacity onPress={() => setShowRecycleBinModal(false)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
                                <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 14, lineHeight: 16 }}>
                            Soft-deleted groups remain stored here with no expiry limit so settlements and split records are never lost. Restore anytime or delete forever.
                        </Text>

                        {isLoadingRecycleBin ? (
                            <View style={{ padding: 40, alignItems: 'center' }}>
                                <ActivityIndicator size="small" color={colors.primary} />
                            </View>
                        ) : recycleBinGroups.length === 0 ? (
                            <Card style={[styles.emptyExpenseCard, { marginVertical: 20 }]}>
                                <View style={{ padding: 28, alignItems: 'center' }}>
                                    <MaterialCommunityIcons name="trash-can-outline" size={40} color={colors.textMuted} style={{ marginBottom: 10 }} />
                                    <Text variant="titleMedium" style={{ fontWeight: '800', color: colors.text, marginBottom: 4 }}>
                                        Recycle Bin is Empty
                                    </Text>
                                    <Text style={{ fontSize: 12, color: colors.textSecondary, textAlign: 'center' }}>
                                        No deleted groups in Recycle Bin.
                                    </Text>
                                </View>
                            </Card>
                        ) : (
                            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: Math.min(380, windowHeight * 0.5) }}>
                                <View style={{ gap: 10 }}>
                                    {recycleBinGroups.map((grp) => {
                                        const groupDeletedAt = grp.deletedAt || recycleBinTimestamp;
                                        const deletedLabel = groupDeletedAt
                                            ? new Date(groupDeletedAt).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })
                                            : '';
                                        const isRestoring = restoringGroupId === grp.id;

                                        return (
                                            <Card key={grp.id} style={[styles.debtCard, { padding: 14 }]}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
                                                        <View style={styles.groupEmoji}>
                                                            <Text style={{ fontSize: 22 }}>{grp.emoji}</Text>
                                                        </View>
                                                        <View style={{ flex: 1 }}>
                                                            <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                                                                {grp.name}
                                                            </Text>
                                                            <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                                                {grp.members?.length || 0} members • {formatAmount(grp.totalExpenses || 0)} total
                                                            </Text>
                                                        </View>
                                                    </View>

                                                    {deletedLabel ? (
                                                        <View style={{ backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
                                                            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textSecondary }}>
                                                                Deleted {deletedLabel}
                                                            </Text>
                                                        </View>
                                                    ) : null}
                                                </View>

                                                <View style={{ flexDirection: 'row', gap: 8, marginTop: 4, alignItems: 'center' }}>
                                                    <Button
                                                        mode="contained"
                                                        buttonColor={isDark ? '#6366f1' : colors.primary}
                                                        textColor="#ffffff"
                                                        compact
                                                        icon="restore"
                                                        loading={isRestoring}
                                                        disabled={isRestoring}
                                                        onPress={() => handleRestoreGroup(grp)}
                                                        style={{ flex: 1, borderRadius: 10 }}
                                                    >
                                                        Restore Group
                                                    </Button>
                                                    <Button
                                                        mode="outlined"
                                                        textColor={colors.error}
                                                        compact
                                                        icon="trash-can-outline"
                                                        disabled={isRestoring || isGroupActionBusy}
                                                        loading={isGroupActionBusy}
                                                        onPress={() => handlePermanentDeleteFromRecycleBin(grp)}
                                                        style={{ borderRadius: 10, borderColor: colors.error }}
                                                    >
                                                        Delete Forever
                                                    </Button>
                                                </View>
                                            </Card>
                                        );
                                    })}
                                </View>
                            </ScrollView>
                        )}
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── MY PROFILE & UPI ID MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            {renderProfileModal()}

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── FULL SCREEN RECEIPT / PROOF VIEWER MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── FULL SCREEN RECEIPT / PROOF VIEWER MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal
                visible={showFullScreenImage}
                animationType="fade"
                transparent={true}
                onRequestClose={() => setShowFullScreenImage(false)}
            >
                <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'center', alignItems: 'center' }}>
                    <View style={{
                        position: 'absolute',
                        top: Math.max(insets.top + 10, 30),
                        left: 20,
                        right: 20,
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        zIndex: 10,
                    }}>
                        {fullScreenImageUri && !isImageReported(fullScreenImageUri) && (
                            <TouchableOpacity
                                style={{
                                    backgroundColor: 'rgba(239, 68, 68, 0.25)',
                                    borderColor: '#ef4444',
                                    borderWidth: 1,
                                    borderRadius: 20,
                                    paddingHorizontal: 12,
                                    paddingVertical: 7,
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 6,
                                }}
                                onPress={() => {
                                    if (fullScreenImageUri) {
                                        handleOpenReportModal(fullScreenImageUri);
                                    }
                                }}
                            >
                                <MaterialCommunityIcons name="flag-outline" size={16} color="#ffffff" />
                                <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '700' }}>Report Image</Text>
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity
                            style={{
                                backgroundColor: 'rgba(255,255,255,0.2)',
                                borderRadius: 20,
                                padding: 8,
                                marginLeft: 'auto',
                            }}
                            onPress={() => setShowFullScreenImage(false)}
                        >
                            <MaterialCommunityIcons name="close" size={24} color="#ffffff" />
                        </TouchableOpacity>
                    </View>
                    {fullScreenImageUri && (
                        <Image
                            source={{ uri: fullScreenImageUri }}
                            style={{ width: '92%', height: '80%' }}
                            resizeMode="contain"
                        />
                    )}
                </View>
            </Modal>

            {/* ══════════════════════════════════════════════════════ */}
            {/* ─── REPORT RESTRICTED IMAGE MODAL ─── */}
            {/* ══════════════════════════════════════════════════════ */}
            <Modal
                visible={showReportModal}
                animationType="fade"
                transparent={true}
                onRequestClose={() => {
                    if (!isSubmittingReport) setShowReportModal(false);
                }}
            >
                <KeyboardModalContainer
                    active={showReportModal}
                    style={styles.centerModalAvoidContainer}
                >
                    <Pressable
                        style={styles.modalBackdrop}
                        onPress={() => {
                            if (!isSubmittingReport) setShowReportModal(false);
                        }}
                    />
                    <View style={styles.centerJoinCard}>
                        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" bounces={false}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                            <View style={{
                                width: 38,
                                height: 38,
                                borderRadius: 19,
                                backgroundColor: isDark ? '#450a0a' : '#fee2e2',
                                alignItems: 'center',
                                justifyContent: 'center',
                            }}>
                                <MaterialCommunityIcons name="shield-alert-outline" size={22} color={colors.error} />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 16, fontWeight: '900', color: colors.text }}>Report Image</Text>
                                <Text style={{ fontSize: 11, color: colors.textSecondary }}>Protect CleverSplit community safety</Text>
                            </View>
                        </View>

                        <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 12 }}>
                            Select why this image violates safety rules:
                        </Text>

                        {([
                            { key: 'RESTRICTED_CONTENT' as ReportReason, label: 'Abusive, vulgar, or hate symbol' },
                            { key: 'OFFENSIVE_NSFW' as ReportReason, label: 'Adult or sexually explicit' },
                            { key: 'PRIVACY_VIOLATION' as ReportReason, label: 'Targeted harassment or privacy violation' },
                            { key: 'FRAUD_OR_SCAM' as ReportReason, label: 'Fake bill, spam, or financial fraud' },
                            { key: 'OTHER' as ReportReason, label: 'Other violation' },
                        ]).map(opt => {
                            const selected = reportReason === opt.key;
                            return (
                                <TouchableOpacity
                                    key={opt.key}
                                    activeOpacity={0.7}
                                    style={[
                                        styles.reportOptionChip,
                                        selected && styles.reportOptionChipActive,
                                    ]}
                                    onPress={() => setReportReason(opt.key)}
                                >
                                    <MaterialCommunityIcons
                                        name={selected ? "radiobox-marked" : "radiobox-blank"}
                                        size={18}
                                        color={selected ? colors.error : colors.textSecondary}
                                    />
                                    <Text style={[
                                        styles.reportOptionText,
                                        selected && { color: isDark ? '#f87171' : '#b91c1c', fontWeight: '800' }
                                    ]}>
                                        {opt.label}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}

                        <TextInput
                            key={showReportModal ? 'report-notes-open' : 'report-notes-closed'}
                            placeholder="Optional additional details..."
                            placeholderTextColor={colors.textSecondary}
                            style={styles.reportNotesInput}
                            defaultValue={reportCustomNotes}
                            onChangeText={setReportCustomNotes}
                            autoCorrect={false}
                            spellCheck={false}
                            multiline
                            maxLength={200}
                        />

                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
                            <Button
                                mode="outlined"
                                textColor={colors.text}
                                style={{ flex: 1, borderRadius: 12, borderColor: colors.border }}
                                onPress={() => setShowReportModal(false)}
                                disabled={isSubmittingReport}
                            >
                                Cancel
                            </Button>
                            <Button
                                mode="contained"
                                buttonColor={colors.error}
                                textColor="#ffffff"
                                style={{ flex: 1, borderRadius: 12 }}
                                loading={isSubmittingReport}
                                disabled={isSubmittingReport}
                                onPress={handleSubmitImageReport}
                            >
                                Report & Hide
                            </Button>
                        </View>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* Online Split UPI QR Code Display Modal */}
            <UpiQrDisplayModal
                visible={onlineQrModalData.visible}
                onClose={() => setOnlineQrModalData(prev => ({ ...prev, visible: false }))}
                upiId={onlineQrModalData.upiId}
                amount={onlineQrModalData.amount}
                payeeName={onlineQrModalData.payeeName}
                groupName={onlineQrModalData.groupName}
                onSaveUpiId={async (newUpi) => {
                    await saveUserUpiId(newUpi);
                    setMyUpiId(newUpi);
                }}
                onOpenProfile={() => openProfileModal()}
            />

            <ImportIouModal
                visible={cloudImportIouModal.visible}
                debts={cloudImportIouModal.debts}
                personalAccounts={personalAccounts}
                iouAccounts={iouAccounts}
                groupName={cloudImportIouModal.groupName}
                onClose={() => setCloudImportIouModal(prev => ({ ...prev, visible: false }))}
                onConfirm={handleConfirmCloudImportIou}
                onConfirmAllocations={(detail) =>
                    handleConfirmCloudImportIou(detail.sourceAccountId, detail)
                }
            />

            {/* Confirm Incoming Cash Receipt Modal */}
            <Modal
                visible={confirmReceiptModal.visible}
                animationType="slide"
                transparent
                onRequestClose={() => {
                    if (!isConfirmingReceipt) {
                        setConfirmReceiptModal({ visible: false, expense: null, depositAccount: true, accountId: null });
                    }
                }}
            >
                <KeyboardModalContainer active={confirmReceiptModal.visible} style={styles.modalAvoidContainer}>
                    <Pressable
                        style={styles.modalBackdrop}
                        onPress={() => {
                            if (!isConfirmingReceipt) {
                                setConfirmReceiptModal({ visible: false, expense: null, depositAccount: true, accountId: null });
                            }
                        }}
                    />
                    <View style={[styles.bottomSheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <View style={styles.handleBar} />
                        <Text variant="titleMedium" style={styles.modalTitle}>Confirm Cash Receipt</Text>
                        {confirmReceiptModal.expense && (
                            <>
                                <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: 14 }}>
                                    Confirm that you received{' '}
                                    <Text style={{ fontWeight: '800', color: colors.text }}>
                                        {formatAmount(confirmReceiptModal.expense.amount, { forcedDecimals: 2 })}
                                    </Text>{' '}
                                    from{' '}
                                    <Text style={{ fontWeight: '700', color: colors.text }}>
                                        {confirmReceiptModal.expense.paidByName}
                                    </Text>.
                                </Text>

                                <View
                                    style={{
                                        padding: 12,
                                        borderRadius: 14,
                                        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.08)' : '#f5f7ff',
                                        borderWidth: 1,
                                        borderColor: isDark ? 'rgba(99, 102, 241, 0.28)' : '#dce3ff',
                                        marginBottom: 16,
                                    }}
                                >
                                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                                        <View style={{ flex: 1 }}>
                                            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                                                Deposit into Personal Account
                                            </Text>
                                            <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                                                {confirmReceiptModal.depositAccount
                                                    ? 'Records income & increases account balance'
                                                    : 'Confirm in group only (no balance change)'}
                                            </Text>
                                        </View>
                                        <NativeSwitch
                                            testID="cloud-confirm-receipt-account-switch"
                                            value={confirmReceiptModal.depositAccount}
                                            onValueChange={(val) =>
                                                setConfirmReceiptModal(prev => ({ ...prev, depositAccount: val }))
                                            }
                                        />
                                    </View>

                                    {confirmReceiptModal.depositAccount && personalAccounts.length > 0 && (
                                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
                                            <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 2 }}>
                                                {personalAccounts.map(acc => {
                                                    const activeId = confirmReceiptModal.accountId || personalAccounts[0]?.id;
                                                    const isSelected = activeId === acc.id;
                                                    return (
                                                        <TouchableOpacity
                                                            key={acc.id}
                                                            onPress={() =>
                                                                setConfirmReceiptModal(prev => ({ ...prev, accountId: acc.id }))
                                                            }
                                                            style={[styles.choiceChip, isSelected && styles.choiceChipActive]}
                                                        >
                                                            <MaterialCommunityIcons
                                                                name={acc.type === 'CASH' ? 'cash' : acc.type === 'CREDIT' ? 'credit-card-outline' : 'bank'}
                                                                size={15}
                                                                color={isSelected ? '#ffffff' : colors.primary}
                                                            />
                                                            <Text style={[styles.choiceChipText, isSelected && styles.choiceChipTextActive]}>
                                                                {acc.name} ({formatAmount(acc.balance)})
                                                            </Text>
                                                        </TouchableOpacity>
                                                    );
                                                })}
                                            </View>
                                        </ScrollView>
                                    )}
                                </View>

                                <View style={{ flexDirection: 'row', gap: 10 }}>
                                    <Button
                                        mode="outlined"
                                        style={{ flex: 1, borderRadius: 12, borderColor: colors.border }}
                                        textColor={colors.text}
                                        disabled={isConfirmingReceipt}
                                        onPress={() =>
                                            setConfirmReceiptModal({ visible: false, expense: null, depositAccount: true, accountId: null })
                                        }
                                    >
                                        Cancel
                                    </Button>
                                    <Button
                                        mode="contained"
                                        buttonColor={colors.success}
                                        textColor="#ffffff"
                                        style={{ flex: 1, borderRadius: 12 }}
                                        loading={isConfirmingReceipt}
                                        disabled={isConfirmingReceipt}
                                        onPress={handleSubmitConfirmReceiptModal}
                                    >
                                        Confirm Receipt
                                    </Button>
                                </View>
                            </>
                        )}
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* Mark Split Settled Modal */}
            <Modal
                visible={splitSettleModal.visible}
                animationType="slide"
                transparent
                onRequestClose={() => {
                    if (!isUpdatingSplitSettle) {
                        setSplitSettleModal(prev => ({ ...prev, visible: false }));
                    }
                }}
            >
                <KeyboardModalContainer active={splitSettleModal.visible} style={styles.modalAvoidContainer}>
                    <Pressable
                        style={styles.modalBackdrop}
                        onPress={() => {
                            if (!isUpdatingSplitSettle) {
                                setSplitSettleModal(prev => ({ ...prev, visible: false }));
                            }
                        }}
                    />
                    <View style={[styles.bottomSheet, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <View style={styles.handleBar} />
                        <Text variant="titleMedium" style={styles.modalTitle}>Mark Share Settled</Text>
                        {splitSettleModal.expense && (
                            <>
                                <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: 14 }}>
                                    Mark{' '}
                                    <Text style={{ fontWeight: '700', color: colors.text }}>
                                        {splitSettleModal.memberName}
                                    </Text>
                                    {"'"}s share of{' '}
                                    <Text style={{ fontWeight: '800', color: colors.text }}>
                                        {formatAmount(splitSettleModal.amount, { forcedDecimals: 2 })}
                                    </Text>{' '}
                                    for{' '}
                                    <Text style={{ fontWeight: '700', color: colors.text }}>
                                        {splitSettleModal.expense.title}
                                    </Text>{' '}
                                    as paid.
                                </Text>

                                <View
                                    style={{
                                        padding: 12,
                                        borderRadius: 14,
                                        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.08)' : '#f5f7ff',
                                        borderWidth: 1,
                                        borderColor: isDark ? 'rgba(99, 102, 241, 0.28)' : '#dce3ff',
                                        marginBottom: 16,
                                    }}
                                >
                                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                                        <View style={{ flex: 1 }}>
                                            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                                                Deposit into Personal Account
                                            </Text>
                                            <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                                                {splitSettleModal.depositAccount
                                                    ? 'Records repayment & increases account balance'
                                                    : 'Mark settled in group only (no balance change)'}
                                            </Text>
                                        </View>
                                        <NativeSwitch
                                            testID="cloud-split-settle-account-switch"
                                            value={splitSettleModal.depositAccount}
                                            onValueChange={(val) =>
                                                setSplitSettleModal(prev => ({ ...prev, depositAccount: val }))
                                            }
                                        />
                                    </View>

                                    {splitSettleModal.depositAccount && personalAccounts.length > 0 && (
                                        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
                                            <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 2 }}>
                                                {personalAccounts.map(acc => {
                                                    const activeId = splitSettleModal.accountId || personalAccounts[0]?.id;
                                                    const isSelected = activeId === acc.id;
                                                    return (
                                                        <TouchableOpacity
                                                            key={acc.id}
                                                            onPress={() =>
                                                                setSplitSettleModal(prev => ({ ...prev, accountId: acc.id }))
                                                            }
                                                            style={[styles.choiceChip, isSelected && styles.choiceChipActive]}
                                                        >
                                                            <MaterialCommunityIcons
                                                                name={acc.type === 'CASH' ? 'cash' : acc.type === 'CREDIT' ? 'credit-card-outline' : 'bank'}
                                                                size={15}
                                                                color={isSelected ? '#ffffff' : colors.primary}
                                                            />
                                                            <Text style={[styles.choiceChipText, isSelected && styles.choiceChipTextActive]}>
                                                                {acc.name} ({formatAmount(acc.balance)})
                                                            </Text>
                                                        </TouchableOpacity>
                                                    );
                                                })}
                                            </View>
                                        </ScrollView>
                                    )}
                                </View>

                                <View style={{ flexDirection: 'row', gap: 10 }}>
                                    <Button
                                        mode="outlined"
                                        style={{ flex: 1, borderRadius: 12, borderColor: colors.border }}
                                        textColor={colors.text}
                                        disabled={isUpdatingSplitSettle}
                                        onPress={() => setSplitSettleModal(prev => ({ ...prev, visible: false }))}
                                    >
                                        Cancel
                                    </Button>
                                    <Button
                                        mode="contained"
                                        buttonColor={isDark ? '#6366f1' : colors.primary}
                                        textColor="#ffffff"
                                        style={{ flex: 1, borderRadius: 12 }}
                                        loading={isUpdatingSplitSettle}
                                        disabled={isUpdatingSplitSettle}
                                        onPress={handleConfirmSplitSettledModal}
                                    >
                                        Mark Settled
                                    </Button>
                                </View>
                            </>
                        )}
                    </View>
                </KeyboardModalContainer>
            </Modal>
        </View>
    );
}