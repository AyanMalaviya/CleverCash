// src/screens/DashboardScreen.tsx
import React, { useState, useCallback, useMemo, useEffect, useRef } from "react";
import { View, StyleSheet, ScrollView, Alert, RefreshControl, Image, TouchableOpacity, Modal, Pressable, BackHandler, ToastAndroid, Platform, TextInput, Linking, AppState, AppStateStatus, useWindowDimensions } from "react-native";
import { Text, Card, FAB, Button, List, Divider, IconButton, Chip, ActivityIndicator, TextInput as PaperInput } from "react-native-paper";
import { useFocusEffect, useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { NativeDateTimePicker, NativeSwitch } from '../components/ui';
import { APP_ROUTES, toRouteParams } from '../navigation/routes';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DraggableFlatList, { ScaleDecorator } from 'react-native-draggable-flatlist';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { 
    getAccounts, getAllTransactions, deleteTransaction, getCategories, addTransaction,
    processScheduledPayments, getPendingApprovals, approvePendingPayment, rejectPendingPayment,
    snoozePendingApproval, parseTxDate, getTransactionsByAccount, addAccount, getBalanceAdjustments
} from '../database/services';
import { formatTxDate, formatTxDateTime, getTxDateSeparatorLabel, loadStoredTimezone } from '../utils/dateUtils';
import { useLedgerRefresh } from '../events/ledgerEvents';
import {
    computeTxBalanceMap,
    formatRowBalanceSubtext,
    matchesAccountFilter,
    sortTransactionsChronoDesc,
    TxBalanceInfo,
    round2,
    txAffectsBalance,
} from '../utils/balanceTimeline';
import { Account, BalanceAdjustment, Transaction, Category, PendingApproval } from "../types/database";
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { OverlapAvatar } from '../components/OverlapAvatar';
import { CategoryIcon } from '../components/CategoryIcon';
import { AppIcon3D } from '../components/AppIcon3D';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { LinearGradient } from 'expo-linear-gradient';
import * as Notifications from 'expo-notifications';
import * as Clipboard from 'expo-clipboard';
import { isNotificationWarningDisabled, setNotificationWarningDisabled } from '../services/QuickActionService';
import { setBudgetAlertsEnabled } from '../services/BudgetAlertService';
import { 
    getUpiValidationStatus,
    getRecentUpiPayees, 
    saveRecentUpiPayee, 
    POPULAR_UPI_HANDLES, 
    UPI_APPS, 
    UpiAppId,
    RecentUpiPayee, 
    launchUpiAppDirect,
    executeUpiPayment,
    handleUpiFailureRecovery,
    ParsedUpiData,
    PendingUpiPayment,
    savePendingUpiPayment,
    getPendingUpiPayment,
    clearPendingUpiPayment
} from '../services/UpiService';
import { UpiQrScannerModal } from '../components/UpiQrScannerModal';
import { UpiLogo } from '../components/UpiLogo';
import { SnoozePaymentModal, SnoozeTargetPayment } from '../components/SnoozePaymentModal';
import {
    scheduleCustomDelayNotification,
    cancelNotificationsForPending,
    syncScheduledPaymentNotifications,
    scheduleMonthlySalaryReminder,
} from '../services/NotificationService';

type TimeFilter = "DAY" | "WEEK" | "MONTH" | "CUSTOM";
type AccountFilter = "ALL" | "CASH" | "BANK" | string;
type WidgetId = 'BALANCES' | 'IOUS' | 'LEDGER';
export type BalanceDisplayMode = 'ACCOUNT' | 'TOTAL' | 'TYPE_TOTAL';
export type AccountSystemMode = 'SINGLE' | 'MULTIPLE';
export type MultipleAccountDisplay = 'COMBINED_TYPE' | 'SEPARATE';

interface WidgetConfig {
    id: WidgetId;
    title: string;
    visible: boolean;
}

const DEFAULT_LAYOUT: WidgetConfig[] = [
    { id: 'BALANCES', title: 'Account Balances', visible: true },
    { id: 'IOUS', title: 'Active IOUs', visible: true },
    { id: 'LEDGER', title: 'Transactions', visible: true },
];

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

interface TransactionRowProps {
  t: Transaction;
  fromAcc?: Account;
  toAcc?: Account | null;
  category?: Category | null;
  balInfo?: TxBalanceInfo;
  balanceDisplayMode: BalanceDisplayMode;
  accountSystemMode?: AccountSystemMode;
  accountFilter?: string;
  showDateSeparator: boolean;
  isFirstDateSeparator?: boolean;
  dateSeparatorLabel: string;
  showDivider: boolean;
  onPress: (t: Transaction) => void;
}

const createDashboardStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },

  subHeaderArea: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 },
  subHeaderText: { color: colors.text, fontWeight: '800', fontSize: 16, letterSpacing: -0.2 },
  editLayoutBtnSmall: { flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? colors.surfaceVariant : '#f3f4f6', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, borderWidth: 1, borderColor: colors.border, gap: 5 },
  editLayoutText: { color: colors.textSecondary, fontWeight: '700', fontSize: 11 },

  sectionTitleNoPad: { marginBottom: 0, color: colors.textSecondary, fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: 0.5 },
  inboxCard: { marginHorizontal: 12, marginBottom: 16, backgroundColor: colors.card, borderRadius: 16, elevation: 1, padding: 12, borderWidth: 1, borderColor: isDark ? colors.border : '#ffebee' },
  inboxHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  inboxTitle: { color: colors.error, fontWeight: 'bold' },
  pendingItemRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  pendingItemTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  pendingItemDesc: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  pendingItemAmount: { fontSize: 16, fontWeight: '900' },
  pendingActionRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },

  // Startup Notification Reminder Prompt
  notifReminderCard: {
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 14,
    position: 'relative',
    elevation: 2,
    shadowColor: '#ef4444',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
  },
  notifReminderCloseBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    zIndex: 10,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifReminderIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  notifReminderTitle: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: -0.2,
    marginBottom: 3,
  },
  notifReminderDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
  notifReminderActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginTop: 12,
    paddingLeft: 52,
    gap: 12,
  },
  notifTurnOnBtn: {
    backgroundColor: '#10b981',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 7,
    borderRadius: 10,
    elevation: 1,
  },
  notifTurnOnBtnText: {
    color: '#ffffff',
    fontSize: 12.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  notifDontAskBtn: {
    paddingVertical: 7,
    paddingHorizontal: 8,
  },
  notifDontAskText: {
    fontSize: 12,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },

  // Modern Accounts Toolbar & Transfer Bridge
  accountsToolbar: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingTop: 6, paddingBottom: 6, gap: 6 },
  toolbarTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  toolbarTitleText: { fontSize: 13, fontWeight: '800', letterSpacing: -0.2 },
  modeDropdownPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 9, paddingVertical: 4.5, borderRadius: 11, borderWidth: 1, gap: 5, flexShrink: 1 },
  modeDropdownText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.2 },
  toolbarActionsGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  toolbarActionPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 9, borderWidth: 1, gap: 4 },
  toolbarActionPillText: { fontSize: 11, fontWeight: '800' },
  toolbarIconBtn: { width: 28, height: 28, borderRadius: 9, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },

  balanceRow: { flexDirection: "row", paddingHorizontal: 12, marginBottom: 16, gap: 10 },

  accountViewOptionItem: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 14, borderWidth: 1.5, gap: 12 },
  accountViewOptionActive: { borderColor: colors.primary, backgroundColor: isDark ? colors.surfaceVariant : '#f5f3ff' },
  accountViewIconCircle: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  accountViewOptionTitle: { fontSize: 13.5, fontWeight: '800', marginBottom: 2 },
  accountViewOptionDesc: { fontSize: 11, lineHeight: 15 },

  balanceCardWrapper: { flex: 1 },
  balanceCardInner: { borderRadius: 20, padding: 14, minHeight: 96, justifyContent: 'space-between', elevation: 3, shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: isDark ? 0.35 : 0.08, shadowRadius: 8, overflow: 'hidden' },
  balanceHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, overflow: 'hidden' },
  balanceLabel: { color: "rgba(255,255,255,0.7)", fontWeight: 'bold', letterSpacing: 0.5 },
  balanceAmount: { color: "#fff", fontWeight: "900", marginTop: 4 },
  balanceLabelDark: { flex: 1, flexShrink: 1, fontWeight: '800', letterSpacing: 0.5, fontSize: 11 },
  balanceAmountDark: { color: colors.text, fontWeight: "900", marginTop: 4, letterSpacing: -0.5 },

  singleBalanceContainer: { paddingHorizontal: 12, marginBottom: 8 },
  singleBalanceCardWrapper: { width: '100%' },
  singleBalanceCardInner: { borderRadius: 20, padding: 16, minHeight: 110, justifyContent: 'space-between', elevation: 3, shadowColor: colors.primary, shadowOffset: { width: 0, height: 4 }, shadowOpacity: isDark ? 0.35 : 0.08, shadowRadius: 10, overflow: 'hidden' },
  singleBalanceHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  singleIconCircle: { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center' },
  modePillBadge: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12, borderWidth: 1 },
  singleBalanceAmount: { color: colors.text, fontWeight: '900', marginTop: 6, letterSpacing: -0.5 },
  singleBalanceFooterRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },

  modalBadgePill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, borderWidth: 1, borderColor: isDark ? colors.border : '#e0e7ff', backgroundColor: isDark ? colors.surfaceVariant : '#eef2ff', gap: 3 },
  modalBadgeText: { fontSize: 10, fontWeight: '700', color: colors.primary },
  cardActionIndicator: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8, gap: 3, flexShrink: 0 },
  cardActionIndicatorText: { fontSize: 10, fontWeight: '700' },
  cardFooterHintRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  cardFooterHintText: { fontSize: 10, color: colors.textMuted, fontWeight: '500' },

  scrollAccountCard: { width: 160, height: 96 },
  scrollAccountCardInner: { borderRadius: 20, padding: 14, height: '100%', justifyContent: 'space-between', elevation: 3, shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: isDark ? 0.35 : 0.08, shadowRadius: 8, overflow: 'hidden' },

  setupOptionCard: { borderWidth: 1.5, borderColor: colors.border, borderRadius: 16, padding: 16, marginBottom: 12, backgroundColor: colors.surface },
  setupOptionCardActive: { borderColor: colors.primary, backgroundColor: isDark ? colors.surfaceVariant : '#f5f3ff' },

  iouPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: colors.border, gap: 4, overflow: 'hidden' },
  iouPillText: { fontSize: 12, fontWeight: '700', color: colors.text, maxWidth: 110, flexShrink: 1 },
  iouPillAmount: { fontSize: 12, fontWeight: '900', flexShrink: 0 },

  emptyCard: { marginHorizontal: 12, marginTop: 12, borderRadius: 16, backgroundColor: colors.card, elevation: 1, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
  
  // Clean Full-Width Empty Account Card
  emptyAccountCard: {
    borderRadius: 20,
    padding: 20,
    alignItems: 'center',
    borderWidth: 1,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: isDark ? 0.3 : 0.06,
    shadowRadius: 6,
  },
  emptyAccountTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 4,
    textAlign: 'center',
  },
  emptyAccountSubtitle: {
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 16,
    paddingHorizontal: 8,
  },
  emptyAccountActionsRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  emptyAccountPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    gap: 6,
  },
  emptyAccountPrimaryBtnText: {
    color: colors.onPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  emptyAccountSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    gap: 5,
  },
  emptyAccountSecondaryBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },

  noDataText: { color: colors.textMuted, textAlign: 'center' },
  
  // Redesigned Ledger Header & Date Navigator
  ledgerHeaderBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, paddingHorizontal: 4 },
  ledgerSectionTitle: { fontSize: 13, fontWeight: '800', color: colors.text, textTransform: 'uppercase', letterSpacing: 0.5 },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 8,
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(98, 0, 238, 0.08)',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.18)' : 'rgba(98, 0, 238, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primary,
  },
  dateNavigatorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#e2e8f0',
    backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: isDark ? 0.35 : 0.06,
    shadowRadius: 4,
    flexShrink: 1,
  },
  dateLabelTrigger: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, gap: 5, flexShrink: 1 },
  dateLabelTriggerSolo: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.14)' : '#e2e8f0',
    backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: isDark ? 0.35 : 0.06,
    shadowRadius: 4,
    gap: 5,
    flexShrink: 1,
  },
  dateLabelText: { fontSize: 12, fontWeight: '800', color: colors.text, flexShrink: 1 },
  activeFilterDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.primary, marginLeft: 2 },

  // Search Bar & Filter Styles
  searchBarWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : '#e2e8f0',
    paddingHorizontal: 12,
    height: 44,
    marginBottom: 8,
    elevation: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: isDark ? 0.3 : 0.05,
    shadowRadius: 3,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchTextInput: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    color: colors.text,
    paddingVertical: 0,
    height: '100%',
  },
  searchClearBtn: {
    padding: 4,
    marginLeft: 4,
  },
  searchAllTimePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#e0e7ff',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(99, 102, 241, 0.4)' : '#c7d2fe',
  },
  searchAllTimePillText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.primary,
  },
  searchFeedbackBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: isDark ? 'rgba(99, 102, 241, 0.12)' : 'rgba(79, 70, 229, 0.06)',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(99, 102, 241, 0.25)' : 'rgba(79, 70, 229, 0.15)',
  },
  searchFeedbackText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: colors.primary,
    flex: 1,
  },
  searchFeedbackClearText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.primary,
    marginLeft: 8,
  },
  searchResetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(98, 0, 238, 0.08)',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(98, 0, 238, 0.2)',
  },
  searchResetButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },

  ledgerCard: { backgroundColor: colors.card, borderRadius: 18, elevation: 1, paddingVertical: 0, marginTop: 4, borderWidth: isDark ? 1 : 0, borderColor: colors.border, overflow: 'hidden' },
  txItem: { paddingVertical: 6, paddingHorizontal: 12 },
  txTitle: { fontSize: 14, fontWeight: '700', color: colors.text, marginBottom: 2 },
  aiLedgerBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 6,
    alignSelf: 'center',
  },
  aiLedgerBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  txDesc: { fontSize: 11, color: colors.textSecondary },
  transactionIconBox: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginRight: 10, alignSelf: 'center' },
  transactionAmount: { fontWeight: "900", fontSize: 14 },
  txBalanceSubtext: { fontSize: 11, color: colors.textSecondary, marginTop: 2, fontWeight: '500' },
  dateSeparatorHeader: { backgroundColor: isDark ? colors.surfaceVariant : '#f8f9fa', paddingVertical: 5, paddingHorizontal: 16, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  dateSeparatorHeaderFirst: { borderTopWidth: 0, borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  dateSeparatorText: { fontSize: 11, fontWeight: '700', color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.6 },
  showMoreButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface, borderBottomLeftRadius: 18, borderBottomRightRadius: 18 },
  showMoreText: { fontSize: 13, fontWeight: '600', color: colors.primary, marginRight: 4 },
  
  bottomPadding: { height: 90 },
  fab: { 
    position: "absolute", 
    margin: 16, 
    right: 0, 
    bottom: 0, 
    backgroundColor: colors.primary, 
    borderRadius: 16,
    elevation: 5,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: isDark ? 0.45 : 0.25,
    shadowRadius: 5,
  },

  // --- NATIVE MODAL STYLES ---
  modalBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
  centerModalContainer: { margin: 20, padding: 20, width: '90%', maxWidth: 460, maxHeight: '88%', alignSelf: 'center', backgroundColor: colors.surface, borderRadius: 20, elevation: 5, marginTop: 'auto', marginBottom: 'auto', borderWidth: isDark ? 1 : 0, borderColor: colors.border },
  bottomSheetContainer: { marginTop: 'auto', maxHeight: '90%', width: '100%', maxWidth: 560, alignSelf: 'center', backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, elevation: 5, borderTopWidth: isDark ? 1 : 0, borderColor: colors.border },
  modalHandleBar: { width: 40, height: 4, backgroundColor: colors.border, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  
  editLayoutHeader: { marginBottom: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  editRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
    borderRadius: 14,
    paddingHorizontal: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: isDark ? colors.border : '#e2e8f0',
  },
  dragHandle: { paddingRight: 12, paddingVertical: 4, justifyContent: 'center' },

  balanceModeContainer: { marginBottom: 16, backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc', padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  balanceModeTitle: { color: colors.textSecondary, fontWeight: 'bold', fontSize: 11, letterSpacing: 0.5, marginBottom: 8 },
  balanceModeRow: { flexDirection: 'row', gap: 6 },
  balanceModeBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 9, paddingHorizontal: 4, borderRadius: 10, backgroundColor: isDark ? colors.surfaceElevated : '#ffffff', borderWidth: 1, borderColor: colors.border, gap: 5 },
  balanceModeBtnActive: { backgroundColor: isDark ? '#6366f1' : colors.primary, borderColor: isDark ? '#818cf8' : colors.primary },
  balanceModeText: { fontSize: 11, fontWeight: '700', color: isDark ? colors.text : colors.textSecondary },
  balanceModeTextActive: { color: '#ffffff', fontWeight: 'bold' },
  balanceModeHint: { fontSize: 10, color: colors.textSecondary, marginTop: 8, fontStyle: 'italic', textAlign: 'center' },

  modalTitle: { color: colors.text, fontWeight: '900', marginBottom: 16, textAlign: 'center' },
  modalIconBg: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceVariant, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  
  filterChip: {
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : '#f8f7ff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.15)' : '#e0e7ff',
  },
  filterChipText: {
    color: isDark ? '#f3f4f6' : '#4f46e5',
    fontSize: 12,
    fontWeight: '700',
  },
  dashboardDateControlRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderRadius: 14, marginBottom: 10, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1, borderColor: colors.border, elevation: 1, alignSelf: 'center' },
  dashboardDateText: { fontWeight: 'bold', width: 150, textAlign: 'center', color: colors.text },
  dateControlRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 20, backgroundColor: colors.surfaceVariant, borderRadius: 12, alignSelf: 'center', paddingHorizontal: 8 },
  customDateRow: { flexDirection: 'row', marginBottom: 20, justifyContent: 'center' },

  txDetailRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  txDetailLabel: { color: colors.textSecondary, fontWeight: '500' },
  txDetailValue: { fontWeight: '700', color: colors.text },

  // --- FULL SCREEN MODAL STYLES ---
  fullScreenModalBackground: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.9)', justifyContent: 'center', alignItems: 'center' },
  fullScreenImage: { width: '100%', height: '80%' },
  closeModalArea: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  closeModalButton: { position: 'absolute', top: 40, right: 20, backgroundColor: 'rgba(255,255,255,0.2)' },

  // --- QUICK ACTIONS & UPI MODAL STYLES ---
  quickActionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 16,
    backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
    borderWidth: 1,
    borderColor: isDark ? colors.border : '#e2e8f0',
    marginBottom: 10,
  },
  quickActionIconBox: {
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  quickActionTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.text,
  },
  quickActionDesc: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  quickActionBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    marginLeft: 8,
  },
  quickActionBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  upiInputBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: isDark ? colors.border : '#d1d5db',
    backgroundColor: isDark ? colors.surfaceElevated : '#f9fafb',
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.text,
  },
  upiHandleChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#e0e7ff',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(129, 140, 248, 0.4)' : '#c7d2fe',
    marginRight: 6,
  },
  upiHandleChipText: {
    fontSize: 11,
    fontWeight: '700',
    color: isDark ? '#a5b4fc' : '#4338ca',
  },
  upiRecentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: isDark ? colors.surfaceElevated : '#f3f4f6',
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 8,
    gap: 5,
  },
  upiAmountInput: {
    fontSize: 26,
    fontWeight: '900',
    color: colors.text,
    letterSpacing: -0.5,
    paddingVertical: 4,
    flex: 1,
  },
  quickAmountBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: isDark ? colors.surfaceVariant : '#f3f4f6',
    borderWidth: 1,
    borderColor: colors.border,
    marginRight: 6,
  },
  quickAmountBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.text,
  },
  upiSubmitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: '#10b981',
    gap: 8,
    marginTop: 14,
    elevation: 2,
  },
  upiSubmitBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '800',
  },
  scanQrTopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: isDark ? 'rgba(16, 185, 129, 0.18)' : '#ecfdf5',
    borderWidth: 1.5,
    borderColor: isDark ? '#10b981' : '#34d399',
    gap: 8,
    marginBottom: 16,
  },
  scanQrTopBtnText: {
    color: isDark ? '#34d399' : '#059669',
    fontSize: 14,
    fontWeight: '800',
  },
  upiValidationBox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    gap: 5,
  },
  unverifiedCard: {
    position: 'absolute',
    left: 16,
    right: 16,
    borderRadius: 16,
    backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
    borderWidth: 1.5,
    borderColor: '#10b981',
    padding: 14,
    elevation: 8,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    zIndex: 999,
  }
});

const TransactionRow = React.memo(function TransactionRow({
  t,
  fromAcc,
  toAcc,
  category,
  balInfo,
  balanceDisplayMode,
  accountSystemMode,
  accountFilter = 'ALL',
  showDateSeparator,
  isFirstDateSeparator,
  dateSeparatorLabel,
  showDivider,
  onPress,
}: TransactionRowProps) {
  const { colors, isDark } = useAppTheme();
  const { formatAmount } = useCurrency();
  const styles = useMemo(() => createDashboardStyles(colors, isDark), [colors, isDark]);
  let catName = 'Uncategorized';
  let iconName = 'help-circle-outline';
  let iconColor = colors.textMuted;
  let bgColor = isDark ? colors.surfaceVariant : '#f8f8f8';

  const isIouTx = fromAcc?.type === 'IOU' || toAcc?.type === 'IOU';
  const isIouPaidForThem = t.type === 'TRANSFER' && toAcc?.type === 'IOU';
  const isIouTheyPaidForMe = (t.type === 'EXPENSE' || t.type === 'INCOME') && fromAcc?.type === 'IOU';

  if (isIouTheyPaidForMe) {
    iconName = 'handshake';
    iconColor = isDark ? '#fbbf24' : '#d97706';
    bgColor = isDark ? '#1e1b4b' : '#eef2ff';
    if (category) {
      catName = `${category.name} • ${fromAcc?.name || 'IOU'} paid`;
    } else {
      catName = `IOU • ${fromAcc?.name || 'Friend'} paid`;
    }
  } else if (isIouPaidForThem) {
    iconName = 'handshake';
    iconColor = isDark ? '#818cf8' : '#6366f1';
    bgColor = isDark ? '#1e1b4b' : '#eef2ff';
    if (category) {
      catName = `${category.name} • Lent to ${toAcc?.name || 'Friend'}`;
    } else {
      catName = `IOU • Lent to ${toAcc?.name || 'Friend'}`;
    }
  } else if (isIouTx) {
    iconName = 'handshake-outline';
    iconColor = isDark ? '#818cf8' : '#6366f1';
    bgColor = isDark ? '#1e1b4b' : '#eef2ff';
    catName = 'IOU Settlement';
  } else if (t.type === 'TRANSFER') {
    catName = 'Transfer';
    iconName = 'swap-horizontal';
    iconColor = colors.primary;
    bgColor = isDark ? colors.primaryLight : '#f0e6ff';
  } else if (category) {
    catName = category.name;
    iconName = category.icon || 'folder';
    iconColor = category.color || colors.primary;
    bgColor = category.color ? category.color + (isDark ? '25' : '15') : (isDark ? colors.surfaceVariant : '#f8f8f8');
  }

  let amountColor = colors.text;
  let amountPrefix = '';

  if (isIouPaidForThem) {
    amountColor = isDark ? '#818cf8' : '#6366f1';
    amountPrefix = '-';
  } else if (isIouTheyPaidForMe) {
    amountColor = isDark ? '#fbbf24' : '#d97706';
    amountPrefix = '-';
  } else if (t.type === 'EXPENSE') {
    amountColor = colors.error;
    amountPrefix = '-';
  } else if (t.type === 'INCOME') {
    amountColor = colors.success;
    amountPrefix = '+';
  } else {
    amountColor = colors.primary;
    amountPrefix = '';
  }

  const handlePress = useCallback(() => {
    onPress(t);
  }, [onPress, t]);

  return (
    <View key={t.id}>
      {showDateSeparator && (
        <View
          style={[
            styles.dateSeparatorHeader,
            isFirstDateSeparator && styles.dateSeparatorHeaderFirst,
          ]}
        >
          <Text style={styles.dateSeparatorText}>{dateSeparatorLabel}</Text>
        </View>
      )}
      <List.Item
        title={(titleProps) => (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text {...titleProps} style={styles.txTitle} numberOfLines={1}>
              {t.title}
            </Text>
            {t.is_ai_generated === 1 && (
              <View style={[styles.aiLedgerBadge, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                <Text style={[styles.aiLedgerBadgeText, { color: isDark ? '#c084fc' : '#7c3aed' }]}>✨ AI</Text>
              </View>
            )}
          </View>
        )}
        titleNumberOfLines={1}
        onPress={handlePress}
        titleStyle={styles.txTitle}
        description={catName}
        descriptionNumberOfLines={1}
        descriptionStyle={styles.txDesc}
        style={styles.txItem}
        left={() => (
          <OverlapAvatar
            category={category}
            isIou={isIouTx}
            iouType={isIouTheyPaidForMe ? 'THEY_PAID' : isIouPaidForThem ? 'I_PAID' : 'SETTLEMENT'}
            size="small"
            fallbackIcon={iconName}
            fallbackColor={iconColor}
            fallbackBgColor={bgColor}
          />
        )}
        right={() => (
          <View style={{ alignItems: 'flex-end', justifyContent: 'center', maxWidth: 130, flexShrink: 0 }}>
            <Text
              style={[
                styles.transactionAmount,
                { color: amountColor },
              ]}
            >
              {amountPrefix}{formatAmount(t.amount)}
            </Text>
            {balInfo !== undefined && (
              <Text style={styles.txBalanceSubtext} numberOfLines={1}>
                {t.affects_balance === 0 ? 'Balance unchanged' : formatRowBalanceSubtext(t, balInfo, balanceDisplayMode, accountSystemMode, formatAmount, accountFilter)}
              </Text>
            )}
          </View>
        )}
      />
      {showDivider && <Divider style={{ marginLeft: 56, backgroundColor: colors.divider }} />}
    </View>
  );
});

const IouPillItem = React.memo(function IouPillItem({
  iou,
  onPress,
  style,
}: {
  iou: Account;
  onPress: (iou: Account) => void;
  style?: any;
}) {
  const { colors, isDark } = useAppTheme();
  const { formatAmount } = useCurrency();
  const styles = useMemo(() => createDashboardStyles(colors, isDark), [colors, isDark]);
  const theyOweYou = iou.balance > 0;
  return (
    <TouchableOpacity
      style={[styles.iouPill, style]}
      activeOpacity={0.7}
      onPress={() => onPress(iou)}
    >
      <AppIcon3D name="iou" size="xsmall" />
      <Text style={[styles.iouPillText, { flex: 1, maxWidth: undefined }]} numberOfLines={1} ellipsizeMode="tail">
        {iou.name}
      </Text>
      <Text
        style={[
          styles.iouPillAmount,
          { color: theyOweYou ? colors.success : colors.error },
        ]}
        numberOfLines={1}
      >
        {theyOweYou ? '+' : ''}{formatAmount(iou.balance)}
      </Text>
    </TouchableOpacity>
  );
});

export default function DashboardScreen() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const localParams = useLocalSearchParams<{ _refresh?: string; openScanner?: string }>();
  const { colors, isDark } = useAppTheme();
  const { formatAmount, formatCompact, currencySymbol } = useCurrency();
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const styles = useMemo(() => createDashboardStyles(colors, isDark), [colors, isDark]);
  const [isLoading, setIsLoading] = useState(true);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [balanceAdjustments, setBalanceAdjustments] = useState<BalanceAdjustment[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [pendingApprovals, setPendingApprovals] = useState<PendingApproval[]>([]);
  const [snoozeModalVisible, setSnoozeModalVisible] = useState(false);
  const [snoozeTarget, setSnoozeTarget] = useState<SnoozeTargetPayment | null>(null);

  const [layout, setLayout] = useState<WidgetConfig[]>(DEFAULT_LAYOUT);
  const [isEditingLayout, setIsEditingLayout] = useState(false);
  const [balanceDisplayMode, setBalanceDisplayMode] = useState<BalanceDisplayMode>('ACCOUNT');
  const [accountSystemMode, setAccountSystemMode] = useState<AccountSystemMode>('MULTIPLE');
  const [multipleAccountDisplay, setMultipleAccountDisplay] = useState<MultipleAccountDisplay>('COMBINED_TYPE');
  const [isAccountSetupModalVisible, setIsAccountSetupModalVisible] = useState(false);
  const [selectedDetailAccount, setSelectedDetailAccount] = useState<Account | null>(null);
  const [isSingleAccountModalVisible, setIsSingleAccountModalVisible] = useState(false);
  const [isAccountsViewMenuVisible, setIsAccountsViewMenuVisible] = useState(false);
  const [showNotificationPrompt, setShowNotificationPrompt] = useState(false);

  // Setup Onboarding State
  const [setupSelectedMode, setSetupSelectedMode] = useState<AccountSystemMode>('SINGLE');
  const [setupMultipleType, setSetupMultipleType] = useState<'TWO_BANKS' | 'BANK_AND_CASH' | 'CUSTOM'>('TWO_BANKS');
  const [setupMultipleDisplay, setSetupMultipleDisplay] = useState<MultipleAccountDisplay>('COMBINED_TYPE');
  const [setupBank1Name, setSetupBank1Name] = useState('Primary Bank');
  const [setupBank2Name, setSetupBank2Name] = useState('Secondary Bank');
  const [isSavingSetup, setIsSavingSetup] = useState(false);

  const [isFilterModalVisible, setIsFilterModalVisible] = useState(false);
  const [accountFilter, setAccountFilter] = useState<AccountFilter>("ALL");
  
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("MONTH");
  const [selectedDate, setSelectedDate] = useState(new Date()); 
  
  const [customStart, setCustomStart] = useState(new Date());
  const [customEnd, setCustomEnd] = useState(new Date());
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);

  const [refreshing, setRefreshing] = useState(false);
  const [balanceBreakdownType, setBalanceBreakdownType] = useState<'BANK' | 'CASH' | 'CREDIT' | null>(null);

  const [isTxDialogVisible, setIsTxDialogVisible] = useState(false);
  const [animatingTx, setAnimatingTx] = useState<Transaction | null>(null); 
  const [isFullScreenImageVisible, setIsFullScreenImageVisible] = useState(false);

  // --- IOU Modal States ---
  const [selectedIouAccount, setSelectedIouAccount] = useState<Account | null>(null);
  const [iouTransactions, setIouTransactions] = useState<Transaction[]>([]);
  const [isIouModalVisible, setIsIouModalVisible] = useState(false);
  const [isIouLoading, setIsIouLoading] = useState(false);

  // --- Quick Actions & UPI Modal States ---
  const [isQuickActionsVisible, setIsQuickActionsVisible] = useState(false);
  const [isUpiModalVisible, setIsUpiModalVisible] = useState(false);
  const [upiPayeeId, setUpiPayeeId] = useState('');
  const [upiPayeeName, setUpiPayeeName] = useState('');
  const [upiAmount, setUpiAmount] = useState('');
  const [upiNote, setUpiNote] = useState('');
  const [quickUpiAmountKey, setQuickUpiAmountKey] = useState(0);
  const [quickUpiHandleKey, setQuickUpiHandleKey] = useState(0);
  const [upiSelectedAccountId, setUpiSelectedAccountId] = useState<number | null>(null);
  const [upiSelectedCategoryId, setUpiSelectedCategoryId] = useState<number | null>(null);
  const [isProcessingUpi, setIsProcessingUpi] = useState(false);
  const [recentUpiPayeesList, setRecentUpiPayeesList] = useState<RecentUpiPayee[]>([]);
  const [scannedQrData, setScannedQrData] = useState<ParsedUpiData | null>(null);
  const [isQrScannerVisible, setIsQrScannerVisible] = useState(false);
  const [unverifiedTx, setUnverifiedTx] = useState<{ id: number; amount: number; payee: string } | null>(null);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingUpiPayment | null>(null);

  // --- Performance: Windowing & O(1) Maps ---
  const [prevFilterKey, setPrevFilterKey] = useState('');
  const [visibleTxLimit, setVisibleTxLimit] = useState(35);
  const [searchQuery, setSearchQuery] = useState('');
  const searchInputRef = useRef<TextInput>(null);

  const handleSearchChange = useCallback((text: string) => {
    setSearchQuery(text);
    setVisibleTxLimit(35);
  }, []);

  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
    setVisibleTxLimit(35);
  }, []);

  const currentFilterKey = `${timeFilter}_${accountFilter}_${selectedDate.getTime()}`;
  if (prevFilterKey !== currentFilterKey) {
    setPrevFilterKey(currentFilterKey);
    setVisibleTxLimit(35);
  }

  const accountsMap = useMemo(() => {
    const map = new Map<number, Account>();
    accounts.forEach(a => map.set(a.id, a));
    return map;
  }, [accounts]);

  const categoriesMap = useMemo(() => {
    const map = new Map<number, Category>();
    categories.forEach(c => map.set(c.id, c));
    return map;
  }, [categories]);

  const backPressCountRef = useRef(0);
  
  const isMounted = useRef(true);
  const timeoutRefs = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
      isMounted.current = true;
      return () => {
          isMounted.current = false;
          timeoutRefs.current.forEach(clearTimeout);
      };
  }, []);

  useEffect(() => {
    const checkPendingPayment = async () => {
      try {
        const pending = await getPendingUpiPayment();
        if (pending && isMounted.current) {
          setPendingConfirmation(pending);
        }
      } catch {}
    };

    const subscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        checkPendingPayment();
      }
    });

    checkPendingPayment();

    return () => {
      subscription.remove();
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => {
        if (backPressCountRef.current === 1) {
          BackHandler.exitApp();
          return true;
        }
        backPressCountRef.current = 1;
        if (Platform.OS === 'android') ToastAndroid.show(t('dashboard.pressBackToExit'), ToastAndroid.SHORT);
        
        const resetBackPress = setTimeout(() => { 
            if (isMounted.current) backPressCountRef.current = 0; 
        }, 2000);
        timeoutRefs.current.push(resetBackPress);
        
        return true; 
      };
      const subscription = BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => subscription.remove();
    }, [])
  );

  useEffect(() => {
      if (timeFilter !== 'CUSTOM' && isMounted.current) setSelectedDate(new Date());
  }, [timeFilter]);

  useEffect(() => {
      const loadLayout = async () => {
          try {
              const [savedLayout, savedMode, savedAccMode, savedMultiDisplay] = await Promise.all([
                  AsyncStorage.getItem('@dashboard_layout'),
                  AsyncStorage.getItem('@transaction_balance_mode'),
                  AsyncStorage.getItem('@account_system_mode'),
                  AsyncStorage.getItem('@multiple_account_display'),
              ]);
              if (savedMode && (savedMode === 'ACCOUNT' || savedMode === 'TOTAL' || savedMode === 'TYPE_TOTAL')) {
                  if (isMounted.current) setBalanceDisplayMode(savedMode as BalanceDisplayMode);
              }
              if (savedAccMode && (savedAccMode === 'SINGLE' || savedAccMode === 'MULTIPLE')) {
                  if (isMounted.current) setAccountSystemMode(savedAccMode as AccountSystemMode);
              } else {
                  if (isMounted.current) setIsAccountSetupModalVisible(true);
              }
              if (savedMultiDisplay && (savedMultiDisplay === 'COMBINED_TYPE' || savedMultiDisplay === 'SEPARATE')) {
                  if (isMounted.current) setMultipleAccountDisplay(savedMultiDisplay as MultipleAccountDisplay);
              }
              if (savedLayout && isMounted.current) {
                  const filtered = JSON.parse(savedLayout).filter((w: any) => w.id !== 'CHART' && w.id !== 'PENDING' && w.id !== 'ACTIONS');
                  setLayout(filtered);
              }
          } catch (e) {
              if (isMounted.current) console.error("Failed to load layout", e);
          }
      };
      loadLayout();
  }, []);

  useEffect(() => {
      AsyncStorage.setItem('@dashboard_layout', JSON.stringify(layout));
  }, [layout]);

  const handleBalanceDisplayModeChange = async (mode: BalanceDisplayMode) => {
      setBalanceDisplayMode(mode);
      try {
          await AsyncStorage.setItem('@transaction_balance_mode', mode);
      } catch (e) {
          // ignore
      }
  };

  const handleAccountSystemModeChange = async (mode: AccountSystemMode) => {
      setAccountSystemMode(mode);
      try {
          await AsyncStorage.setItem('@account_system_mode', mode);
      } catch (e) {
          console.error("Failed to save account system mode", e);
      }
  };

  const handleMultipleAccountDisplayChange = async (display: MultipleAccountDisplay) => {
      setMultipleAccountDisplay(display);
      try {
          await AsyncStorage.setItem('@multiple_account_display', display);
      } catch (e) {
          console.error("Failed to save multiple account display", e);
      }
  };

  const handleConfirmAccountSetup = async () => {
      setIsSavingSetup(true);
      try {
          await AsyncStorage.setItem('@account_system_mode', setupSelectedMode);
          setAccountSystemMode(setupSelectedMode);
          if (setupSelectedMode === 'MULTIPLE') {
              await AsyncStorage.setItem('@multiple_account_display', setupMultipleDisplay);
              setMultipleAccountDisplay(setupMultipleDisplay);
          }

          const existingReal = accounts.filter(a => a.type !== 'IOU');
          if (existingReal.length === 0) {
              if (setupSelectedMode === 'SINGLE') {
                  await addAccount('Personal Account', 'BANK', 0);
              } else if (setupSelectedMode === 'MULTIPLE') {
                  if (setupMultipleType === 'TWO_BANKS') {
                      await addAccount(setupBank1Name.trim() || 'Primary Bank', 'BANK', 0);
                      await addAccount(setupBank2Name.trim() || 'Secondary Bank', 'BANK', 0);
                  } else if (setupMultipleType === 'BANK_AND_CASH') {
                      await addAccount(setupBank1Name.trim() || 'Bank Account', 'BANK', 0);
                      await addAccount('Cash', 'CASH', 0);
                  } else {
                      await addAccount('Primary Bank', 'BANK', 0);
                  }
              }
          }

          setIsAccountSetupModalVisible(false);
          await loadDashboardData();
      } catch (e) {
          console.error("Failed to confirm account setup:", e);
          Alert.alert("Error", "Could not save your preferences. Please try again.");
      } finally {
          setIsSavingSetup(false);
      }
  };

  const shiftPeriod = useCallback((direction: number) => {
      setSelectedDate(prev => {
          const newDate = new Date(prev);
          if (timeFilter === 'DAY') newDate.setDate(newDate.getDate() + direction);
          else if (timeFilter === 'WEEK') newDate.setDate(newDate.getDate() + (direction * 7));
          else if (timeFilter === 'MONTH') {
              newDate.setDate(1);
              newDate.setMonth(newDate.getMonth() + direction);
          }
          return newDate;
      });
  }, [timeFilter]);

  const formatDate = useCallback((dateString: string) => {
    return formatTxDate(dateString);
  }, []);

  const formatDateTime = useCallback((dateString: string) => {
    return formatTxDateTime(dateString);
  }, []);

  const getDateSeparatorLabel = useCallback((dateString: string) => {
    return getTxDateSeparatorLabel(dateString);
  }, []);

  const checkNotificationPrompt = useCallback(async () => {
    try {
      const isSuppressed = await isNotificationWarningDisabled();
      if (isSuppressed) {
        if (isMounted.current) setShowNotificationPrompt(false);
        return;
      }
      const { status } = await Notifications.getPermissionsAsync();
      if (status !== 'granted') {
        if (isMounted.current) setShowNotificationPrompt(true);
      } else {
        if (isMounted.current) setShowNotificationPrompt(false);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        checkNotificationPrompt();
      }
    });
    return () => {
      sub.remove();
    };
  }, [checkNotificationPrompt]);

  const handleEnableNotifications = useCallback(async () => {
    try {
      const perm = await Notifications.getPermissionsAsync();
      let status = perm.status;
      if (status !== 'granted') {
        const req = await Notifications.requestPermissionsAsync();
        status = req.status;
      }
      if (status === 'granted') {
        await setBudgetAlertsEnabled(true);
        await Promise.all([
          syncScheduledPaymentNotifications().catch(() => {}),
          scheduleMonthlySalaryReminder(true).catch(() => {}),
        ]);
        if (isMounted.current) setShowNotificationPrompt(false);
        Alert.alert("Notifications Turned On! 🔔", "You'll now receive timely budget limit alerts and payment reminders.");
      } else {
        Alert.alert(
          "Enable Notifications",
          "Notifications are currently disabled for CleverCash in system settings. Tap 'Open Settings' to allow notifications with one tap.",
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Open Settings",
              onPress: () => {
                Linking.openSettings().catch(() => {});
              }
            }
          ]
        );
      }
    } catch {
      // ignore
    }
  }, []);

  const handleDismissPromptForever = useCallback(async () => {
    await setNotificationWarningDisabled(true);
    if (isMounted.current) setShowNotificationPrompt(false);
  }, []);

  const handleClosePrompt = useCallback(() => {
    setShowNotificationPrompt(false);
  }, []);

  const loadDashboardData = useCallback(async () => {
    try {
        await Promise.all([
            processScheduledPayments(),
            loadStoredTimezone(),
            checkNotificationPrompt(),
        ]);
        if (!isMounted.current) return;
        
        const [fetchedPending, fetchedAccounts, fetchedTransactions, fetchedAdjustments, fetchedCategories, savedOrder] = await Promise.all([
            getPendingApprovals(), getAccounts(), getAllTransactions(), getBalanceAdjustments(), getCategories(), AsyncStorage.getItem('@account_order')
        ]);
        
        let orderedAccounts = fetchedAccounts;
        if (savedOrder) {
            try {
                const orderedIds: number[] = JSON.parse(savedOrder);
                orderedAccounts = [...fetchedAccounts].sort((a, b) => {
                    const indexA = orderedIds.indexOf(a.id);
                    const indexB = orderedIds.indexOf(b.id);
                    if (indexA === -1) return 1;
                    if (indexB === -1) return -1;
                    return indexA - indexB;
                });
            } catch (e) {}
        }

        if (isMounted.current) {
            setPendingApprovals(fetchedPending);
            setAccounts(orderedAccounts);
            setTransactions(fetchedTransactions);
            setBalanceAdjustments(fetchedAdjustments);
            setCategories(fetchedCategories);

            if (fetchedTransactions.length > 0 && timeFilter === 'MONTH') {
                const now = new Date();
                const currentMonthTxs = fetchedTransactions.filter(t => {
                    const d = parseTxDate(t.date);
                    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
                });
                if (currentMonthTxs.length === 0) {
                    let latest = parseTxDate(fetchedTransactions[0].date);
                    fetchedTransactions.forEach(t => {
                        const d = parseTxDate(t.date);
                        if (d > latest) latest = d;
                    });
                    setSelectedDate(new Date(latest.getFullYear(), latest.getMonth(), 1));
                }
            }
        }
    } catch (error) {
        if (isMounted.current) console.error("Dashboard Load Error:", error);
    } finally {
        if (isMounted.current) setIsLoading(false);
    }
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadDashboardData();
    if (isMounted.current) setRefreshing(false);
  }, [loadDashboardData]);

  useFocusEffect(
    useCallback(() => {
      if (isMounted.current) {
          Promise.all([
              AsyncStorage.getItem('@transaction_balance_mode'),
              AsyncStorage.getItem('@account_system_mode'),
              AsyncStorage.getItem('@multiple_account_display')
          ]).then(([savedMode, savedAccMode, savedMultiDisplay]) => {
              if (isMounted.current && savedMode && (savedMode === 'ACCOUNT' || savedMode === 'TOTAL' || savedMode === 'TYPE_TOTAL')) {
                  setBalanceDisplayMode(savedMode as BalanceDisplayMode);
              }
              if (isMounted.current && savedAccMode && (savedAccMode === 'SINGLE' || savedAccMode === 'MULTIPLE')) {
                  setAccountSystemMode(savedAccMode as AccountSystemMode);
              }
              if (isMounted.current && savedMultiDisplay && (savedMultiDisplay === 'COMBINED_TYPE' || savedMultiDisplay === 'SEPARATE')) {
                  setMultipleAccountDisplay(savedMultiDisplay as MultipleAccountDisplay);
              }
          }).catch(() => {});
          if (timeFilter !== 'CUSTOM') {
              setSelectedDate(new Date()); 
          }
          loadDashboardData();
          getPendingUpiPayment().then(pending => {
              if (pending && isMounted.current) {
                  setPendingConfirmation(pending);
              }
          }).catch(() => {});
      }
    }, [loadDashboardData, timeFilter])
  );

  useLedgerRefresh(['accounts', 'transactions', 'categories', 'schedules'], (emitted) => {
      if (isMounted.current && (isFocused || emitted.includes('all'))) {
          loadDashboardData();
      }
  });

  const handleOpenScanner = useCallback(() => {
    setIsQuickActionsVisible(false);
    setIsUpiModalVisible(false);
    setIsQrScannerVisible(true);
  }, []);

  // Handle direct openScanner request from navbar header or homescreen shortcuts
  useEffect(() => {
    if (localParams._refresh) {
      loadDashboardData();
      router.setParams({ _refresh: '' });
    }
  }, [localParams._refresh, loadDashboardData, router]);

  useEffect(() => {
    if (localParams.openScanner) {
      const timer = setTimeout(() => {
        handleOpenScanner();
        router.setParams({ openScanner: '' });
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [localParams.openScanner, handleOpenScanner, router]);

  const handleQrScanSuccess = useCallback((data: ParsedUpiData) => {
    setQuickUpiHandleKey(k => k + 1);
    setQuickUpiAmountKey(k => k + 1);
    setScannedQrData(data);
    if (data.upiId) {
      setUpiPayeeId(data.upiId);
    }
    if (data.name) {
      setUpiPayeeName(data.name);
    }
    if (data.amount && !isNaN(data.amount) && data.amount > 0) {
      setUpiAmount(String(data.amount));
    }
    if (data.note) {
      setUpiNote(data.note);
    }

    // Auto-select active account if not selected
    if (!upiSelectedAccountId) {
      const nonIouAccounts = accounts.filter(a => a.type !== 'IOU');
      const defaultAcc = nonIouAccounts.find(a => a.type === 'BANK') || nonIouAccounts[0];
      if (defaultAcc) setUpiSelectedAccountId(defaultAcc.id);
    }
    if (!upiSelectedCategoryId && categories.length > 0) {
      setUpiSelectedCategoryId(categories[0].id);
    }

    setIsQrScannerVisible(false);
    setIsUpiModalVisible(true);
  }, [accounts, categories, upiSelectedAccountId, upiSelectedCategoryId]);

  const handleOpenUpiModal = useCallback(async () => {
    setIsQuickActionsVisible(false);
    setScannedQrData(null);
    setQuickUpiHandleKey(k => k + 1);
    setQuickUpiAmountKey(k => k + 1);
    // Find active bank or cash account (excluding IOU)
    const nonIouAccounts = accounts.filter(a => a.type !== 'IOU');
    const defaultAcc = nonIouAccounts.find(a => a.type === 'BANK') || nonIouAccounts[0];
    if (defaultAcc) {
      setUpiSelectedAccountId(defaultAcc.id);
    }
    // Find first category
    if (categories.length > 0) {
      setUpiSelectedCategoryId(categories[0].id);
    }
    try {
      const payees = await getRecentUpiPayees();
      setRecentUpiPayeesList(payees);
    } catch {
      // ignore
    }
    setIsUpiModalVisible(true);
  }, [accounts, categories]);

  const handleUpiPayeeTextChange = useCallback((text: string) => {
    setUpiPayeeId(text);
    setScannedQrData(prev => (
      prev && prev.upiId.trim().toLowerCase() === text.trim().toLowerCase() ? prev : null
    ));
  }, []);

  const handleApplyUpiHandle = useCallback((handle: string) => {
    setScannedQrData(null);
    setQuickUpiHandleKey(k => k + 1);
    setUpiPayeeId(prev => {
      const clean = prev.trim();
      if (!clean) return handle;
      if (clean.includes('@')) {
        const base = clean.split('@')[0];
        return `${base}${handle}`;
      }
      return `${clean}${handle}`;
    });
  }, []);

  const handleSelectRecentPayee = useCallback((payee: RecentUpiPayee) => {
    setScannedQrData(null);
    setQuickUpiHandleKey(k => k + 1);
    setUpiPayeeId(payee.upiId);
    if (payee.name) {
      setUpiPayeeName(payee.name);
    }
  }, []);

  const handleAddQuickAmount = useCallback((delta: number) => {
    setQuickUpiAmountKey(k => k + 1);
    setUpiAmount(prev => {
      const current = parseFloat(prev) || 0;
      return String(current + delta);
    });
  }, []);

  const launchAndHandleUpiPayment = useCallback(async (targetApp: UpiAppId, omitAmount: boolean = false) => {
    const numAmount = parseFloat(upiAmount);
    const cleanUpi = upiPayeeId.trim();
    const hasUpiId = cleanUpi.length > 0;
    const selectedAcc = accounts.find(a => a.id === upiSelectedAccountId);
    const selectedCat = categories.find(c => c.id === upiSelectedCategoryId);
    const cleanName = upiPayeeName.trim() || (hasUpiId ? cleanUpi.split('@')[0] : 'UPI Payment');
    const cleanNote = upiNote.trim() || 'CleverCash Payment';

    const paymentSnapshot: PendingUpiPayment = {
      amount: numAmount,
      accountId: upiSelectedAccountId!,
      accountName: selectedAcc?.name || 'Bank',
      categoryId: upiSelectedCategoryId,
      categoryName: selectedCat?.name || 'Expense',
      payeeName: cleanName,
      upiId: cleanUpi,
      note: cleanNote,
      timestamp: Date.now()
    };

    // 1. Save to pending confirmation in AsyncStorage (DO NOT insert into SQLite yet!)
    await savePendingUpiPayment(paymentSnapshot);

    if (hasUpiId) {
      await saveRecentUpiPayee(cleanUpi, cleanName);
    }

    const activeQr = scannedQrData;

    // 2. Close & reset modal
    setIsUpiModalVisible(false);
    setScannedQrData(null);
    setUpiPayeeId('');
    setUpiPayeeName('');
    setUpiAmount('');
    setUpiNote('');

    // 3. Launch UPI payment intent or app
    if (hasUpiId) {
      const res = await executeUpiPayment({
        upiId: cleanUpi,
        name: cleanName,
        amount: numAmount,
        note: cleanNote,
        targetApp,
        omitAmount,
        scannedQr: activeQr,
      });

      if (!res.launched) {
        Alert.alert(
          'Cannot Open UPI',
          'No UPI app could process this link. You can still confirm and record this transaction if paid outside.',
          [
            { text: 'Cancel', style: 'cancel', onPress: () => clearPendingUpiPayment() },
            {
              text: 'Record in Ledger',
              style: 'default',
              onPress: async () => {
                const pending = await getPendingUpiPayment();
                if (pending) setPendingConfirmation(pending);
              }
            }
          ]
        );
        return;
      }

      if (res.status === 'FAILURE') {
        await clearPendingUpiPayment();
        if (isMounted.current) setPendingConfirmation(null);
        await handleUpiFailureRecovery({
          upiId: cleanUpi,
          payeeName: cleanName,
          amount: numAmount,
          note: cleanNote,
          targetApp,
          onBeforeRetryWithoutAmount: async () => {
            await savePendingUpiPayment({ ...paymentSnapshot, timestamp: Date.now() });
          },
        });
        return;
      }

      if (res.signedAmountNotPrefilled && Platform.OS === 'android') {
        ToastAndroid.show(`Verified merchant QR opened — confirm ₹${numAmount} in UPI app.`, ToastAndroid.LONG);
      } else if (Platform.OS === 'android') {
        ToastAndroid.show('Opening UPI app... Confirm payment when you return.', ToastAndroid.SHORT);
      }
    } else {
      const opened = await launchUpiAppDirect(targetApp);
      if (!opened) {
        Alert.alert(
          'UPI App Not Found',
          'Could not find that UPI app installed on this device.'
        );
      } else if (Platform.OS === 'android') {
        ToastAndroid.show('Opening UPI app... Confirm payment when you return.', ToastAndroid.SHORT);
      }
    }
  }, [upiAmount, upiSelectedAccountId, upiPayeeId, upiPayeeName, upiNote, upiSelectedCategoryId, accounts, categories, scannedQrData]);

  const handleExecuteUpiPayment = useCallback(async () => {
    const numAmount = parseFloat(upiAmount);
    if (isNaN(numAmount) || numAmount <= 0) {
      Alert.alert(t('common.error') || 'Error', t('dashboard.invalidAmount') || 'Please enter an amount greater than 0');
      return;
    }
    if (!upiSelectedAccountId) {
      Alert.alert(t('common.error') || 'Error', t('dashboard.noAccountSelected') || 'Please select an account to pay from');
      return;
    }

    const cleanUpi = upiPayeeId.trim();
    if (cleanUpi.length > 0) {
      const status = getUpiValidationStatus(cleanUpi);
      if (status === 'missing_handle') {
        Alert.alert(
          'Missing Bank Handle',
          `Your UPI ID seems to be missing a bank handle. Please tap one of the shortcuts below (such as ${cleanUpi}@okhdfcbank or ${cleanUpi}@paytm).`
        );
        return;
      }
    }

    setIsProcessingUpi(true);
    try {
      await launchAndHandleUpiPayment('generic');
    } catch (e: any) {
      Alert.alert('Payment Error', e.message || 'Failed to process payment');
    } finally {
      if (isMounted.current) setIsProcessingUpi(false);
    }
  }, [upiAmount, upiSelectedAccountId, upiPayeeId, t, launchAndHandleUpiPayment]);

  const handleLaunchDirectUpiApp = useCallback(async (appId: UpiAppId) => {
    const numAmount = parseFloat(upiAmount);
    const hasAmountAndAccount = !isNaN(numAmount) && numAmount > 0 && upiSelectedAccountId;

    if (hasAmountAndAccount) {
      const cleanUpi = upiPayeeId.trim();
      if (cleanUpi.length > 0 && getUpiValidationStatus(cleanUpi) === 'missing_handle') {
        Alert.alert(
          'Missing Bank Handle',
          `Your UPI ID seems to be missing a bank handle. Please tap one of the shortcuts below (such as ${cleanUpi}@okhdfcbank or ${cleanUpi}@paytm).`
        );
        return;
      }
      await launchAndHandleUpiPayment(appId);
    } else {
      const opened = await launchUpiAppDirect(appId);
      if (!opened) {
        Alert.alert('App Not Installed', 'Could not find that UPI app installed on this device.');
      }
    }
  }, [upiAmount, upiSelectedAccountId, upiPayeeId, launchAndHandleUpiPayment]);

  const handleRetryPendingWithoutAmount = useCallback(async () => {
    const retryUpi = pendingConfirmation?.upiId?.trim();
    if (!pendingConfirmation || !retryUpi) return;
    const pending = { ...pendingConfirmation };
    try {
      await Clipboard.setStringAsync(retryUpi);
    } catch {
      // Ignore
    }
    await savePendingUpiPayment({ ...pending, timestamp: Date.now() });
    setPendingConfirmation(null);
    if (Platform.OS === 'android') {
      ToastAndroid.show(`UPI ID copied — enter ₹${pending.amount} inside UPI app.`, ToastAndroid.SHORT);
    }
    await executeUpiPayment({
      upiId: retryUpi,
      name: pending.payeeName,
      amount: 0,
      note: pending.note,
      omitAmount: true,
    });
  }, [pendingConfirmation]);

  const handleConfirmAndSavePendingPayment = useCallback(async () => {
    if (!pendingConfirmation) return;
    try {
      const txTitle = pendingConfirmation.payeeName;
      const txNotes = pendingConfirmation.upiId 
        ? (pendingConfirmation.note ? `UPI: ${pendingConfirmation.note} (${pendingConfirmation.upiId})` : `UPI to ${pendingConfirmation.upiId}`)
        : (pendingConfirmation.note ? `UPI: ${pendingConfirmation.note}` : 'UPI Payment');

      await addTransaction(
        pendingConfirmation.amount,
        'EXPENSE',
        pendingConfirmation.accountId,
        txTitle,
        pendingConfirmation.categoryId,
        txNotes,
        null,
        new Date().toISOString()
      );

      await clearPendingUpiPayment();
      setPendingConfirmation(null);
      await loadDashboardData();

      if (Platform.OS === 'android') {
        ToastAndroid.show(t('dashboard.paymentConfirmedToast') || `₹${pendingConfirmation.amount} added to ledger!`, ToastAndroid.SHORT);
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to save transaction');
    }
  }, [pendingConfirmation, t, loadDashboardData]);

  const handleDiscardPendingPayment = useCallback(async () => {
    await clearPendingUpiPayment();
    setPendingConfirmation(null);
    if (Platform.OS === 'android') {
      ToastAndroid.show(t('dashboard.paymentDiscardedToast') || 'Payment discarded. Ledger remains unchanged.', ToastAndroid.SHORT);
    }
  }, [t]);

  const handleEditPendingPayment = useCallback(async () => {
    if (!pendingConfirmation) return;
    const payment = { ...pendingConfirmation };
    await clearPendingUpiPayment();
    setPendingConfirmation(null);

    setQuickUpiHandleKey(k => k + 1);
    setQuickUpiAmountKey(k => k + 1);
    setUpiAmount(String(payment.amount));
    setUpiSelectedAccountId(payment.accountId);
    if (payment.categoryId) setUpiSelectedCategoryId(payment.categoryId);
    setUpiPayeeName(payment.payeeName);
    if (payment.upiId) setUpiPayeeId(payment.upiId);
    if (payment.note) setUpiNote(payment.note);

    setIsUpiModalVisible(true);
  }, [pendingConfirmation]);

  const handleUndoUnverifiedTx = useCallback(async () => {
    if (!unverifiedTx) return;
    try {
      await deleteTransaction(unverifiedTx.id);
      setUnverifiedTx(null);
      await loadDashboardData();
      if (Platform.OS === 'android') {
        ToastAndroid.show('Expense deleted from ledger', ToastAndroid.SHORT);
      }
    } catch {
      // ignore
    }
  }, [unverifiedTx, loadDashboardData]);

  const handleConfirmUnverifiedTx = useCallback(() => {
    setUnverifiedTx(null);
  }, []);

  const handleApprove = async (id: number) => {
      try {
          await approvePendingPayment(id);
          await cancelNotificationsForPending(id);
          await syncScheduledPaymentNotifications().catch(() => {});
          if (isMounted.current) await loadDashboardData();
      } catch (error) {
          if (isMounted.current) Alert.alert("Error", "Could not approve payment.");
      }
  };

  const handleReject = async (id: number) => {
      Alert.alert("Skip Payment", "Are you sure you want to skip?", [
          { text: "Cancel", style: "cancel" },
          { text: "Skip", style: "destructive", onPress: async () => {
              try {
                  await rejectPendingPayment(id);
                  await cancelNotificationsForPending(id);
                  await syncScheduledPaymentNotifications().catch(() => {});
                  if (isMounted.current) await loadDashboardData();
              } catch (error) {
                  if (isMounted.current) Alert.alert("Error", "Could not reject payment.");
              }
          }}
      ]);
  };

  const handleOpenSnooze = (pending: PendingApproval) => {
      setSnoozeTarget({
          id: pending.id,
          title: pending.title,
          amount: pending.amount,
          dueDate: pending.due_date,
          scheduleId: pending.schedule_id,
          accountId: pending.account_id,
          categoryId: pending.category_id,
          type: pending.type,
      });
      setSnoozeModalVisible(true);
  };

  const handleConfirmSnooze = async (newDate: Date) => {
      if (!snoozeTarget) return;
      try {
          await snoozePendingApproval(snoozeTarget.id, newDate.toISOString());
          await scheduleCustomDelayNotification(
              snoozeTarget.title,
              snoozeTarget.amount,
              newDate,
              {
                  pendingId: snoozeTarget.id,
                  scheduleId: snoozeTarget.scheduleId,
                  accountId: snoozeTarget.accountId,
                  categoryId: snoozeTarget.categoryId,
                  paymentType: snoozeTarget.type,
              }
          );
          if (isMounted.current) {
              await loadDashboardData();
              Alert.alert(
                  "Reminder Delayed ⏰",
                  `Payment reminder for "${snoozeTarget.title}" was delayed to ${newDate.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`
              );
          }
      } catch (err) {
          if (isMounted.current) Alert.alert("Error", "Could not delay payment reminder.");
      }
  };

  const realAccounts = useMemo(() => {
      return accounts.filter(a => a.type !== 'IOU');
  }, [accounts]);

  const totalPersonalBalance = useMemo(() => {
      return realAccounts.reduce((sum, a) => sum + a.balance, 0);
  }, [realAccounts]);

  const { cashBalance, bankBalance, iouAccounts, creditBalance, totalYouOwe, totalTheyOwe } = useMemo(() => {
      let cash = 0, bank = 0, credit = 0, youOwe = 0, theyOwe = 0;
      const ious: Account[] = [];
      
      accounts.forEach(a => {
          if (a.type === 'CASH') cash += a.balance;
          else if (a.type === 'BANK') bank += a.balance;
          else if (a.type === 'CREDIT') credit += a.balance;
          else if (a.type === 'IOU') {
              if (a.balance !== 0) ious.push(a);
              if (a.balance < 0) youOwe += Math.abs(a.balance);
              if (a.balance > 0) theyOwe += a.balance;
          }
      });
      // Sort by highest amount (+ or -) descending
      ious.sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
      return { cashBalance: cash, bankBalance: bank, iouAccounts: ious, creditBalance: credit, totalYouOwe: youOwe, totalTheyOwe: theyOwe };
  }, [accounts]);

  const { minDate, maxDate } = useMemo(() => {
      const now = new Date();
      if (transactions.length === 0) return { minDate: now, maxDate: now };

      let earliest = parseTxDate(transactions[0].date);
      let latest = parseTxDate(transactions[0].date);

      transactions.forEach(t => {
          const d = parseTxDate(t.date);
          if (d < earliest) earliest = d;
          if (d > latest) latest = d;
      });

      if (latest < now) latest = now;
      return { minDate: earliest, maxDate: latest };
  }, [transactions]);

  const txBalanceMap = useMemo(() => {
    return computeTxBalanceMap(transactions, accounts, accountsMap, balanceAdjustments);
  }, [transactions, accounts, accountsMap, balanceAdjustments]);

  const isPrevDisabled = useMemo(() => {
      const minD = new Date(minDate); minD.setHours(0,0,0,0);
      if (timeFilter === 'DAY') {
          const startOfDay = new Date(selectedDate); startOfDay.setHours(0,0,0,0);
          return startOfDay <= minD;
      } else if (timeFilter === 'WEEK') {
          const startOfWeek = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000); startOfWeek.setHours(0,0,0,0);
          return startOfWeek <= minD;
      } else if (timeFilter === 'MONTH') {
          return selectedDate.getFullYear() < minDate.getFullYear() || 
                (selectedDate.getFullYear() === minDate.getFullYear() && selectedDate.getMonth() <= minDate.getMonth());
      }
      return false;
  }, [timeFilter, selectedDate, minDate]);

  const isNextDisabled = useMemo(() => {
      const maxD = new Date(maxDate); maxD.setHours(23,59,59,999);
      if (timeFilter === 'DAY') {
          const startOfDay = new Date(selectedDate); startOfDay.setHours(0,0,0,0);
          return startOfDay >= maxD; 
      } else if (timeFilter === 'WEEK') {
          const endOfWeek = new Date(selectedDate); endOfWeek.setHours(23,59,59,999);
          return endOfWeek >= maxD;
      } else if (timeFilter === 'MONTH') {
          return selectedDate.getFullYear() > maxDate.getFullYear() || 
                (selectedDate.getFullYear() === maxDate.getFullYear() && selectedDate.getMonth() >= maxDate.getMonth());
      }
      return false;
  }, [timeFilter, selectedDate, maxDate]);

  const getPeriodLabel = useCallback(() => {
      if (timeFilter === 'DAY') {
          const dd = String(selectedDate.getDate()).padStart(2, '0');
          return `${dd} ${MONTH_NAMES[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;
      }
      if (timeFilter === 'WEEK') {
          const start = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000);
          const sDD = String(start.getDate()).padStart(2, '0');
          const eDD = String(selectedDate.getDate()).padStart(2, '0');
          return `${sDD} ${MONTH_NAMES[start.getMonth()]} - ${eDD} ${MONTH_NAMES[selectedDate.getMonth()]}`;
      }
      if (timeFilter === 'MONTH') {
          return `${MONTH_NAMES[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;
      }
      return '';
  }, [timeFilter, selectedDate]);

  const { openingBalance, closingBalance } = useMemo(() => {
      let currentFilterBal = 0;
      accounts.forEach(a => {
          if (accountFilter === 'ALL') {
              if (a.type !== 'IOU') currentFilterBal += a.balance;
          } else if (accountFilter.startsWith('ID:')) {
              const filterId = parseInt(accountFilter.replace('ID:', ''), 10);
              if (a.id === filterId) currentFilterBal += a.balance;
          } else if (a.type === accountFilter) {
              currentFilterBal += a.balance;
          }
      });

      let startOfPeriod = new Date();
      let endOfPeriod = new Date();
      
      if (timeFilter === 'DAY') {
          startOfPeriod = new Date(selectedDate); startOfPeriod.setHours(0,0,0,0);
          endOfPeriod = new Date(selectedDate); endOfPeriod.setHours(23,59,59,999);
      } else if (timeFilter === 'WEEK') {
          startOfPeriod = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000); startOfPeriod.setHours(0,0,0,0);
          endOfPeriod = new Date(selectedDate); endOfPeriod.setHours(23,59,59,999);
      } else if (timeFilter === 'MONTH') {
          startOfPeriod = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1); startOfPeriod.setHours(0,0,0,0);
          endOfPeriod = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 0); endOfPeriod.setHours(23,59,59,999);
      } else if (timeFilter === 'CUSTOM') {
          startOfPeriod = new Date(customStart); startOfPeriod.setHours(0,0,0,0);
          endOfPeriod = new Date(customEnd); endOfPeriod.setHours(23,59,59,999);
      }

      const matchesBalAccount = (accId: number | null | undefined): boolean => {
          if (!accId) return false;
          const acc = accountsMap.get(accId);
          if (!acc) return false;
          if (accountFilter === 'ALL') return acc.type !== 'IOU';
          if (accountFilter.startsWith('ID:')) {
              const filterId = parseInt(accountFilter.replace('ID:', ''), 10);
              return acc.id === filterId;
          }
          return acc.type === accountFilter;
      };

      let futureImpact = 0;
      let periodImpact = 0;
      
      transactions.forEach(t => {
          if (!txAffectsBalance(t)) return;
          const tDate = parseTxDate(t.date);
          const amt = Math.abs(Number(t.amount) || 0);
          const rawType = String(t.type || '').trim().toUpperCase();
          let affectedBalance = 0;
          const isFromFiltered = matchesBalAccount(t.account_id);
          const isToFiltered = matchesBalAccount(t.to_account_id);

          if ((rawType === 'INCOME' || rawType === 'CREDIT') && isFromFiltered) affectedBalance += amt;
          if ((rawType === 'EXPENSE' || rawType === 'DEBIT') && isFromFiltered) affectedBalance -= amt;
          if (rawType === 'TRANSFER') {
              if (t.account_id === t.to_account_id) {
                  if (isFromFiltered && accountsMap.get(t.account_id)?.type === 'IOU') affectedBalance += amt;
              } else {
                  if (isFromFiltered && !isToFiltered) affectedBalance -= amt;
                  if (!isFromFiltered && isToFiltered) affectedBalance += amt;
              }
          }

          if (tDate > endOfPeriod) {
              futureImpact += affectedBalance;
          } else if (tDate >= startOfPeriod && tDate <= endOfPeriod) {
              periodImpact += affectedBalance;
          }
      });

      balanceAdjustments.forEach(adj => {
          if (!matchesBalAccount(adj.account_id)) return;
          const aDate = parseTxDate(adj.date);
          const delta = Number(adj.delta) || 0;
          if (aDate > endOfPeriod) {
              futureImpact += delta;
          } else if (aDate >= startOfPeriod && aDate <= endOfPeriod) {
              periodImpact += delta;
          }
      });

      const closingBal = round2(currentFilterBal - futureImpact);
      const openingBal = round2(closingBal - periodImpact);

      return { openingBalance: openingBal, closingBalance: closingBal };
  }, [accounts, transactions, balanceAdjustments, timeFilter, selectedDate, customStart, customEnd, accountFilter, accountsMap]);

  const filteredTransactions = useMemo(() => {
    const selYear = selectedDate.getFullYear();
    const selMonth = selectedDate.getMonth();
    const selDateNum = selectedDate.getDate();

    let weekStart: Date | null = null;
    let weekEnd: Date | null = null;
    if (timeFilter === 'WEEK') {
      weekStart = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000);
      weekStart.setHours(0, 0, 0, 0);
      weekEnd = new Date(selectedDate);
      weekEnd.setHours(23, 59, 59, 999);
    }

    let customStartDate: Date | null = null;
    let customEndDate: Date | null = null;
    if (timeFilter === 'CUSTOM') {
      customStartDate = new Date(customStart);
      customStartDate.setHours(0, 0, 0, 0);
      customEndDate = new Date(customEnd);
      customEndDate.setHours(23, 59, 59, 999);
    }

    return transactions.filter((t) => {
      const tDate = parseTxDate(t.date);
      if (!matchesAccountFilter(t, accountFilter, accountsMap)) return false;

      if (timeFilter === 'DAY') {
        return (
          tDate.getFullYear() === selYear &&
          tDate.getMonth() === selMonth &&
          tDate.getDate() === selDateNum
        );
      } else if (timeFilter === 'WEEK') {
        return weekStart && weekEnd && tDate >= weekStart && tDate <= weekEnd;
      } else if (timeFilter === 'MONTH') {
        return tDate.getMonth() === selMonth && tDate.getFullYear() === selYear;
      } else if (timeFilter === 'CUSTOM') {
        return (
          customStartDate &&
          customEndDate &&
          tDate >= customStartDate &&
          tDate <= customEndDate
        );
      }
      return true;
    });
  }, [transactions, accountsMap, timeFilter, accountFilter, customStart, customEnd, selectedDate]);

  const isSearching = searchQuery.trim().length > 0;

  const searchedTransactions = useMemo(() => {
    if (!isSearching) return [];
    const query = searchQuery.trim().toLowerCase();
    const queryWords = query.split(/\s+/).filter(Boolean);
    const cleanNumeric = query.replace(/[^0-9.]/g, '');

    return transactions.filter(t => {
      const title = (t.title || '').toLowerCase();
      const notes = (t.notes || '').toLowerCase();
      const amountStr = String(t.amount || 0);
      const catName = (t.category_id ? categoriesMap.get(t.category_id)?.name || '' : '').toLowerCase();
      const fromAcc = accountsMap.get(t.account_id);
      const fromName = (fromAcc?.name || '').toLowerCase();
      const toAcc = t.to_account_id ? accountsMap.get(t.to_account_id) : null;
      const toName = (toAcc?.name || '').toLowerCase();
      const txType = (t.type || '').toLowerCase();
      const dateStr = (t.date || '').toLowerCase();
      let dateLabel = '';
      let fullFormattedDate = '';
      try {
        dateLabel = getTxDateSeparatorLabel(t.date).toLowerCase();
        fullFormattedDate = formatTxDate(t.date).toLowerCase();
      } catch {}

      const fullCorpus = `${title} ${notes} ${catName} ${fromName} ${toName} ${amountStr} ${txType} ${dateStr} ${dateLabel} ${fullFormattedDate}`;

      // Check all typed words
      if (queryWords.every(word => fullCorpus.includes(word))) {
        return true;
      }

      // Check numeric query without currency/formatting symbols
      if (cleanNumeric && amountStr.includes(cleanNumeric)) {
        return true;
      }

      return false;
    });
  }, [isSearching, searchQuery, transactions, categoriesMap, accountsMap]);

  // If search query is present, search across all-time transactions (filters bypassed).
  // Otherwise, display filteredTransactions according to active dashboard filters.
  // Always keep identical chronological sort order to txBalanceMap so running balances match row sequence 1:1.
  const displayTransactions = useMemo(() => {
    const base = isSearching ? searchedTransactions : filteredTransactions;
    return sortTransactionsChronoDesc(base);
  }, [isSearching, searchedTransactions, filteredTransactions]);

  const visibleTransactions = useMemo(() => {
    return displayTransactions.slice(0, visibleTxLimit);
  }, [displayTransactions, visibleTxLimit]);

  const handleTxPress = useCallback((t: Transaction) => {
    setAnimatingTx(t);
    setIsTxDialogVisible(true);
  }, []);

  const handleDeleteTransaction = useCallback((id: number) => {
    Alert.alert(
      "Move to Recycle Bin",
      "Choose whether deleting this transaction should revert your account balance or keep current balances unchanged:",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Keep Current Balance",
          onPress: async () => {
            try {
              await deleteTransaction(id, false, false);
              if (isMounted.current) {
                setIsTxDialogVisible(false);
                await loadDashboardData();
              }
            } catch (error) {
              if (isMounted.current) Alert.alert('Error', 'Failed to move transaction to Recycle Bin.');
            }
          }
        },
        {
          text: "Revert Balance & Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteTransaction(id, false, true);
              if (isMounted.current) {
                setIsTxDialogVisible(false);
                await loadDashboardData();
              }
            } catch (error) {
              if (isMounted.current) Alert.alert('Error', 'Failed to move transaction to Recycle Bin.');
            }
          }
        }
      ]
    );
  }, [loadDashboardData]);

  const handleOpenIouModal = useCallback(async (iou: Account) => {
      setSelectedIouAccount(iou);
      setIsIouModalVisible(true);
      setIsIouLoading(true);
      try {
          const txs = await getTransactionsByAccount(iou.id);
          if (isMounted.current) {
              setIouTransactions(txs);
          }
      } catch (err) {
          console.error("Failed to load IOU transactions:", err);
      } finally {
          if (isMounted.current) {
              setIsIouLoading(false);
          }
      }
  }, []);

  const handleOpenIouTransfer = useCallback((iou: Account, mode: 'settleFull' | 'settlePartial' | 'addMore') => {
      setIsIouModalVisible(false);
      const primaryAccount = realAccounts.find(a => a.type === 'BANK') || realAccounts.find(a => a.type === 'CASH') || realAccounts[0];
      if (!primaryAccount) {
          Alert.alert(t('transfer.title') || 'Account Required', 'Please create a bank or cash account first.');
          return;
      }

      const theyOweYou = iou.balance >= 0;
      const absBalance = Math.abs(iou.balance);

      let fromAccountId: number;
      let toAccountId: number;
      let isFromIouMode: boolean;
      let isToIouMode: boolean;
      let amount = '';
      let title = '';
      let notes = '';

      if (mode === 'settleFull' || mode === 'settlePartial') {
          // Settlement:
          // If they owe you (balance > 0): money comes FROM their IOU TO your Bank/Cash.
          // If you owe them (balance < 0): money goes FROM your Bank/Cash TO their IOU.
          if (theyOweYou) {
              fromAccountId = iou.id;
              isFromIouMode = true;
              toAccountId = primaryAccount.id;
              isToIouMode = false;
          } else {
              fromAccountId = primaryAccount.id;
              isFromIouMode = false;
              toAccountId = iou.id;
              isToIouMode = true;
          }
          title = `${t('transfer.iouSettlementTitle') || 'IOU Settlement'} - ${iou.name}`;
          if (mode === 'settleFull') {
              amount = absBalance > 0 ? absBalance.toString() : '';
              notes = t('transfer.fullSettlementNote') || 'Full settlement of outstanding balance';
          }
      } else {
          // Add More IOU:
          // If they owe you (or balance is 0): lend more money to them (FROM Bank TO IOU)
          // If you owe them: borrow more money from them (FROM IOU TO Bank)
          if (theyOweYou) {
              fromAccountId = primaryAccount.id;
              isFromIouMode = false;
              toAccountId = iou.id;
              isToIouMode = true;
              title = `${t('transfer.lendMore') || 'Lend to'} ${iou.name}`;
          } else {
              fromAccountId = iou.id;
              isFromIouMode = true;
              toAccountId = primaryAccount.id;
              isToIouMode = false;
              title = `${t('transfer.borrowMore') || 'Borrow from'} ${iou.name}`;
          }
      }

      const navDelay = setTimeout(() => {
          if (isMounted.current) {
              router.push({
                  pathname: APP_ROUTES.ADD_TRANSFER,
                  params: toRouteParams({
                      fromAccountId,
                      toAccountId,
                      isFromIouMode,
                      isToIouMode,
                      amount,
                      title,
                      notes,
                      settleFull: mode === 'settleFull',
                      iouAccountId: iou.id,
                  }),
              });
          }
      }, 100);
      timeoutRefs.current.push(navDelay);
  }, [realAccounts, isMounted, router, t]);

  const modalData = useMemo(() => {
      if (!animatingTx) return null;
      const activeCategory = animatingTx.category_id ? categoriesMap.get(animatingTx.category_id) : null;
      const fromAccObj = accountsMap.get(animatingTx.account_id);
      const toAccObj = animatingTx.to_account_id ? accountsMap.get(animatingTx.to_account_id) : null;
      const isIou = fromAccObj?.type === 'IOU' || toAccObj?.type === 'IOU';
      const isIouPaidForThem = animatingTx.type === 'TRANSFER' && toAccObj?.type === 'IOU';
      const isIouTheyPaidForMe = (animatingTx.type === 'EXPENSE' || animatingTx.type === 'INCOME') && fromAccObj?.type === 'IOU';

      let headerBgColor = animatingTx.type === 'TRANSFER' 
        ? (isDark ? colors.surfaceVariant : '#ede7f6') 
        : (activeCategory?.color ? activeCategory.color + (isDark ? '30' : '15') : (isDark ? colors.surfaceVariant : '#f5f5f5'));
      let iconName = animatingTx.type === 'TRANSFER' ? 'swap-horizontal' : (activeCategory?.icon || 'receipt');
      let primaryColor = animatingTx.type === 'TRANSFER' ? colors.primary : (activeCategory?.color || (animatingTx.type === 'EXPENSE' ? colors.error : colors.success));
      let typeBadgeText = animatingTx.type === 'EXPENSE' ? 'EXPENSE' : animatingTx.type === 'INCOME' ? 'INCOME' : 'TRANSFER';
      let typeBadgeBg = animatingTx.type === 'EXPENSE' ? (isDark ? '#450a0a' : '#ffebee') : animatingTx.type === 'INCOME' ? (isDark ? '#052e16' : '#e8f5e9') : (isDark ? colors.surfaceVariant : '#ede7f6');
      let typeBadgeColor = animatingTx.type === 'EXPENSE' ? colors.error : animatingTx.type === 'INCOME' ? colors.success : colors.primary;

      if (isIou) {
          headerBgColor = activeCategory?.color 
            ? activeCategory.color + (isDark ? '30' : '18') 
            : (isDark ? '#1e1b4b' : '#eef2ff');
          iconName = 'handshake';
          primaryColor = activeCategory?.color || (isDark ? '#818cf8' : '#6366f1');

          if (isIouPaidForThem) {
              typeBadgeText = 'IOU: I PAID FOR THEM';
              typeBadgeBg = isDark ? '#1e1b4b' : '#eef2ff';
              typeBadgeColor = isDark ? '#818cf8' : '#6366f1';
          } else if (isIouTheyPaidForMe) {
              typeBadgeText = 'IOU: THEY PAID FOR ME (EXPENSE)';
              typeBadgeBg = isDark ? '#451a03' : '#fef3c7';
              typeBadgeColor = isDark ? '#fbbf24' : '#d97706';
              primaryColor = activeCategory?.color || (isDark ? '#fbbf24' : '#d97706');
          } else {
              typeBadgeText = 'IOU SETTLEMENT';
              typeBadgeBg = isDark ? '#1e1b4b' : '#eef2ff';
              typeBadgeColor = isDark ? '#818cf8' : '#6366f1';
          }
      }

      return {
          headerBgColor,
          iconName,
          primaryColor,
          activeCategory,
          activeCategoryName: activeCategory?.name || (isIouTheyPaidForMe ? 'Uncategorized' : (isIou ? 'IOU Debt' : 'Uncategorized')),
          fromAccount: fromAccObj?.name || 'Unknown',
          fromAccountType: fromAccObj?.type || 'CASH',
          toAccount: toAccObj?.name || 'Unknown',
          toAccountType: toAccObj?.type || 'CASH',
          typeBadgeText,
          typeBadgeBg,
          typeBadgeColor,
          isIou,
          isIouTheyPaidForMe,
          isIouPaidForThem,
      };
  }, [animatingTx, categoriesMap, accountsMap, colors, isDark]);

  if (isLoading) {
    return (
      <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const renderNotificationReminder = () => {
    if (!showNotificationPrompt) return null;

    const bannerBg = isDark ? '#271114' : '#fef2f2';
    const bannerBorder = isDark ? '#7f1d1d' : '#fecaca';
    const iconBg = isDark ? 'rgba(239, 68, 68, 0.2)' : '#fee2e2';
    const titleColor = isDark ? '#fca5a5' : '#991b1b';
    const descColor = isDark ? '#fecaca' : '#7f1d1d';

    return (
      <View style={{ paddingHorizontal: 12, marginTop: 4, marginBottom: 12 }} key="NOTIF_REMINDER">
        <View
          style={[
            styles.notifReminderCard,
            {
              backgroundColor: bannerBg,
              borderColor: bannerBorder,
            }
          ]}
        >
          {/* Top-Right Close Button ('X') */}
          <TouchableOpacity
            activeOpacity={0.7}
            style={styles.notifReminderCloseBtn}
            onPress={handleClosePrompt}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <MaterialCommunityIcons name="close" size={18} color={isDark ? '#fca5a5' : '#991b1b'} />
          </TouchableOpacity>

          <View style={{ flexDirection: 'row', alignItems: 'flex-start', paddingRight: 24 }}>
            <View style={[styles.notifReminderIconBox, { backgroundColor: iconBg }]}>
              <MaterialCommunityIcons name="bell-ring-outline" size={22} color="#ef4444" />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={[styles.notifReminderTitle, { color: titleColor }]}>
                {t('dashboard.enableNotifications')}
              </Text>
              <Text style={[styles.notifReminderDesc, { color: descColor }]}>
                {t('dashboard.notificationsDesc')}
              </Text>
            </View>
          </View>

          {/* Actions Row */}
          <View style={styles.notifReminderActionsRow}>
            <TouchableOpacity
              activeOpacity={0.8}
              style={styles.notifTurnOnBtn}
              onPress={handleEnableNotifications}
            >
              <MaterialCommunityIcons name="check-circle" size={16} color="#ffffff" style={{ marginRight: 6 }} />
              <Text style={styles.notifTurnOnBtnText}>{t('dashboard.turnOn')}</Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.7}
              style={styles.notifDontAskBtn}
              onPress={handleDismissPromptForever}
            >
              <Text style={[styles.notifDontAskText, { color: isDark ? '#fca5a5' : '#b91c1c' }]}>
                {t('dashboard.dontAskAgain')}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  };

  const renderPending = () => {
      if (pendingApprovals.length === 0) return null;
      return (
        <Card style={styles.inboxCard} key="PENDING">
            <View style={styles.inboxHeaderRow}>
                <AppIcon3D name="bell" size="xsmall" />
                <Text variant="labelMedium" style={styles.inboxTitle}>
                    {pendingApprovals.length} Scheduled Payment{pendingApprovals.length > 1 ? 's' : ''}
                </Text>
            </View>
            {pendingApprovals.map((pending, index) => (
                <View key={pending.id} style={{ marginTop: 8 }}>
                    <View style={styles.pendingItemRow}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                            <Text style={styles.pendingItemTitle} numberOfLines={1}>{pending.title}</Text>
                            <Text style={styles.pendingItemDesc}>Due: {formatDate(pending.due_date)}</Text>
                        </View>
                        <Text style={[styles.pendingItemAmount, { color: pending.type === 'EXPENSE' ? colors.error : colors.success, flexShrink: 0 }]}>
                            {formatAmount(pending.amount)}
                        </Text>
                    </View>
                    <View style={styles.pendingActionRow}>
                        <Button mode="text" compact textColor={colors.error} onPress={() => handleReject(pending.id)}>Skip</Button>
                        <Button
                            mode="outlined"
                            compact
                            textColor={colors.textSecondary}
                            icon="clock-outline"
                            onPress={() => handleOpenSnooze(pending)}
                            style={{ borderRadius: 8, borderColor: colors.border, marginHorizontal: 4 }}
                        >
                            Delay
                        </Button>
                        <Button mode="contained" compact buttonColor={colors.primary} textColor={colors.onPrimary} onPress={() => handleApprove(pending.id)} style={{ borderRadius: 8 }}>Approve</Button>
                    </View>
                    {index < pendingApprovals.length - 1 && <Divider style={{ marginTop: 8, backgroundColor: colors.divider }} />}
                </View>
            ))}
        </Card>
      );
  };

  const renderBalances = () => {
      // 1. If NO real accounts exist at all (in either SINGLE or MULTIPLE mode):
      if (realAccounts.length === 0) {
          return (
              <View style={{ paddingHorizontal: 12, marginBottom: 8 }} key="BALANCES">
                  <View
                      style={[
                          styles.emptyAccountCard,
                          {
                              backgroundColor: isDark ? colors.surface : '#ffffff',
                              borderColor: isDark ? colors.border : '#e2e8f0',
                          }
                      ]}
                  >
                      <View style={{ marginBottom: 8, alignItems: 'center' }}>
                          <AppIcon3D name="wallet" size="medium" />
                      </View>
                      <Text style={[styles.emptyAccountTitle, { color: colors.text }]}>
                          {t('dashboard.noAccountsTitle')}
                      </Text>
                      <Text style={[styles.emptyAccountSubtitle, { color: colors.textSecondary }]}>
                          {t('dashboard.noAccountsSubtitle')}
                      </Text>
                      
                      <View style={styles.emptyAccountActionsRow}>
                          <TouchableOpacity 
                              activeOpacity={0.8}
                              style={[styles.emptyAccountPrimaryBtn, { backgroundColor: colors.primary }]}
                              onPress={() => router.push(APP_ROUTES.ADD_ACCOUNT)}
                          >
                              <MaterialCommunityIcons name="plus-circle-outline" size={16} color={colors.onPrimary} />
                              <Text style={styles.emptyAccountPrimaryBtnText}>{t('dashboard.addFirstAccount')}</Text>
                          </TouchableOpacity>

                          <TouchableOpacity 
                              activeOpacity={0.8}
                              style={[styles.emptyAccountSecondaryBtn, { borderColor: isDark ? colors.border : '#e2e8f0', backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc' }]}
                              onPress={() => setIsAccountSetupModalVisible(true)}
                          >
                              <MaterialCommunityIcons name="magic-staff" size={15} color={colors.primary} />
                              <Text style={[styles.emptyAccountSecondaryBtnText, { color: colors.text }]}>Quick Setup</Text>
                          </TouchableOpacity>
                      </View>
                  </View>
              </View>
          );
      }

      // Compact, responsive Accounts Toolbar (zero overflow, replaces old header bloat)
      const renderAccountsToolbar = () => (
          <View style={styles.accountsToolbar}>
              {/* Left: Mode Dropdown Pill */}
              {accountSystemMode === 'SINGLE' ? (
                  <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => setIsAccountsViewMenuVisible(true)}
                      style={[
                          styles.modeDropdownPill,
                          {
                              backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
                              borderColor: isDark ? colors.border : '#e2e8f0',
                          }
                      ]}
                  >
                      <MaterialCommunityIcons name="wallet-outline" size={14} color={colors.primary} />
                      <Text style={[styles.modeDropdownText, { color: colors.text }]}>Personal Account</Text>
                      <MaterialCommunityIcons name="chevron-down" size={14} color={colors.textSecondary} />
                  </TouchableOpacity>
              ) : (
                  <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => setIsAccountsViewMenuVisible(true)}
                      style={[
                          styles.modeDropdownPill,
                          {
                              backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
                              borderColor: isDark ? colors.border : '#e2e8f0',
                          }
                      ]}
                  >
                      <MaterialCommunityIcons
                          name={multipleAccountDisplay === 'COMBINED_TYPE' ? 'layers-outline' : 'view-grid-outline'}
                          size={14}
                          color={colors.primary}
                      />
                      <Text style={[styles.modeDropdownText, { color: colors.text }]}>
                          {multipleAccountDisplay === 'COMBINED_TYPE' ? 'Bank & Cash' : `Accounts (${realAccounts.length})`}
                      </Text>
                      <MaterialCommunityIcons name="chevron-down" size={14} color={colors.textSecondary} />
                  </TouchableOpacity>
              )}

              {/* Right: Actions (Transfer if 2+ accounts, Add Account, Customize) */}
              <View style={styles.toolbarActionsGroup}>
                  {accountSystemMode === 'MULTIPLE' && realAccounts.length >= 2 && (
                      <TouchableOpacity
                          activeOpacity={0.75}
                          onPress={() => router.push(APP_ROUTES.ADD_TRANSFER)}
                          style={[
                              styles.toolbarActionPill,
                              {
                                  backgroundColor: isDark ? colors.surfaceVariant : '#eef2ff',
                                  borderColor: isDark ? colors.border : '#c7d2fe',
                              }
                          ]}
                      >
                          <MaterialCommunityIcons name="swap-horizontal" size={14} color={colors.primary} />
                          <Text style={[styles.toolbarActionPillText, { color: colors.primary }]}>Transfer</Text>
                      </TouchableOpacity>
                  )}

                  <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => router.push(APP_ROUTES.ADD_ACCOUNT)}
                      style={[
                          styles.toolbarIconBtn,
                          {
                              backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
                              borderColor: isDark ? colors.border : '#e2e8f0',
                          }
                      ]}
                      accessibilityLabel="Add Account"
                  >
                      <MaterialCommunityIcons name="plus" size={17} color={colors.text} />
                  </TouchableOpacity>

                  <TouchableOpacity
                      activeOpacity={0.75}
                      onPress={() => setIsEditingLayout(true)}
                      style={[
                          styles.toolbarIconBtn,
                          {
                              backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
                              borderColor: isDark ? colors.border : '#e2e8f0',
                          }
                      ]}
                      accessibilityLabel="Customize Dashboard Layout"
                  >
                      <MaterialCommunityIcons name="tune-variant" size={16} color={colors.textSecondary} />
                  </TouchableOpacity>
              </View>
          </View>
      );

      if (accountSystemMode === 'SINGLE') {
          return (
              <View style={[styles.singleBalanceContainer, { marginBottom: 8 }]} key="BALANCES">
                  {renderAccountsToolbar()}
                  <TouchableOpacity
                      activeOpacity={0.85}
                      style={styles.singleBalanceCardWrapper}
                      onPress={() => setIsSingleAccountModalVisible(true)}
                  >
                      <LinearGradient
                          colors={isDark ? [colors.surface, colors.surface] : ['#ffffff', '#ffffff']}
                          start={{ x: 0, y: 0 }}
                          end={{ x: 1, y: 1 }}
                          style={[styles.singleBalanceCardInner, { borderWidth: 1, borderColor: isDark ? colors.border : '#e2e8f0' }]}
                      >
                          <View style={styles.singleBalanceHeaderRow}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, marginRight: 8 }}>
                                  <AppIcon3D name="wallet" size="medium" />
                                  <View style={{ flex: 1 }}>
                                      <Text variant="labelSmall" style={[styles.balanceLabelDark, { color: colors.textSecondary }]} numberOfLines={1}>
                                          PERSONAL ACCOUNT
                                      </Text>
                                      <Text style={{ fontSize: 11, color: colors.textSecondary }} numberOfLines={1}>
                                          Combined Total Balance
                                      </Text>
                                  </View>
                              </View>
                              <View style={[styles.cardActionIndicator, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9', flexShrink: 0 }]}>
                                  <Text style={[styles.cardActionIndicatorText, { color: colors.textSecondary }]}>Details</Text>
                                  <MaterialCommunityIcons name="arrow-top-right" size={13} color={colors.textSecondary} />
                              </View>
                          </View>

                          <View style={{ marginVertical: 8 }}>
                              <Text variant="headlineMedium" style={styles.singleBalanceAmount} numberOfLines={1} adjustsFontSizeToFit>
                                  {formatAmount(totalPersonalBalance)}
                              </Text>
                          </View>

                          <View style={[styles.singleBalanceFooterRow, { borderColor: isDark ? colors.border : '#f1f5f9' }]}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                  <MaterialCommunityIcons name="layers-outline" size={13} color={colors.textSecondary} />
                                  <Text style={{ fontSize: 11, color: colors.textSecondary, fontWeight: '500' }}>
                                      Tap card to view options or manage accounts
                                  </Text>
                              </View>
                              <MaterialCommunityIcons name="chevron-right" size={16} color={colors.textMuted} />
                          </View>
                      </LinearGradient>
                  </TouchableOpacity>
              </View>
          );
      }

      if (multipleAccountDisplay === 'COMBINED_TYPE') {
          const bankAccounts = realAccounts.filter(a => a.type === 'BANK');
          const cashAccounts = realAccounts.filter(a => a.type === 'CASH');
          const creditAccounts = realAccounts.filter(a => a.type === 'CREDIT');

          return (
              <View style={{ marginBottom: 8 }} key="BALANCES">
                  {renderAccountsToolbar()}

                  <View style={[styles.balanceRow, { marginBottom: creditAccounts.length > 0 ? 8 : 0 }]}>
                      {/* BANK CARD */}
                      <TouchableOpacity 
                          activeOpacity={0.8} 
                          style={styles.balanceCardWrapper} 
                          onPress={() => setBalanceBreakdownType('BANK')}
                      >
                          <LinearGradient
                              colors={isDark ? [colors.surface, colors.surface] : ['#ffffff', '#ffffff']}
                              start={{ x: 0, y: 0 }}
                              end={{ x: 1, y: 1 }}
                              style={[styles.balanceCardInner, { borderWidth: 1, borderColor: isDark ? colors.border : '#e2e8f0' }]}
                          >
                              <View style={styles.balanceHeader}>
                                  <AppIcon3D name="bank" size="small" />
                                  <Text variant="labelSmall" style={[styles.balanceLabelDark, { color: colors.textSecondary }]} numberOfLines={1}>
                                      BANK
                                  </Text>
                                  <View style={[styles.cardActionIndicator, { marginLeft: 'auto', backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9' }]}>
                                      <Text style={[styles.cardActionIndicatorText, { color: colors.textSecondary }]}>
                                          {bankAccounts.length} {bankAccounts.length === 1 ? 'acc' : 'accs'}
                                      </Text>
                                      <MaterialCommunityIcons name="arrow-top-right" size={12} color={colors.textSecondary} />
                                  </View>
                              </View>
                              <Text variant="titleLarge" style={styles.balanceAmountDark} numberOfLines={1} adjustsFontSizeToFit>
                                  {formatAmount(bankBalance)}
                              </Text>
                          </LinearGradient>
                      </TouchableOpacity>

                      {/* CASH CARD */}
                      <TouchableOpacity 
                          activeOpacity={0.8} 
                          style={styles.balanceCardWrapper} 
                          onPress={() => setBalanceBreakdownType('CASH')}
                      >
                          <LinearGradient
                              colors={isDark ? [colors.surface, colors.surface] : ['#ffffff', '#ffffff']}
                              start={{ x: 0, y: 0 }}
                              end={{ x: 1, y: 1 }}
                              style={[styles.balanceCardInner, { borderWidth: 1, borderColor: isDark ? colors.border : '#e2e8f0' }]}
                          >
                              <View style={styles.balanceHeader}>
                                  <AppIcon3D name="cash" size="small" />
                                  <Text variant="labelSmall" style={[styles.balanceLabelDark, { color: colors.textSecondary }]} numberOfLines={1}>
                                      CASH
                                  </Text>
                                  <View style={[styles.cardActionIndicator, { marginLeft: 'auto', backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9' }]}>
                                      <Text style={[styles.cardActionIndicatorText, { color: colors.textSecondary }]}>
                                          {cashAccounts.length} {cashAccounts.length === 1 ? 'acc' : 'accs'}
                                      </Text>
                                      <MaterialCommunityIcons name="arrow-top-right" size={12} color={colors.textSecondary} />
                                  </View>
                              </View>
                              <Text variant="titleLarge" style={styles.balanceAmountDark} numberOfLines={1} adjustsFontSizeToFit>
                                  {formatAmount(cashBalance)}
                              </Text>
                          </LinearGradient>
                      </TouchableOpacity>
                  </View>

                  {/* CREDIT CARDS ROW IF ANY */}
                  {creditAccounts.length > 0 && (
                      <TouchableOpacity 
                          activeOpacity={0.8}
                          onPress={() => setBalanceBreakdownType('CREDIT')}
                          style={{ marginHorizontal: 12, marginTop: 0 }}
                      >
                          <LinearGradient
                              colors={isDark ? [colors.surface, colors.surface] : ['#ffffff', '#ffffff']}
                              start={{ x: 0, y: 0 }}
                              end={{ x: 1, y: 1 }}
                              style={{ paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: isDark ? colors.border : '#e2e8f0', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', overflow: 'hidden' }}
                          >
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, marginRight: 8 }}>
                                  <AppIcon3D name="credit" size="xsmall" />
                                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textSecondary, flex: 1 }} numberOfLines={1}>CREDIT CARDS ({creditAccounts.length})</Text>
                              </View>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                                  <Text style={{ fontSize: 13, fontWeight: '900', color: colors.text }}>{formatAmount(creditBalance)}</Text>
                                  <View style={[styles.cardActionIndicator, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9' }]}>
                                      <MaterialCommunityIcons name="arrow-top-right" size={11} color={colors.textSecondary} />
                                  </View>
                              </View>
                          </LinearGradient>
                      </TouchableOpacity>
                  )}
              </View>
          );
      }

      // SEPARATE ACCOUNTS MODE
      const getAccountCardTheme = (_type: string) => {
          return {
              grad: isDark ? [colors.surface, colors.surface] as const : ['#ffffff', '#ffffff'] as const,
              border: isDark ? colors.border : '#e2e8f0',
              accent: colors.textSecondary,
              pillBg: isDark ? colors.surfaceVariant : '#f1f5f9',
          };
      };

      if (realAccounts.length === 1) {
          const acc = realAccounts[0];
          const iconType = acc.type === 'BANK' ? 'bank' : acc.type === 'CASH' ? 'cash' : 'credit';
          const theme = getAccountCardTheme(acc.type);

          return (
              <View style={{ marginBottom: 8 }} key="BALANCES">
                  {renderAccountsToolbar()}
                  <View style={[styles.balanceRow, { marginBottom: 0 }]}>
                      <TouchableOpacity activeOpacity={0.8} style={styles.balanceCardWrapper} onPress={() => setSelectedDetailAccount(acc)}>
                          <LinearGradient
                              colors={theme.grad}
                              start={{ x: 0, y: 0 }}
                              end={{ x: 1, y: 1 }}
                              style={[styles.balanceCardInner, { borderWidth: 1, borderColor: theme.border }]}
                          >
                              <View style={styles.balanceHeader}>
                                  <AppIcon3D name={iconType} size="small" />
                                  <Text variant="labelSmall" style={[styles.balanceLabelDark, { color: theme.accent, flex: 1 }]} numberOfLines={1} ellipsizeMode="tail">{acc.name.toUpperCase()}</Text>
                                  <View style={[styles.cardActionIndicator, { marginLeft: 'auto', backgroundColor: theme.pillBg }]}>
                                      <MaterialCommunityIcons name="arrow-top-right" size={12} color={theme.accent} />
                                  </View>
                              </View>
                              <Text variant="titleLarge" style={styles.balanceAmountDark} numberOfLines={1} adjustsFontSizeToFit>{formatAmount(acc.balance)}</Text>
                          </LinearGradient>
                      </TouchableOpacity>

                      <TouchableOpacity activeOpacity={0.8} style={styles.balanceCardWrapper} onPress={() => router.push(APP_ROUTES.ADD_ACCOUNT)}>
                          <View
                              style={[styles.balanceCardInner, { backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc', borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center' }]}
                          >
                              <AppIcon3D name="add-account" size="small" />
                              <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.primary, marginTop: 4 }}>+ Add Account</Text>
                          </View>
                      </TouchableOpacity>
                  </View>
              </View>
          );
      }

      if (realAccounts.length === 2) {
          const acc1 = realAccounts[0];
          const acc2 = realAccounts[1];
          const iconType1 = acc1.type === 'BANK' ? 'bank' : acc1.type === 'CASH' ? 'cash' : 'credit';
          const iconType2 = acc2.type === 'BANK' ? 'bank' : acc2.type === 'CASH' ? 'cash' : 'credit';
          const theme1 = getAccountCardTheme(acc1.type);
          const theme2 = getAccountCardTheme(acc2.type);

          return (
              <View style={{ marginBottom: 8 }} key="BALANCES">
                  {renderAccountsToolbar()}
                  <View style={[styles.balanceRow, { marginBottom: 0 }]}>
                      <TouchableOpacity activeOpacity={0.8} style={styles.balanceCardWrapper} onPress={() => setSelectedDetailAccount(acc1)}>
                          <LinearGradient
                              colors={theme1.grad}
                              start={{ x: 0, y: 0 }}
                              end={{ x: 1, y: 1 }}
                              style={[styles.balanceCardInner, { borderWidth: 1, borderColor: theme1.border }]}
                          >
                              <View style={styles.balanceHeader}>
                                  <AppIcon3D name={iconType1} size="small" />
                                  <Text variant="labelSmall" style={[styles.balanceLabelDark, { color: theme1.accent, flex: 1 }]} numberOfLines={1} ellipsizeMode="tail">{acc1.name.toUpperCase()}</Text>
                                  <View style={[styles.cardActionIndicator, { marginLeft: 'auto', backgroundColor: theme1.pillBg }]}>
                                      <MaterialCommunityIcons name="arrow-top-right" size={12} color={theme1.accent} />
                                  </View>
                              </View>
                              <Text variant="titleLarge" style={styles.balanceAmountDark} numberOfLines={1} adjustsFontSizeToFit>{formatAmount(acc1.balance)}</Text>
                          </LinearGradient>
                      </TouchableOpacity>

                      <TouchableOpacity activeOpacity={0.8} style={styles.balanceCardWrapper} onPress={() => setSelectedDetailAccount(acc2)}>
                          <LinearGradient
                              colors={theme2.grad}
                              start={{ x: 0, y: 0 }}
                              end={{ x: 1, y: 1 }}
                              style={[styles.balanceCardInner, { borderWidth: 1, borderColor: theme2.border }]}
                          >
                              <View style={styles.balanceHeader}>
                                  <AppIcon3D name={iconType2} size="small" />
                                  <Text variant="labelSmall" style={[styles.balanceLabelDark, { color: theme2.accent, flex: 1 }]} numberOfLines={1} ellipsizeMode="tail">{acc2.name.toUpperCase()}</Text>
                                  <View style={[styles.cardActionIndicator, { marginLeft: 'auto', backgroundColor: theme2.pillBg }]}>
                                      <MaterialCommunityIcons name="arrow-top-right" size={12} color={theme2.accent} />
                                  </View>
                              </View>
                              <Text variant="titleLarge" style={styles.balanceAmountDark} numberOfLines={1} adjustsFontSizeToFit>{formatAmount(acc2.balance)}</Text>
                          </LinearGradient>
                      </TouchableOpacity>
                  </View>
              </View>
          );
      }

      return (
          <View style={{ marginBottom: 8 }} key="BALANCES">
              {renderAccountsToolbar()}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12, gap: 10 }}>
                  {realAccounts.map(acc => {
                      const iconType = acc.type === 'BANK' ? 'bank' : acc.type === 'CASH' ? 'cash' : 'credit';
                      const theme = getAccountCardTheme(acc.type);
                      return (
                          <TouchableOpacity key={acc.id} activeOpacity={0.8} style={styles.scrollAccountCard} onPress={() => setSelectedDetailAccount(acc)}>
                              <LinearGradient
                                  colors={theme.grad}
                                  start={{ x: 0, y: 0 }}
                                  end={{ x: 1, y: 1 }}
                                  style={[styles.scrollAccountCardInner, { borderWidth: 1, borderColor: theme.border }]}
                              >
                                  <View style={styles.balanceHeader}>
                                      <AppIcon3D name={iconType} size="small" />
                                      <Text variant="labelSmall" style={[styles.balanceLabelDark, { color: theme.accent, flex: 1 }]} numberOfLines={1} ellipsizeMode="tail">{acc.name.toUpperCase()}</Text>
                                      <View style={[styles.cardActionIndicator, { marginLeft: 'auto', backgroundColor: theme.pillBg }]}>
                                          <MaterialCommunityIcons name="arrow-top-right" size={12} color={theme.accent} />
                                      </View>
                                  </View>
                                  <Text variant="titleMedium" style={styles.balanceAmountDark} numberOfLines={1} adjustsFontSizeToFit>{formatAmount(acc.balance)}</Text>
                              </LinearGradient>
                          </TouchableOpacity>
                      );
                  })}
                  <TouchableOpacity activeOpacity={0.8} style={styles.scrollAccountCard} onPress={() => router.push(APP_ROUTES.ADD_ACCOUNT)}>
                      <View
                          style={[styles.scrollAccountCardInner, { backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc', borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center' }]}
                      >
                          <AppIcon3D name="add-account" size="small" />
                          <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.primary, marginTop: 4 }}>+ Add</Text>
                      </View>
                  </TouchableOpacity>
              </ScrollView>
          </View>
      );
  };

  const renderIOUs = () => {
      if (iouAccounts.length === 0) return null;
      const MAX_PILLS = 2;
      const displayedIous = iouAccounts.slice(0, MAX_PILLS);
      const remainingCount = iouAccounts.length - displayedIous.length;

      return (
          <View style={{ marginBottom: 12 }} key="IOUS">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, marginBottom: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <MaterialCommunityIcons name="account-group-outline" size={13} color={colors.textSecondary} />
                    <Text style={{ fontSize: 10.5, fontWeight: '800', color: colors.textSecondary, letterSpacing: 0.5, textTransform: 'uppercase' }}>
                        PEOPLE & LEDGERS ({iouAccounts.length})
                    </Text>
                </View>
                <TouchableOpacity 
                    onPress={() => router.push(APP_ROUTES.IOU_ACCOUNTS)} 
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}
                >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: colors.primary }}>
                        VIEW ALL
                    </Text>
                    <MaterialCommunityIcons name="chevron-right" size={14} color={colors.primary} />
                </TouchableOpacity>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 }}>
                {displayedIous.map(iou => (
                    <IouPillItem 
                        key={iou.id} 
                        iou={iou} 
                        onPress={handleOpenIouModal} 
                        style={{ flex: 1, minWidth: 0 }}
                    />
                ))}
                {remainingCount > 0 && (
                    <TouchableOpacity
                        style={[
                            styles.iouPill,
                            {
                                backgroundColor: isDark ? colors.surfaceVariant : '#f0f4ff',
                                borderColor: isDark ? 'rgba(99, 102, 241, 0.4)' : '#c7d2fe',
                                paddingHorizontal: 10,
                                flexShrink: 0,
                            }
                        ]}
                        activeOpacity={0.7}
                        onPress={() => router.push(APP_ROUTES.IOU_ACCOUNTS)}
                    >
                        <MaterialCommunityIcons name="format-list-bulleted" size={13} color={colors.primary} />
                        <Text style={[styles.iouPillText, { color: colors.primary, fontWeight: '800', maxWidth: undefined, flexShrink: 0 }]}>
                            {`+${remainingCount} More`}
                        </Text>
                        <MaterialCommunityIcons name="chevron-right" size={13} color={colors.primary} />
                    </TouchableOpacity>
                )}
            </View>
        </View>
      );
  };

  const renderLedger = () => {
      if (accounts.length === 0) return null;
      return (
          <View style={{ marginHorizontal: 12, marginBottom: 16 }} key="LEDGER">
              <View style={styles.ledgerHeaderBar}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                      <Text variant="labelSmall" style={styles.ledgerSectionTitle}>{t('dashboard.transactions')}</Text>
                      <View style={styles.countPill}>
                          <Text style={styles.countPillText}>{displayTransactions.length}</Text>
                      </View>
                  </View>

                      <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1, justifyContent: 'flex-end' }}>
                          {isSearching ? (
                              <TouchableOpacity 
                                  onPress={handleClearSearch} 
                                  style={styles.searchAllTimePill}
                                  activeOpacity={0.7}
                              >
                                  <MaterialCommunityIcons name="earth" size={13} color={colors.primary} />
                                  <Text style={styles.searchAllTimePillText}>{t('dashboard.searchAllTimePill') || "All Time"}</Text>
                                  <MaterialCommunityIcons name="close" size={13} color={colors.primary} />
                              </TouchableOpacity>
                          ) : ['DAY', 'WEEK', 'MONTH'].includes(timeFilter) ? (
                              <View style={styles.dateNavigatorPill}>
                                  <TouchableOpacity 
                                      onPress={() => shiftPeriod(-1)} 
                                      disabled={isPrevDisabled}
                                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 4 }}
                                      style={{ opacity: isPrevDisabled ? 0.35 : 1, paddingHorizontal: 2 }}
                                  >
                                      <MaterialCommunityIcons name="chevron-left" size={18} color={isDark ? colors.text : colors.textSecondary} />
                                  </TouchableOpacity>
                                  
                                  <TouchableOpacity 
                                      onPress={() => setIsFilterModalVisible(true)} 
                                      style={styles.dateLabelTrigger}
                                      activeOpacity={0.7}
                                  >
                                      <AppIcon3D name="calendar" size="xsmall" />
                                      <Text style={styles.dateLabelText} numberOfLines={1} ellipsizeMode="tail">
                                          {getPeriodLabel()}
                                      </Text>
                                      {accountFilter !== 'ALL' && <View style={styles.activeFilterDot} />}
                                      <MaterialCommunityIcons name="menu-down" size={15} color={isDark ? colors.text : colors.textSecondary} />
                                  </TouchableOpacity>

                                  <TouchableOpacity 
                                      onPress={() => shiftPeriod(1)} 
                                      disabled={isNextDisabled}
                                      hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
                                      style={{ opacity: isNextDisabled ? 0.35 : 1, paddingHorizontal: 2 }}
                                  >
                                      <MaterialCommunityIcons name="chevron-right" size={18} color={isDark ? colors.text : colors.textSecondary} />
                                  </TouchableOpacity>
                              </View>
                          ) : (
                              <TouchableOpacity 
                                  onPress={() => setIsFilterModalVisible(true)} 
                                  style={styles.dateLabelTriggerSolo}
                                  activeOpacity={0.7}
                              >
                                  <AppIcon3D name="calendar" size="xsmall" />
                                  <Text style={styles.dateLabelText} numberOfLines={1} ellipsizeMode="tail">
                                      {timeFilter === 'CUSTOM' ? `${formatDate(customStart.toISOString())} - ${formatDate(customEnd.toISOString())}` : timeFilter}
                                  </Text>
                                  {accountFilter !== 'ALL' && <View style={styles.activeFilterDot} />}
                                  <MaterialCommunityIcons name="menu-down" size={15} color={isDark ? colors.text : colors.textSecondary} />
                              </TouchableOpacity>
                          )}
                      </View>
                  </View>

              {/* SEARCH BAR (All-Time Search) */}
              <View style={styles.searchBarWrapper}>
                  <MaterialCommunityIcons name="magnify" size={20} color={isDark ? colors.textSecondary : colors.textMuted} style={styles.searchIcon} />
                  <TextInput
                      ref={searchInputRef}
                      value={searchQuery}
                      onChangeText={handleSearchChange}
                      placeholder={t('dashboard.searchTransactions') || "Search all-time transactions..."}
                      placeholderTextColor={colors.textMuted}
                      style={styles.searchTextInput}
                      returnKeyType="search"
                      autoCapitalize="none"
                      autoCorrect={false}
                  />
                  {isSearching && (
                      <TouchableOpacity
                          onPress={handleClearSearch}
                          style={styles.searchClearBtn}
                          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                          accessibilityLabel="Clear search"
                      >
                          <MaterialCommunityIcons name="close-circle" size={18} color={colors.textSecondary} />
                      </TouchableOpacity>
                  )}
              </View>

              {/* Active Search Status Banner */}
              {isSearching && (
                  <View style={styles.searchFeedbackBanner}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                          <MaterialCommunityIcons name="database-search-outline" size={14} color={colors.primary} />
                          <Text style={styles.searchFeedbackText} numberOfLines={1}>
                              {displayTransactions.length} {displayTransactions.length === 1 ? 'transaction' : 'transactions'} found across all history
                          </Text>
                      </View>
                      <TouchableOpacity onPress={handleClearSearch} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                          <Text style={styles.searchFeedbackClearText}>{t('dashboard.clearSearch') || "Reset"}</Text>
                      </TouchableOpacity>
                  </View>
              )}

              <Card style={styles.ledgerCard}>
                  {displayTransactions.length === 0 ? (
                    <View style={{ padding: 28, alignItems: 'center' }}>
                        <MaterialCommunityIcons name="text-box-search-outline" size={34} color={colors.textMuted} style={{ marginBottom: 10 }} />
                        <Text variant="labelLarge" style={[styles.noDataText, { fontWeight: '700', fontSize: 14, color: colors.text, marginBottom: 4 }]}>
                            {isSearching ? (t('dashboard.noMatchingTransactions') || "No matching transactions") : (t('dashboard.noTransactionsPeriod') || "No transactions found for this period.")}
                        </Text>
                        {isSearching ? (
                            <>
                                <Text variant="bodySmall" style={{ color: colors.textSecondary, textAlign: 'center', marginBottom: 14, maxWidth: 280 }}>
                                    {`No transactions matching "${searchQuery}" found across all-time history.`}
                                </Text>
                                <TouchableOpacity 
                                    onPress={handleClearSearch} 
                                    style={styles.searchResetButton}
                                    activeOpacity={0.7}
                                >
                                    <MaterialCommunityIcons name="close" size={14} color={colors.primary} style={{ marginRight: 4 }} />
                                    <Text style={styles.searchResetButtonText}>{t('dashboard.clearSearch') || "Clear Search"}</Text>
                                </TouchableOpacity>
                            </>
                        ) : null}
                    </View>
                  ) : (
                    <View style={{ paddingBottom: displayTransactions.length > visibleTxLimit ? 0 : 4 }}>
                      {visibleTransactions.map((t, index) => {
                        const txDate = parseTxDate(t.date);
                        const txKey = `${txDate.getFullYear()}-${txDate.getMonth()}-${txDate.getDate()}`;
                        const prevTx = index > 0 ? visibleTransactions[index - 1] : null;
                        const prevKey = prevTx ? (() => {
                            const pd = parseTxDate(prevTx.date);
                            return `${pd.getFullYear()}-${pd.getMonth()}-${pd.getDate()}`;
                        })() : null;
                        const showDateSeparator = index === 0 || txKey !== prevKey;
                        const isFirstDateSeparator = index === 0;

                        const nextTx = index < visibleTransactions.length - 1 ? visibleTransactions[index + 1] : null;
                        const nextKey = nextTx ? (() => {
                            const nd = parseTxDate(nextTx.date);
                            return `${nd.getFullYear()}-${nd.getMonth()}-${nd.getDate()}`;
                        })() : null;
                        const isNextDifferentDay = nextKey !== null && nextKey !== txKey;
                        const showDivider = index < visibleTransactions.length - 1 && !isNextDifferentDay;

                        return (
                          <TransactionRow
                            key={t.id}
                            t={t}
                            fromAcc={accountsMap.get(t.account_id)}
                            toAcc={t.to_account_id ? accountsMap.get(t.to_account_id) : null}
                            category={t.category_id ? categoriesMap.get(t.category_id) : null}
                            balInfo={txBalanceMap[t.id]}
                            balanceDisplayMode={balanceDisplayMode}
                            accountSystemMode={accountSystemMode}
                            accountFilter={accountFilter}
                            showDateSeparator={showDateSeparator}
                            isFirstDateSeparator={isFirstDateSeparator}
                            dateSeparatorLabel={getDateSeparatorLabel(t.date)}
                            showDivider={showDivider}
                            onPress={handleTxPress}
                          />
                        );
                      })}
                      {displayTransactions.length > visibleTxLimit && (
                        <TouchableOpacity
                          style={styles.showMoreButton}
                          onPress={() => setVisibleTxLimit((prev) => prev + 35)}
                          activeOpacity={0.7}
                        >
                          <Text style={styles.showMoreText}>
                            Show More ({displayTransactions.length - visibleTxLimit} remaining)
                          </Text>
                          <MaterialCommunityIcons name="chevron-down" size={16} color={colors.primary} />
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
              </Card>
          </View>
      );
  };

  return (
    <View style={styles.container}>
      <ScrollView 
        showsVerticalScrollIndicator={false}
        refreshControl={ <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} /> }
      >
        
        {renderNotificationReminder()}
        {renderPending()}

        {layout.filter(w => w.visible).map(widget => {
            switch(widget.id) {
                case 'BALANCES': return renderBalances();
                case 'IOUS': return renderIOUs();                
                case 'LEDGER': return renderLedger();
                default: return null;
            }
        })}

        <View style={[styles.bottomPadding, { height: Math.max(insets.bottom, 16) + 80 }]} />
      </ScrollView>
      
      <FAB 
        icon="plus" 
        color={colors.fabIcon} 
        style={[
          styles.fab, 
          { 
            bottom: Math.max(insets.bottom, 16),
            backgroundColor: colors.fabBg,
            borderWidth: isDark ? 1 : 0,
            borderColor: isDark ? 'rgba(255, 255, 255, 0.25)' : 'transparent',
          }
        ]} 
        onPress={() => setIsQuickActionsVisible(true)} 
        onLongPress={() => router.push(APP_ROUTES.ADD_TRANSACTION)}
        accessibilityLabel="Add Transaction or Pay via UPI"
      />

      {/* QUICK ACTIONS BOTTOM SHEET MODAL */}
      <Modal
        visible={isQuickActionsVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsQuickActionsVisible(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setIsQuickActionsVisible(false)} />
        <View style={[styles.bottomSheetContainer, { paddingBottom: Math.max(insets.bottom, 24) }]}>
          <View style={styles.modalHandleBar} />
          
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
            <View>
              <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text, fontSize: 18 }}>
                {t('dashboard.quickActionsTitle') || 'Quick Actions'}
              </Text>
              <Text variant="bodySmall" style={{ color: colors.textSecondary, marginTop: 2 }}>
                {t('dashboard.quickActionsSubtitle') || 'Choose an action to proceed'}
              </Text>
            </View>
            <IconButton
              icon="close"
              size={20}
              iconColor={colors.textSecondary}
              style={{ margin: 0 }}
              onPress={() => setIsQuickActionsVisible(false)}
            />
          </View>

          {/* OPTION 0: SCAN UPI QR CODE */}
          <TouchableOpacity
            activeOpacity={0.7}
            style={[
              styles.quickActionCard,
              { borderColor: isDark ? 'rgba(16, 185, 129, 0.4)' : '#6ee7b7' }
            ]}
            onPress={handleOpenScanner}
          >
            <View style={[styles.quickActionIconBox, { backgroundColor: '#10b981' }]}>
              <MaterialCommunityIcons name="qrcode-scan" size={24} color="#ffffff" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={styles.quickActionTitle}>
                  {t('dashboard.scanQrCode') || 'Scan UPI QR Code'}
                </Text>
                <View style={[styles.quickActionBadge, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.25)' : '#d1fae5' }]}>
                  <Text style={[styles.quickActionBadgeText, { color: isDark ? '#34d399' : '#059669' }]}>
                    CAMERA
                  </Text>
                </View>
                <UpiLogo size={14} variant="full" style={{ marginLeft: 6 }} />
              </View>
              <Text style={styles.quickActionDesc}>
                {t('dashboard.scanQrCodeDesc') || 'Scan BharatPe, Paytm, GPay, or any standee'}
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textMuted} />
          </TouchableOpacity>

          {/* OPTION 1: PAY VIA UPI */}
          <TouchableOpacity
            activeOpacity={0.7}
            style={[
              styles.quickActionCard,
              { borderColor: isDark ? 'rgba(16, 185, 129, 0.35)' : '#a7f3d0' }
            ]}
            onPress={handleOpenUpiModal}
          >
            <View style={[styles.quickActionIconBox, { backgroundColor: '#10b981' }]}>
              <MaterialCommunityIcons name="lightning-bolt" size={24} color="#ffffff" />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={styles.quickActionTitle}>
                  {t('dashboard.payViaUpi') || 'Pay via UPI'}
                </Text>
                <View style={[styles.quickActionBadge, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.25)' : '#d1fae5' }]}>
                  <Text style={[styles.quickActionBadgeText, { color: isDark ? '#34d399' : '#059669' }]}>
                    INSTANT
                  </Text>
                </View>
              </View>
              <Text style={styles.quickActionDesc}>
                {t('dashboard.payViaUpiDesc') || 'Launch UPI app & record expense to ledger'}
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textMuted} />
          </TouchableOpacity>

          {/* OPTION 2: ADD TRANSACTION */}
          <TouchableOpacity
            activeOpacity={0.7}
            style={styles.quickActionCard}
            onPress={() => {
              setIsQuickActionsVisible(false);
              router.push(APP_ROUTES.ADD_TRANSACTION);
            }}
          >
            <View style={[styles.quickActionIconBox, { backgroundColor: isDark ? '#6366f1' : colors.primary }]}>
              <MaterialCommunityIcons name="plus-circle-outline" size={24} color="#ffffff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.quickActionTitle}>
                {t('dashboard.addTransactionOption') || 'Add Transaction'}
              </Text>
              <Text style={styles.quickActionDesc}>
                {t('dashboard.addTransactionOptionDesc') || 'Manual expense, income, or IOU entry'}
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textMuted} />
          </TouchableOpacity>

          {/* OPTION 3: TRANSFER FUNDS */}
          <TouchableOpacity
            activeOpacity={0.7}
            style={styles.quickActionCard}
            onPress={() => {
              setIsQuickActionsVisible(false);
              router.push(APP_ROUTES.ADD_TRANSFER);
            }}
          >
            <View style={[styles.quickActionIconBox, { backgroundColor: '#8b5cf6' }]}>
              <MaterialCommunityIcons name="swap-horizontal" size={24} color="#ffffff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.quickActionTitle}>
                {t('dashboard.transferOption') || 'Transfer Funds'}
              </Text>
              <Text style={styles.quickActionDesc}>
                {t('dashboard.transferOptionDesc') || 'Move money between your accounts'}
              </Text>
            </View>
            <MaterialCommunityIcons name="chevron-right" size={22} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      </Modal>

      {/* PAY VIA UPI BOTTOM SHEET / MODAL */}
      <Modal
        visible={isUpiModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => {
          if (!isProcessingUpi) setIsUpiModalVisible(false);
        }}
      >
        <Pressable 
          style={styles.modalBackdrop} 
          onPress={() => {
            if (!isProcessingUpi) setIsUpiModalVisible(false);
          }} 
        />
        <View style={[styles.bottomSheetContainer, { maxHeight: '92%', paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.modalHandleBar} />

          {/* HEADER */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: '#10b981', alignItems: 'center', justifyContent: 'center' }}>
                <MaterialCommunityIcons name="lightning-bolt" size={22} color="#ffffff" />
              </View>
              <View>
                <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text, fontSize: 17 }}>
                  {t('dashboard.upiModalTitle') || 'Pay via UPI'}
                </Text>
                <Text variant="bodySmall" style={{ color: colors.textSecondary, fontSize: 11 }}>
                  {t('dashboard.upiModalSubtitle') || 'Initiate payment & record to ledger'}
                </Text>
              </View>
            </View>
            <IconButton
              icon="close"
              size={20}
              iconColor={colors.textSecondary}
              style={{ margin: 0 }}
              disabled={isProcessingUpi}
              onPress={() => setIsUpiModalVisible(false)}
            />
          </View>

          <KeyboardAwareScrollView 
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            enableOnAndroid={true}
            extraScrollHeight={Platform.OS === 'ios' ? 30 : 60}
            contentContainerStyle={{ paddingBottom: 24 }}
          >
            {/* TOP SCAN QR SHORTCUT */}
            <TouchableOpacity
              activeOpacity={0.7}
              style={styles.scanQrTopBtn}
              onPress={handleOpenScanner}
            >
              <MaterialCommunityIcons name="qrcode-scan" size={20} color={isDark ? '#34d399' : '#059669'} />
              <Text style={styles.scanQrTopBtnText}>
                {t('dashboard.scanQrBtn') || 'Scan Any UPI QR Code'}
              </Text>
            </TouchableOpacity>
            {/* RECENT PAYEES (if any) */}
            {recentUpiPayeesList.length > 0 && (
              <View style={{ marginBottom: 14 }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.textSecondary, letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 6 }}>
                  {t('dashboard.recentPayees') || 'Recent Payees'}
                </Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexDirection: 'row' }}>
                  {recentUpiPayeesList.map((payee) => (
                    <TouchableOpacity
                      key={payee.upiId}
                      activeOpacity={0.7}
                      style={[
                        styles.upiRecentChip,
                        upiPayeeId.toLowerCase() === payee.upiId.toLowerCase() && {
                          borderColor: isDark ? '#818cf8' : colors.primary,
                          backgroundColor: isDark ? 'rgba(99, 102, 241, 0.25)' : '#e0e7ff',
                        }
                      ]}
                      onPress={() => handleSelectRecentPayee(payee)}
                    >
                      <MaterialCommunityIcons name="account-arrow-right-outline" size={14} color={colors.primary} />
                      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                        {payee.name || payee.upiId.split('@')[0]}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            {/* PAYEE UPI ID / VPA */}
            <View style={{ marginBottom: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                  {t('dashboard.upiIdLabel') || 'Payee UPI ID / VPA'}
                </Text>
                <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                  (Optional if scanning)
                </Text>
              </View>
              <TextInput
                key={`upi-payee-${quickUpiHandleKey}`}
                defaultValue={upiPayeeId}
                onChangeText={handleUpiPayeeTextChange}
                placeholder={t('dashboard.upiIdPlaceholder') || 'e.g. merchant@upi or 9876543210@paytm (or leave blank)'}
                placeholderTextColor={colors.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                style={styles.upiInputBox}
              />

              {/* Validation Status Feedback */}
              {(() => {
                const status = getUpiValidationStatus(upiPayeeId);
                if (status === 'valid') {
                  return (
                    <View style={styles.upiValidationBox}>
                      <MaterialCommunityIcons name="check-circle" size={14} color="#10b981" />
                      <Text style={{ fontSize: 11, fontWeight: '700', color: '#10b981' }}>
                        {t('dashboard.validUpi') || 'Valid UPI ID format'}
                      </Text>
                    </View>
                  );
                }
                if (status === 'missing_handle') {
                  return (
                    <View style={styles.upiValidationBox}>
                      <MaterialCommunityIcons name="information" size={14} color="#f59e0b" />
                      <Text style={{ fontSize: 11, fontWeight: '600', color: '#f59e0b' }}>
                        {t('dashboard.missingHandleTip') || 'Tap a bank handle below to complete'}
                      </Text>
                    </View>
                  );
                }
                if (status === 'invalid') {
                  return (
                    <View style={styles.upiValidationBox}>
                      <MaterialCommunityIcons name="alert-circle-outline" size={14} color="#ef4444" />
                      <Text style={{ fontSize: 11, fontWeight: '600', color: '#ef4444' }}>
                        {t('dashboard.invalidUpiFormat') || 'Check for spaces or typos'}
                      </Text>
                    </View>
                  );
                }
                return (
                  <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 4 }}>
                    {t('dashboard.upiOptionalHint') || 'Optional if scanning QR or opening app directly'}
                  </Text>
                );
              })()}
              
              {/* Popular UPI Handles */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexDirection: 'row', marginTop: 6 }}>
                {POPULAR_UPI_HANDLES.map((handle) => (
                  <TouchableOpacity
                    key={handle}
                    activeOpacity={0.7}
                    style={styles.upiHandleChip}
                    onPress={() => handleApplyUpiHandle(handle)}
                  >
                    <Text style={styles.upiHandleChipText}>{handle}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            {/* PAYEE NAME (OPTIONAL) */}
            <View style={{ marginBottom: 12 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 6 }}>
                {t('dashboard.payeeNameLabel') || 'Payee Name (Optional)'}
              </Text>
              <TextInput
                key={`upi-payee-name-${quickUpiHandleKey}`}
                defaultValue={upiPayeeName}
                onChangeText={setUpiPayeeName}
                placeholder={t('dashboard.payeeNamePlaceholder') || 'e.g. Grocery Store, Rahul'}
                placeholderTextColor={colors.textMuted}
                autoCorrect={false}
                spellCheck={false}
                style={styles.upiInputBox}
              />
            </View>

            {/* AMOUNT */}
            <View style={{ marginBottom: 14 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 6 }}>
                {t('dashboard.amountLabel') || 'Amount'} *
              </Text>
              <View style={[
                styles.upiInputBox, 
                { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 }
              ]}>
                <Text style={{ fontSize: 24, fontWeight: '900', color: '#10b981', marginRight: 6 }}>
                  ₹
                </Text>
                <TextInput
                  key={`upi-amt-${quickUpiAmountKey}`}
                  defaultValue={upiAmount}
                  onChangeText={setUpiAmount}
                  placeholder="0.00"
                  placeholderTextColor={colors.textMuted}
                  keyboardType="decimal-pad"
                  autoCorrect={false}
                  spellCheck={false}
                  style={styles.upiAmountInput}
                />
              </View>

              {/* Quick Amount Add Pills */}
              <View style={{ flexDirection: 'row', marginTop: 8, flexWrap: 'wrap', gap: 6 }}>
                {[50, 100, 200, 500, 1000].map((amt) => (
                  <TouchableOpacity
                    key={amt}
                    activeOpacity={0.7}
                    style={styles.quickAmountBtn}
                    onPress={() => handleAddQuickAmount(amt)}
                  >
                    <Text style={styles.quickAmountBtnText}>+₹{amt}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* DEBITED FROM ACCOUNT */}
            <View style={{ marginBottom: 14 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 6 }}>
                {t('dashboard.paidFromAccount') || 'Paid From Account'} *
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexDirection: 'row' }}>
                {accounts.filter(a => a.type !== 'IOU').map((acc) => {
                  const isSelected = upiSelectedAccountId === acc.id;
                  return (
                    <TouchableOpacity
                      key={acc.id}
                      activeOpacity={0.8}
                      onPress={() => setUpiSelectedAccountId(acc.id)}
                      style={[
                        {
                          flexDirection: 'row',
                          alignItems: 'center',
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          borderRadius: 12,
                          marginRight: 8,
                          borderWidth: 1.5,
                          gap: 6,
                        },
                        isSelected ? {
                          backgroundColor: isDark ? '#6366f1' : colors.primary,
                          borderColor: isDark ? '#818cf8' : colors.primary,
                        } : {
                          backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
                          borderColor: colors.border,
                        }
                      ]}
                    >
                      <MaterialCommunityIcons 
                        name={acc.type === 'CASH' ? 'cash' : 'bank'} 
                        size={16} 
                        color={isSelected ? '#ffffff' : (isDark ? colors.text : colors.textSecondary)} 
                      />
                      <Text style={{
                        fontSize: 12,
                        fontWeight: '800',
                        color: isSelected ? '#ffffff' : colors.text
                      }}>
                        {acc.name}
                      </Text>
                      <Text style={{
                        fontSize: 11,
                        fontWeight: '700',
                        color: isSelected ? (isDark ? '#e0e7ff' : '#f0f0ff') : colors.textSecondary
                      }}>
                        ({formatAmount(acc.balance)})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {/* CATEGORY */}
            <View style={{ marginBottom: 14 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 6 }}>
                {t('dashboard.categoryLabel') || 'Category'}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexDirection: 'row' }}>
                {categories.map((cat) => {
                  const isSelected = upiSelectedCategoryId === cat.id;
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      activeOpacity={0.8}
                      onPress={() => setUpiSelectedCategoryId(cat.id)}
                      style={[
                        {
                          flexDirection: 'row',
                          alignItems: 'center',
                          paddingHorizontal: 10,
                          paddingVertical: 7,
                          borderRadius: 10,
                          marginRight: 8,
                          borderWidth: 1,
                          gap: 6,
                        },
                        isSelected ? {
                          backgroundColor: isDark ? '#6366f1' : colors.primary,
                          borderColor: isDark ? '#818cf8' : colors.primary,
                        } : {
                          backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
                          borderColor: colors.border,
                        }
                      ]}
                    >
                      <CategoryIcon 
                        icon={cat.icon || 'tag'} 
                        color={isSelected ? '#ffffff' : (cat.color || colors.primary)} 
                        size={14} 
                      />
                      <Text style={{
                        fontSize: 12,
                        fontWeight: '700',
                        color: isSelected ? '#ffffff' : colors.text
                      }}>
                        {cat.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {/* NOTE / REMARKS */}
            <View style={{ marginBottom: 14 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, marginBottom: 6 }}>
                {t('dashboard.noteLabel') || 'Note / Remarks'}
              </Text>
              <TextInput
                key={`upi-note-${quickUpiHandleKey}`}
                defaultValue={upiNote}
                onChangeText={setUpiNote}
                placeholder={t('dashboard.notePlaceholder') || 'e.g. Groceries, chai, lunch'}
                placeholderTextColor={colors.textMuted}
                autoCorrect={false}
                spellCheck={false}
                style={styles.upiInputBox}
              />
            </View>

            {/* DIRECT RECORD NOTICE */}
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              padding: 10,
              borderRadius: 10,
              backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ecfdf5',
              borderWidth: 1,
              borderColor: isDark ? 'rgba(16, 185, 129, 0.25)' : '#a7f3d0',
              marginBottom: 16,
              gap: 8,
            }}>
              <MaterialCommunityIcons name="check-decagram" size={18} color="#10b981" />
              <Text style={{ flex: 1, fontSize: 11, color: isDark ? '#d1fae5' : '#065f46', lineHeight: 15 }}>
                {t('dashboard.upiRecordNotice') || 'Will automatically record an expense in your account ledger once payment is launched.'}
              </Text>
            </View>

            {/* SUBMIT BUTTON */}
            <TouchableOpacity
              activeOpacity={0.8}
              disabled={isProcessingUpi}
              style={[
                styles.upiSubmitBtn,
                isProcessingUpi && { opacity: 0.7 }
              ]}
              onPress={handleExecuteUpiPayment}
            >
              {isProcessingUpi ? (
                <ActivityIndicator size="small" color="#ffffff" />
              ) : (
                <>
                  <MaterialCommunityIcons name="lightning-bolt" size={20} color="#ffffff" />
                  <Text style={styles.upiSubmitBtnText}>
                    {upiPayeeId.trim() 
                      ? (t('dashboard.payAndRecordBtn') || 'Pay via UPI & Save to Ledger')
                      : (t('dashboard.openAppAndSave') || 'Open UPI App & Save to Ledger')}
                  </Text>
                </>
              )}
            </TouchableOpacity>

            {/* QUICK DIRECT APP LAUNCHERS */}
            <View style={{ marginTop: 20, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border }}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: colors.textSecondary, letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 10 }}>
                {t('dashboard.openUpiAppDirectly') || 'Or launch installed app directly:'}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingBottom: 4 }}>
                {UPI_APPS.map((app) => (
                  <TouchableOpacity
                    key={app.id}
                    activeOpacity={0.7}
                    onPress={() => handleLaunchDirectUpiApp(app.id)}
                    style={{
                      minWidth: 74,
                      paddingHorizontal: 10,
                      alignItems: 'center',
                      justifyContent: 'center',
                      paddingVertical: 10,
                      borderRadius: 12,
                      backgroundColor: isDark ? colors.surfaceElevated : '#f3f4f6',
                      borderWidth: 1,
                      borderColor: colors.border,
                      gap: 4,
                    }}
                  >
                    <MaterialCommunityIcons name={app.icon as any} size={20} color={isDark ? colors.text : colors.primary} />
                    <Text style={{ fontSize: 10, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                      {app.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          </KeyboardAwareScrollView>
        </View>
      </Modal>

      {/* UPI QR SCANNER CAMERA MODAL */}
      <UpiQrScannerModal
        key={isQrScannerVisible ? 1 : 0}
        visible={isQrScannerVisible}
        onClose={() => setIsQrScannerVisible(false)}
        onScanSuccess={handleQrScanSuccess}
      />

      {/* PAYMENT VERIFICATION / UNDO BANNER */}
      {unverifiedTx && (
        <View style={[styles.unverifiedCard, { bottom: Math.max(insets.bottom, 16) + 84 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
              <MaterialCommunityIcons name="clock-outline" size={18} color="#10b981" />
              <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
                {t('dashboard.paymentVerifyTitle') || 'Did your payment succeed?'}
              </Text>
            </View>
          </View>
          <Text style={{ fontSize: 12, color: colors.textSecondary, marginBottom: 12 }}>
            ₹{unverifiedTx.amount} logged for {unverifiedTx.payee}. If payment canceled or UPI ID invalid, undo now.
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end' }}>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={handleUndoUnverifiedTx}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 7,
                borderRadius: 8,
                backgroundColor: isDark ? 'rgba(239, 68, 68, 0.2)' : '#fee2e2',
                borderWidth: 1,
                borderColor: isDark ? '#ef4444' : '#fca5a5',
              }}
            >
              <Text style={{ color: '#ef4444', fontSize: 12, fontWeight: '700' }}>
                {t('dashboard.deleteFromLedger') || 'Undo / Delete'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={handleConfirmUnverifiedTx}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 7,
                borderRadius: 8,
                backgroundColor: '#10b981',
              }}
            >
              <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '800' }}>
                {t('dashboard.keepInLedger') || 'Confirm'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
      
      {/* UPI PAYMENT RETURN CONFIRMATION MODAL */}
      <Modal
        visible={pendingConfirmation !== null}
        animationType="slide"
        transparent={true}
        onRequestClose={handleDiscardPendingPayment}
      >
        <Pressable style={styles.modalBackdrop} onPress={handleDiscardPendingPayment} />
        <View style={[styles.bottomSheetContainer, { paddingBottom: Math.max(insets.bottom, 24) }]}>
          <View style={styles.modalHandleBar} />

          <View style={{ alignItems: 'center', marginBottom: 16 }}>
            <View style={{
              width: 52,
              height: 52,
              borderRadius: 26,
              backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#d1fae5',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 10,
            }}>
              <MaterialCommunityIcons name="shield-check-outline" size={28} color="#10b981" />
            </View>
            <Text variant="titleMedium" style={{ fontWeight: '900', color: colors.text, fontSize: 18, textAlign: 'center' }}>
              {t('dashboard.confirmPaymentTitle') || 'Confirm UPI Payment'}
            </Text>
            <Text variant="bodySmall" style={{ color: colors.textSecondary, textAlign: 'center', marginTop: 3 }}>
              {t('dashboard.confirmPaymentSubtitle') || 'Did your payment succeed in your UPI app?'}
            </Text>
          </View>

          {pendingConfirmation && (
            <View style={{
              backgroundColor: isDark ? colors.surfaceElevated : '#f8fafc',
              borderRadius: 16,
              padding: 16,
              borderWidth: 1,
              borderColor: colors.border,
              marginBottom: 20,
            }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textSecondary }}>Amount</Text>
                <Text style={{ fontSize: 26, fontWeight: '900', color: '#10b981' }}>
                  ₹{pendingConfirmation.amount}
                </Text>
              </View>

              <View style={{ height: 1, backgroundColor: colors.border, marginBottom: 12 }} />

              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 12, color: colors.textSecondary }}>Payee</Text>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                    {pendingConfirmation.payeeName}
                  </Text>
                </View>
                {pendingConfirmation.upiId ? (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 12, color: colors.textSecondary }}>UPI ID</Text>
                    <Text style={{ fontSize: 12, color: colors.textMuted }}>
                      {pendingConfirmation.upiId}
                    </Text>
                  </View>
                ) : null}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 12, color: colors.textSecondary }}>Account</Text>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                    {pendingConfirmation.accountName}
                  </Text>
                </View>
                {pendingConfirmation.categoryName ? (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 12, color: colors.textSecondary }}>Category</Text>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                      {pendingConfirmation.categoryName}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
          )}

          {/* ACTION BUTTONS */}
          <View style={{ gap: 10 }}>
            {/* YES: ADD TO LEDGER */}
            <TouchableOpacity
              activeOpacity={0.8}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                paddingVertical: 14,
                borderRadius: 14,
                backgroundColor: '#10b981',
                gap: 8,
              }}
              onPress={handleConfirmAndSavePendingPayment}
            >
              <MaterialCommunityIcons name="check-bold" size={18} color="#ffffff" />
              <Text style={{ color: '#ffffff', fontSize: 15, fontWeight: '800' }}>
                {t('dashboard.confirmYes') || 'Yes, Add to Ledger'}
              </Text>
            </TouchableOpacity>

            {/* NO: FAILED / CANCELED */}
            <TouchableOpacity
              activeOpacity={0.8}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                paddingVertical: 12,
                borderRadius: 14,
                backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2',
                borderWidth: 1,
                borderColor: isDark ? 'rgba(239, 68, 68, 0.4)' : '#fca5a5',
                gap: 8,
              }}
              onPress={handleDiscardPendingPayment}
            >
              <MaterialCommunityIcons name="close-circle-outline" size={18} color="#ef4444" />
              <Text style={{ color: '#ef4444', fontSize: 14, fontWeight: '700' }}>
                {t('dashboard.confirmNo') || 'No, Payment Failed / Canceled'}
              </Text>
            </TouchableOpacity>

            {/* RETRY WITHOUT PRESET AMOUNT (For P2P GPay / PayZapp limit errors) */}
            {pendingConfirmation?.upiId ? (
              <TouchableOpacity
                activeOpacity={0.8}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  paddingVertical: 11,
                  borderRadius: 14,
                  backgroundColor: isDark ? 'rgba(99, 102, 241, 0.16)' : '#eef2ff',
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(129, 140, 248, 0.35)' : '#c7d2fe',
                  gap: 6,
                }}
                onPress={handleRetryPendingWithoutAmount}
              >
                <MaterialCommunityIcons name="refresh" size={16} color={isDark ? '#a5b4fc' : '#4f46e5'} />
                <Text style={{ color: isDark ? '#c7d2fe' : '#4338ca', fontSize: 13, fontWeight: '700' }}>
                  GPay / PayZapp Error? Retry Without Amount
                </Text>
              </TouchableOpacity>
            ) : null}

            {/* EDIT DETAILS */}
            <TouchableOpacity
              activeOpacity={0.7}
              style={{ alignItems: 'center', paddingVertical: 6 }}
              onPress={handleEditPendingPayment}
            >
              <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '700' }}>
                {t('dashboard.confirmEdit') || 'Edit Details'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* EDIT LAYOUT MODAL */}
      <Modal visible={isEditingLayout} animationType="fade" transparent={true} onRequestClose={() => setIsEditingLayout(false)}>
        <GestureHandlerRootView style={{ flex: 1 }}>
            <Pressable style={styles.modalBackdrop} onPress={() => setIsEditingLayout(false)} />
            <View style={[styles.bottomSheetContainer, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                <View style={styles.modalHandleBar} />
                <View style={styles.editLayoutHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <AppIcon3D name="tune" size="small" />
                        <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text }}>Customize Layout</Text>
                    </View>
                    <Text variant="labelSmall" style={{ color: colors.textSecondary, marginTop: 4 }}>Drag to reorder sections. Toggle display preferences.</Text>
                </View>
                
                {/* Account System Mode Selector */}
                <View style={styles.balanceModeContainer}>
                    <Text variant="labelSmall" style={styles.balanceModeTitle}>ACCOUNT SYSTEM DISPLAY</Text>
                    <View style={styles.balanceModeRow}>
                        <TouchableOpacity 
                            activeOpacity={0.7}
                            style={[styles.balanceModeBtn, accountSystemMode === 'SINGLE' && styles.balanceModeBtnActive]}
                            onPress={() => handleAccountSystemModeChange('SINGLE')}
                        >
                            <MaterialCommunityIcons name="wallet-outline" size={14} color={accountSystemMode === 'SINGLE' ? '#ffffff' : (isDark ? colors.text : colors.textSecondary)} />
                            <Text style={[styles.balanceModeText, accountSystemMode === 'SINGLE' && styles.balanceModeTextActive]} numberOfLines={1}>
                                Single Personal
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity 
                            activeOpacity={0.7}
                            style={[styles.balanceModeBtn, accountSystemMode === 'MULTIPLE' && styles.balanceModeBtnActive]}
                            onPress={() => handleAccountSystemModeChange('MULTIPLE')}
                        >
                            <MaterialCommunityIcons name="credit-card-multiple-outline" size={14} color={accountSystemMode === 'MULTIPLE' ? '#ffffff' : (isDark ? colors.text : colors.textSecondary)} />
                            <Text style={[styles.balanceModeText, accountSystemMode === 'MULTIPLE' && styles.balanceModeTextActive]} numberOfLines={1}>
                                Multiple Accounts
                            </Text>
                        </TouchableOpacity>
                    </View>

                    {accountSystemMode === 'MULTIPLE' && (
                        <View style={{ marginTop: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border }}>
                            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textSecondary, marginBottom: 6, textTransform: 'uppercase' }}>
                                Multiple Accounts Layout:
                            </Text>
                            <View style={styles.balanceModeRow}>
                                <TouchableOpacity 
                                    activeOpacity={0.7}
                                    style={[styles.balanceModeBtn, multipleAccountDisplay === 'COMBINED_TYPE' && styles.balanceModeBtnActive]}
                                    onPress={() => handleMultipleAccountDisplayChange('COMBINED_TYPE')}
                                >
                                    <MaterialCommunityIcons name="layers-outline" size={14} color={multipleAccountDisplay === 'COMBINED_TYPE' ? '#ffffff' : (isDark ? colors.text : colors.textSecondary)} />
                                    <Text style={[styles.balanceModeText, multipleAccountDisplay === 'COMBINED_TYPE' && styles.balanceModeTextActive]} numberOfLines={1}>
                                        Combine Bank & Cash
                                    </Text>
                                </TouchableOpacity>

                                <TouchableOpacity 
                                    activeOpacity={0.7}
                                    style={[styles.balanceModeBtn, multipleAccountDisplay === 'SEPARATE' && styles.balanceModeBtnActive]}
                                    onPress={() => handleMultipleAccountDisplayChange('SEPARATE')}
                                >
                                    <MaterialCommunityIcons name="view-grid-outline" size={14} color={multipleAccountDisplay === 'SEPARATE' ? '#ffffff' : (isDark ? colors.text : colors.textSecondary)} />
                                    <Text style={[styles.balanceModeText, multipleAccountDisplay === 'SEPARATE' && styles.balanceModeTextActive]} numberOfLines={1}>
                                        Separate Accounts
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    )}

                    <Text style={styles.balanceModeHint}>
                        {accountSystemMode === 'SINGLE' 
                            ? "Shows 1 unified Personal Account card with total combined funds." 
                            : multipleAccountDisplay === 'COMBINED_TYPE'
                            ? "Combines bank accounts into a Bank card and cash into a Cash card for clean visibility. Tap to view breakdown."
                            : "Shows separate individual cards for each of your bank and cash accounts (e.g. 2 Bank accounts)."}
                    </Text>
                    <TouchableOpacity 
                        style={{ marginTop: 8, alignSelf: 'center', flexDirection: 'row', alignItems: 'center' }}
                        onPress={() => {
                            setIsEditingLayout(false);
                            router.push(APP_ROUTES.MANAGE_ACCOUNTS);
                        }}
                    >
                        <MaterialCommunityIcons name="cog-outline" size={14} color={isDark ? colors.text : colors.primary} />
                        <Text style={{ fontSize: 11, fontWeight: '700', color: isDark ? colors.text : colors.primary, marginLeft: 4 }}>
                            Manage or Add Accounts
                        </Text>
                    </TouchableOpacity>
                </View>

                {/* Balance Display Mode Selector */}
                <View style={styles.balanceModeContainer}>
                    <Text variant="labelSmall" style={styles.balanceModeTitle}>TRANSACTION BALANCE SUBTEXT</Text>
                    {accountSystemMode === 'SINGLE' ? (
                        <View style={{ backgroundColor: isDark ? colors.surfaceElevated : '#ecfdf5', padding: 10, borderRadius: 8, borderWidth: 1, borderColor: isDark ? '#166534' : '#bbf7d0', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <MaterialCommunityIcons name="scale-balance" size={18} color={isDark ? '#4ade80' : '#16a34a'} />
                            <Text style={{ fontSize: 11, color: colors.text, flex: 1, fontWeight: '600' }}>
                                Single Account Mode: All transactions show Total Balance.
                            </Text>
                        </View>
                    ) : (
                        <>
                            <View style={styles.balanceModeRow}>
                                <TouchableOpacity 
                                    activeOpacity={0.7}
                                    style={[styles.balanceModeBtn, balanceDisplayMode === 'ACCOUNT' && styles.balanceModeBtnActive]}
                                    onPress={() => handleBalanceDisplayModeChange('ACCOUNT')}
                                >
                                    <MaterialCommunityIcons name="wallet-outline" size={14} color={balanceDisplayMode === 'ACCOUNT' ? '#ffffff' : (isDark ? colors.text : colors.textSecondary)} />
                                    <Text style={[styles.balanceModeText, balanceDisplayMode === 'ACCOUNT' && styles.balanceModeTextActive]} numberOfLines={1} adjustsFontSizeToFit>
                                        Account
                                    </Text>
                                </TouchableOpacity>

                                <TouchableOpacity 
                                    activeOpacity={0.7}
                                    style={[styles.balanceModeBtn, balanceDisplayMode === 'TOTAL' && styles.balanceModeBtnActive]}
                                    onPress={() => handleBalanceDisplayModeChange('TOTAL')}
                                >
                                    <MaterialCommunityIcons name="scale-balance" size={14} color={balanceDisplayMode === 'TOTAL' ? '#ffffff' : (isDark ? colors.text : colors.textSecondary)} />
                                    <Text style={[styles.balanceModeText, balanceDisplayMode === 'TOTAL' && styles.balanceModeTextActive]} numberOfLines={1} adjustsFontSizeToFit>
                                        Bank + Cash
                                    </Text>
                                </TouchableOpacity>

                                <TouchableOpacity 
                                    activeOpacity={0.7}
                                    style={[styles.balanceModeBtn, balanceDisplayMode === 'TYPE_TOTAL' && styles.balanceModeBtnActive]}
                                    onPress={() => handleBalanceDisplayModeChange('TYPE_TOTAL')}
                                >
                                    <MaterialCommunityIcons name="bank-transfer" size={14} color={balanceDisplayMode === 'TYPE_TOTAL' ? '#ffffff' : (isDark ? colors.text : colors.textSecondary)} />
                                    <Text style={[styles.balanceModeText, balanceDisplayMode === 'TYPE_TOTAL' && styles.balanceModeTextActive]} numberOfLines={1} adjustsFontSizeToFit>
                                        Bank / Cash
                                    </Text>
                                </TouchableOpacity>
                            </View>
                            <Text style={styles.balanceModeHint}>
                                {balanceDisplayMode === 'ACCOUNT' 
                                    ? `Shows affected account & balance (e.g. HDFC: ${currencySymbol}12,500)` 
                                    : balanceDisplayMode === 'TOTAL' 
                                    ? `Shows total liquid balance (e.g. Total: ${currencySymbol}45,200)` 
                                    : `Shows total for Bank or Cash (e.g. Bank: ${currencySymbol}38,000 / Cash: ${currencySymbol}7,200)`}
                            </Text>
                        </>
                    )}
                </View>

                <View style={{ height: 260 }}>
                    <DraggableFlatList
                        data={layout}
                        onDragEnd={({ data }) => setLayout(data)}
                        keyExtractor={(item) => item.id}
                        showsVerticalScrollIndicator={false}
                        renderItem={({ item, drag, isActive }) => (
                            <ScaleDecorator>
                                <View style={[
                                    styles.editRow, 
                                    isActive && { 
                                        backgroundColor: isDark ? colors.surfaceElevated : '#f1f5f9', 
                                        borderColor: colors.primary, 
                                        elevation: 4,
                                        transform: [{ scale: 1.02 }] 
                                    }
                                ]}>
                                    <TouchableOpacity onLongPress={drag} delayLongPress={100} style={styles.dragHandle}>
                                        <MaterialCommunityIcons name="drag-horizontal" size={24} color={isActive ? (isDark ? '#818cf8' : colors.primary) : (isDark ? colors.textSecondary : '#64748b')} />
                                    </TouchableOpacity>
                                    <Text style={{ flex: 1, fontSize: 14, color: colors.text, fontWeight: '700', marginRight: 8 }} numberOfLines={1}>
                                        {item.title}
                                    </Text>
                                    <NativeSwitch
                                        value={item.visible}
                                        color={isDark ? '#6366f1' : colors.primary}
                                        onValueChange={(val) => {
                                            const newLayout = layout.map(w => w.id === item.id ? { ...w, visible: val } : w);
                                            setLayout(newLayout);
                                        }}
                                    />
                                </View>
                            </ScaleDecorator>
                        )}
                    />
                </View>
                <Button mode="contained" buttonColor={isDark ? '#6366f1' : colors.primary} textColor="#ffffff" style={{ marginTop: 12, borderRadius: 12 }} onPress={() => setIsEditingLayout(false)}>
                    Done
                </Button>
            </View>
        </GestureHandlerRootView>
      </Modal>

      {/* ACCOUNT SETUP / ONBOARDING MODAL */}
      <Modal 
        visible={isAccountSetupModalVisible} 
        animationType="slide" 
        transparent={true} 
        onRequestClose={() => {
            if (!isSavingSetup) {
                handleConfirmAccountSetup();
            }
        }}
      >
        <View style={styles.modalBackdrop} />
        <View style={[styles.bottomSheetContainer, { paddingBottom: Math.max(insets.bottom, 24) }]}>
            <View style={styles.modalHandleBar} />
            <View style={{ alignItems: 'center', marginBottom: 16 }}>
                <View style={{ marginBottom: 10 }}>
                    <AppIcon3D name="wallet" size="large" />
                </View>
                <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text, textAlign: 'center' }}>
                    Choose Your Account Setup
                </Text>
                <Text variant="bodySmall" style={{ color: colors.textSecondary, textAlign: 'center', marginTop: 4, paddingHorizontal: 12 }}>
                    How would you like to track your finances? You can change this layout anytime in Settings or Customize Layout.
                </Text>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: Math.min(360, windowHeight * 0.48) }}>
                {/* OPTION 1: SINGLE PERSONAL ACCOUNT */}
                <TouchableOpacity
                    activeOpacity={0.8}
                    style={[
                        styles.setupOptionCard,
                        setupSelectedMode === 'SINGLE' && styles.setupOptionCardActive,
                    ]}
                    onPress={() => setSetupSelectedMode('SINGLE')}
                >
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                        <MaterialCommunityIcons 
                            name={setupSelectedMode === 'SINGLE' ? 'radiobox-marked' : 'radiobox-blank'} 
                            size={22} 
                            color={setupSelectedMode === 'SINGLE' ? colors.primary : colors.textMuted} 
                        />
                        <View style={{ flex: 1 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>
                                    Single Personal Account
                                </Text>
                                <View style={{ backgroundColor: isDark ? colors.surfaceVariant : '#e0f2fe', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                                    <Text style={{ fontSize: 10, fontWeight: '700', color: isDark ? '#38bdf8' : '#0369a1' }}>
                                        Simple & Clean
                                    </Text>
                                </View>
                            </View>
                            <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4, lineHeight: 17 }}>
                                One unified balance for all your expenses and income. No need to choose between bank or cash when adding transactions.
                            </Text>
                        </View>
                    </View>
                </TouchableOpacity>

                {/* OPTION 2: MULTIPLE ACCOUNTS */}
                <TouchableOpacity
                    activeOpacity={0.8}
                    style={[
                        styles.setupOptionCard,
                        setupSelectedMode === 'MULTIPLE' && styles.setupOptionCardActive,
                    ]}
                    onPress={() => setSetupSelectedMode('MULTIPLE')}
                >
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
                        <MaterialCommunityIcons 
                            name={setupSelectedMode === 'MULTIPLE' ? 'radiobox-marked' : 'radiobox-blank'} 
                            size={22} 
                            color={setupSelectedMode === 'MULTIPLE' ? colors.primary : colors.textMuted} 
                        />
                        <View style={{ flex: 1 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>
                                    Multiple Accounts
                                </Text>
                                <View style={{ backgroundColor: isDark ? colors.surfaceVariant : '#fef3c7', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 }}>
                                    <Text style={{ fontSize: 10, fontWeight: '700', color: isDark ? '#fbbf24' : '#b45309' }}>
                                        Detailed
                                    </Text>
                                </View>
                            </View>
                            <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4, lineHeight: 17 }}>
                                Track individual bank accounts, cash, digital wallets, or credit cards separately. Displays your specific accounts directly on the dashboard.
                            </Text>

                            {/* Layout Selection */}
                            {setupSelectedMode === 'MULTIPLE' && (
                                <View style={{ marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderColor: colors.border }}>
                                    <Text style={{ fontSize: 11, fontWeight: 'bold', color: colors.textSecondary, marginBottom: 8, textTransform: 'uppercase' }}>
                                        Dashboard Visibility:
                                    </Text>
                                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                                        <Chip
                                            selected={setupMultipleDisplay === 'COMBINED_TYPE'}
                                            onPress={() => setSetupMultipleDisplay('COMBINED_TYPE')}
                                            style={[styles.filterChip, setupMultipleDisplay === 'COMBINED_TYPE' && { backgroundColor: colors.primary }]}
                                            textStyle={[styles.filterChipText, setupMultipleDisplay === 'COMBINED_TYPE' && { color: colors.onPrimary }]}
                                            icon="layers-outline"
                                        >
                                            Combine Bank & Cash
                                        </Chip>
                                        <Chip
                                            selected={setupMultipleDisplay === 'SEPARATE'}
                                            onPress={() => setSetupMultipleDisplay('SEPARATE')}
                                            style={[styles.filterChip, setupMultipleDisplay === 'SEPARATE' && { backgroundColor: colors.primary }]}
                                            textStyle={[styles.filterChipText, setupMultipleDisplay === 'SEPARATE' && { color: colors.onPrimary }]}
                                            icon="view-grid-outline"
                                        >
                                            Separate Accounts
                                        </Chip>
                                    </View>
                                </View>
                            )}

                            {/* Quick configuration if multiple chosen and 0 accounts exist */}
                            {setupSelectedMode === 'MULTIPLE' && realAccounts.length === 0 && (
                                <View style={{ marginTop: 4, paddingTop: 10, borderTopWidth: 1, borderColor: colors.border }}>
                                    <Text style={{ fontSize: 11, fontWeight: 'bold', color: colors.textSecondary, marginBottom: 8, textTransform: 'uppercase' }}>
                                        Initial Accounts:
                                    </Text>
                                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                                        <Chip
                                            selected={setupMultipleType === 'TWO_BANKS'}
                                            onPress={() => setSetupMultipleType('TWO_BANKS')}
                                            style={[styles.filterChip, setupMultipleType === 'TWO_BANKS' && { backgroundColor: colors.primary }]}
                                            textStyle={[styles.filterChipText, setupMultipleType === 'TWO_BANKS' && { color: colors.onPrimary }]}
                                            icon="bank"
                                        >
                                            2 Bank Accounts
                                        </Chip>
                                        <Chip
                                            selected={setupMultipleType === 'BANK_AND_CASH'}
                                            onPress={() => setSetupMultipleType('BANK_AND_CASH')}
                                            style={[styles.filterChip, setupMultipleType === 'BANK_AND_CASH' && { backgroundColor: colors.primary }]}
                                            textStyle={[styles.filterChipText, setupMultipleType === 'BANK_AND_CASH' && { color: colors.onPrimary }]}
                                            icon="cash-multiple"
                                        >
                                            Bank & Cash
                                        </Chip>
                                    </View>
                                    {setupMultipleType === 'TWO_BANKS' && (
                                        <View style={{ gap: 6, marginTop: 4 }}>
                                            <PaperInput
                                                key="setup-bank-1-two"
                                                label="Bank 1 Name"
                                                defaultValue={setupBank1Name}
                                                onChangeText={setSetupBank1Name}
                                                mode="outlined"
                                                dense
                                                placeholder="e.g. HDFC Bank"
                                                autoCorrect={false}
                                                spellCheck={false}
                                                style={{ fontSize: 13, backgroundColor: colors.surface }}
                                            />
                                            <PaperInput
                                                key="setup-bank-2-two"
                                                label="Bank 2 Name"
                                                defaultValue={setupBank2Name}
                                                onChangeText={setSetupBank2Name}
                                                mode="outlined"
                                                dense
                                                placeholder="e.g. SBI Bank"
                                                autoCorrect={false}
                                                spellCheck={false}
                                                style={{ fontSize: 13, backgroundColor: colors.surface }}
                                            />
                                        </View>
                                    )}
                                    {setupMultipleType === 'BANK_AND_CASH' && (
                                        <View style={{ marginTop: 4 }}>
                                            <PaperInput
                                                key="setup-bank-1-single"
                                                label="Bank Account Name"
                                                defaultValue={setupBank1Name}
                                                onChangeText={setSetupBank1Name}
                                                mode="outlined"
                                                dense
                                                placeholder="e.g. HDFC Bank"
                                                autoCorrect={false}
                                                spellCheck={false}
                                                style={{ fontSize: 13, backgroundColor: colors.surface }}
                                            />
                                        </View>
                                    )}
                                </View>
                            )}
                        </View>
                    </View>
                </TouchableOpacity>
            </ScrollView>

            <Button
                mode="contained"
                buttonColor={colors.primary}
                textColor={colors.onPrimary}
                loading={isSavingSetup}
                disabled={isSavingSetup}
                style={{ marginTop: 16, borderRadius: 12 }}
                onPress={handleConfirmAccountSetup}
            >
                Confirm Setup
            </Button>
        </View>
      </Modal>

      {/* ACCOUNT VIEW / DISPLAY MODE DROPDOWN MODAL */}
      <Modal
        visible={isAccountsViewMenuVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsAccountsViewMenuVisible(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setIsAccountsViewMenuVisible(false)} />
        <View style={[styles.bottomSheetContainer, { paddingBottom: Math.max(insets.bottom, 24) }]}>
            <View style={styles.modalHandleBar} />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <AppIcon3D name="wallet" size="small" />
                    <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text }}>
                        Account View Options
                    </Text>
                </View>
                <TouchableOpacity onPress={() => setIsAccountsViewMenuVisible(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                    <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
                </TouchableOpacity>
            </View>

            <View style={{ gap: 10 }}>
                {/* Option 1: Combined Bank & Cash */}
                <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={async () => {
                        setIsAccountsViewMenuVisible(false);
                        if (accountSystemMode === 'SINGLE') {
                            await handleAccountSystemModeChange('MULTIPLE');
                        }
                        await handleMultipleAccountDisplayChange('COMBINED_TYPE');
                    }}
                    style={[
                        styles.accountViewOptionItem,
                        accountSystemMode === 'MULTIPLE' && multipleAccountDisplay === 'COMBINED_TYPE' && styles.accountViewOptionActive,
                        { borderColor: isDark ? colors.border : '#e2e8f0', backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc' }
                    ]}
                >
                    <View style={[styles.accountViewIconCircle, { backgroundColor: colors.primary + '18' }]}>
                        <MaterialCommunityIcons name="layers-outline" size={20} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.accountViewOptionTitle, { color: colors.text }]}>
                            Combine Bank & Cash
                        </Text>
                        <Text style={[styles.accountViewOptionDesc, { color: colors.textSecondary }]}>
                            Aggregates balances into Bank & Cash cards with instant Transfer bridge
                        </Text>
                    </View>
                    {accountSystemMode === 'MULTIPLE' && multipleAccountDisplay === 'COMBINED_TYPE' && (
                        <MaterialCommunityIcons name="check-circle" size={20} color={colors.primary} />
                    )}
                </TouchableOpacity>

                {/* Option 2: Separate Accounts */}
                <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={async () => {
                        setIsAccountsViewMenuVisible(false);
                        if (accountSystemMode === 'SINGLE') {
                            await handleAccountSystemModeChange('MULTIPLE');
                        }
                        await handleMultipleAccountDisplayChange('SEPARATE');
                    }}
                    style={[
                        styles.accountViewOptionItem,
                        accountSystemMode === 'MULTIPLE' && multipleAccountDisplay === 'SEPARATE' && styles.accountViewOptionActive,
                        { borderColor: isDark ? colors.border : '#e2e8f0', backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc' }
                    ]}
                >
                    <View style={[styles.accountViewIconCircle, { backgroundColor: colors.primary + '18' }]}>
                        <MaterialCommunityIcons name="view-grid-outline" size={20} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.accountViewOptionTitle, { color: colors.text }]}>
                            Separate Accounts
                        </Text>
                        <Text style={[styles.accountViewOptionDesc, { color: colors.textSecondary }]}>
                            Shows individual cards for each of your bank and cash accounts
                        </Text>
                    </View>
                    {accountSystemMode === 'MULTIPLE' && multipleAccountDisplay === 'SEPARATE' && (
                        <MaterialCommunityIcons name="check-circle" size={20} color={colors.primary} />
                    )}
                </TouchableOpacity>

                {/* Option 3: Single Personal Account Mode */}
                <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={async () => {
                        setIsAccountsViewMenuVisible(false);
                        await handleAccountSystemModeChange('SINGLE');
                    }}
                    style={[
                        styles.accountViewOptionItem,
                        accountSystemMode === 'SINGLE' && styles.accountViewOptionActive,
                        { borderColor: isDark ? colors.border : '#e2e8f0', backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc' }
                    ]}
                >
                    <View style={[styles.accountViewIconCircle, { backgroundColor: colors.primary + '18' }]}>
                        <MaterialCommunityIcons name="wallet-outline" size={20} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.accountViewOptionTitle, { color: colors.text }]}>
                            Single Personal Account
                        </Text>
                        <Text style={[styles.accountViewOptionDesc, { color: colors.textSecondary }]}>
                            Unifies all accounts into one single total personal balance
                        </Text>
                    </View>
                    {accountSystemMode === 'SINGLE' && (
                        <MaterialCommunityIcons name="check-circle" size={20} color={colors.primary} />
                    )}
                </TouchableOpacity>
            </View>

            <Divider style={{ marginVertical: 14, backgroundColor: colors.divider }} />

            <View style={{ flexDirection: 'row', gap: 10 }}>
                <Button
                    mode="outlined"
                    icon="cog-outline"
                    textColor={colors.primary}
                    style={{ flex: 1, borderColor: colors.primary, borderRadius: 10 }}
                    onPress={() => {
                        setIsAccountsViewMenuVisible(false);
                        router.push(APP_ROUTES.MANAGE_ACCOUNTS);
                    }}
                >
                    Manage Accounts
                </Button>
                <Button
                    mode="contained"
                    buttonColor={colors.primary}
                    textColor={colors.onPrimary}
                    style={{ flex: 1, borderRadius: 10 }}
                    onPress={() => {
                        setIsAccountsViewMenuVisible(false);
                        router.push(APP_ROUTES.ADD_ACCOUNT);
                    }}
                >
                    + Add Account
                </Button>
            </View>
        </View>
      </Modal>

      {/* SINGLE ACCOUNT BREAKDOWN MODAL */}
      <Modal 
        visible={isSingleAccountModalVisible} 
        animationType="fade" 
        transparent={true} 
        onRequestClose={() => setIsSingleAccountModalVisible(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setIsSingleAccountModalVisible(false)} />
        <View style={styles.centerModalContainer}>
            <View style={{ alignItems: 'center', marginBottom: 16 }}>
                <View style={{ marginBottom: 10 }}>
                    <AppIcon3D name="wallet" size="large" />
                </View>
                <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text }}>
                    Personal Account
                </Text>
                <Text variant="headlineSmall" style={{ fontWeight: '900', color: colors.primary, marginTop: 4 }}>
                    {formatAmount(totalPersonalBalance)}
                </Text>
                <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                    Combined Total Balance • Single Mode
                </Text>
            </View>

            <View style={{ backgroundColor: colors.surfaceVariant, padding: 14, borderRadius: 12, marginBottom: 16, borderWidth: 1, borderColor: colors.border }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                    <MaterialCommunityIcons name="information-outline" size={16} color={colors.primary} />
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Single Account Mode Active</Text>
                </View>
                <Text style={{ fontSize: 12, color: colors.textSecondary, lineHeight: 18 }}>
                    All your finances and transactions are unified into this one single Total Balance. Individual account balances are hidden.
                </Text>
            </View>

            <View style={{ gap: 8, marginTop: 4 }}>
                <Button
                    mode="outlined"
                    textColor={colors.primary}
                    style={{ borderColor: colors.primary, borderRadius: 8 }}
                    icon="credit-card-multiple-outline"
                    onPress={async () => {
                        setIsSingleAccountModalVisible(false);
                        await handleAccountSystemModeChange('MULTIPLE');
                    }}
                >
                    Switch to Multiple Accounts Mode
                </Button>
                <Button
                    mode="text"
                    textColor={colors.textSecondary}
                    icon="cog-outline"
                    onPress={() => {
                        setIsSingleAccountModalVisible(false);
                        router.push(APP_ROUTES.MANAGE_ACCOUNTS);
                    }}
                >
                    Manage Accounts
                </Button>
                <Button
                    mode="contained"
                    buttonColor={colors.surfaceVariant}
                    textColor={colors.text}
                    onPress={() => setIsSingleAccountModalVisible(false)}
                    style={{ borderRadius: 8 }}
                >
                    Close
                </Button>
            </View>
        </View>
      </Modal>

      {/* ACCOUNT DETAIL MODAL (MULTIPLE ACCOUNTS MODE) */}
      <Modal 
        visible={selectedDetailAccount !== null} 
        animationType="fade" 
        transparent={true} 
        onRequestClose={() => setSelectedDetailAccount(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setSelectedDetailAccount(null)} />
        <View style={styles.centerModalContainer}>
            {selectedDetailAccount && (
                <>
                    <View style={{ alignItems: 'center', marginBottom: 16 }}>
                        <View style={{ marginBottom: 10 }}>
                            <AppIcon3D 
                                name={selectedDetailAccount.type === 'BANK' ? 'bank' : selectedDetailAccount.type === 'CASH' ? 'cash' : 'credit'} 
                                size="large" 
                            />
                        </View>
                        <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text }}>
                            {selectedDetailAccount.name}
                        </Text>
                        <View style={{ backgroundColor: isDark ? colors.surfaceVariant : '#f3f4f6', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, marginTop: 4 }}>
                            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textSecondary }}>
                                {selectedDetailAccount.type} ACCOUNT
                            </Text>
                        </View>
                        <Text variant="headlineSmall" style={{ fontWeight: '900', color: colors.text, marginTop: 8 }}>
                            {formatAmount(selectedDetailAccount.balance)}
                        </Text>
                    </View>

                    <View style={{ gap: 8, marginTop: 4 }}>
                        <Button
                            mode="contained"
                            buttonColor={colors.primary}
                            textColor={colors.onPrimary}
                            icon="filter-variant"
                            style={{ borderRadius: 8 }}
                            onPress={() => {
                                const accId = selectedDetailAccount.id;
                                setSelectedDetailAccount(null);
                                setAccountFilter(`ID:${accId}`);
                            }}
                        >
                            Filter Transactions
                        </Button>
                        <Button
                            mode="outlined"
                            textColor={colors.primary}
                            icon="swap-horizontal"
                            style={{ borderColor: colors.border, borderRadius: 8 }}
                            onPress={() => {
                                setSelectedDetailAccount(null);
                                router.push(APP_ROUTES.ADD_TRANSFER);
                            }}
                        >
                            Transfer Funds
                        </Button>
                        <Button
                            mode="outlined"
                            textColor={colors.primary}
                            icon="scale-balance"
                            style={{ borderColor: colors.border, borderRadius: 8 }}
                            onPress={() => {
                                const acc = selectedDetailAccount;
                                setSelectedDetailAccount(null);
                                router.push({ pathname: APP_ROUTES.BALANCE_FIX, params: { accountId: String(acc.id) } });
                            }}
                        >
                            Fix Balances & History
                        </Button>
                        <Button
                            mode="text"
                            textColor={colors.textSecondary}
                            icon="pencil-outline"
                            onPress={() => {
                                setSelectedDetailAccount(null);
                                router.push(APP_ROUTES.MANAGE_ACCOUNTS);
                            }}
                        >
                            Edit / Manage Accounts
                        </Button>
                        <Button
                            mode="text"
                            textColor={colors.textMuted}
                            onPress={() => setSelectedDetailAccount(null)}
                        >
                            Close
                        </Button>
                    </View>
                </>
            )}
        </View>
      </Modal>

      {/* BANK / CASH / CREDIT BREAKDOWN MODAL */}
      <Modal visible={balanceBreakdownType !== null} animationType="fade" transparent={true} onRequestClose={() => setBalanceBreakdownType(null)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setBalanceBreakdownType(null)} />
        <View style={styles.centerModalContainer}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <AppIcon3D 
                        name={balanceBreakdownType === 'BANK' ? 'bank' : balanceBreakdownType === 'CASH' ? 'cash' : 'credit'} 
                        size="small" 
                    />
                    <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text }}>
                        {balanceBreakdownType === 'BANK' ? 'Bank Accounts' : balanceBreakdownType === 'CASH' ? 'Cash Accounts' : 'Credit Cards'}
                    </Text>
                </View>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textSecondary }}>
                    Total: {formatAmount(balanceBreakdownType === 'BANK' ? bankBalance : balanceBreakdownType === 'CASH' ? cashBalance : creditBalance)}
                </Text>
            </View>
            <ScrollView style={{ maxHeight: Math.min(300, windowHeight * 0.45) }} showsVerticalScrollIndicator={false}>
              {accounts.filter((a) => a.type === balanceBreakdownType).length === 0 ? (
                  <View style={{ paddingVertical: 20, alignItems: 'center' }}>
                      <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
                          No {balanceBreakdownType === 'BANK' ? 'bank' : balanceBreakdownType === 'CASH' ? 'cash' : 'credit'} accounts found.
                      </Text>
                  </View>
              ) : (
                  accounts.filter((a) => a.type === balanceBreakdownType).map((acc) => (
                      <View key={acc.id} style={{ paddingVertical: 2 }}>
                        <List.Item
                          title={acc.name}
                          titleStyle={{ fontSize: 14, color: colors.text, fontWeight: '600' }}
                          description="Tap to view details, filter or transfer"
                          descriptionStyle={{ fontSize: 11, color: colors.textSecondary }}
                          onPress={() => {
                            setBalanceBreakdownType(null);
                            setSelectedDetailAccount(acc);
                          }}
                          left={() => (
                            <View style={{ justifyContent: 'center', paddingRight: 6 }}>
                              <AppIcon3D 
                                name={balanceBreakdownType === 'BANK' ? 'bank' : balanceBreakdownType === 'CASH' ? 'cash' : 'credit'} 
                                size="small" 
                              />
                            </View>
                          )}
                          right={() => (
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                              <Text style={{ fontWeight: 'bold', alignSelf: 'center', fontSize: 15, color: colors.text }}>{formatAmount(acc.balance)}</Text>
                              <MaterialCommunityIcons name="chevron-right" size={16} color={colors.textMuted} />
                            </View>
                          )}
                        />
                      </View>
                  ))
              )}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
                <Button 
                    mode="outlined" 
                    icon="plus" 
                    textColor={colors.primary}
                    style={{ flex: 1, borderColor: colors.border, borderRadius: 8 }}
                    onPress={() => {
                        setBalanceBreakdownType(null);
                        router.push(APP_ROUTES.ADD_ACCOUNT);
                    }}
                >
                    Add Account
                </Button>
                <Button 
                    mode="contained" 
                    buttonColor={colors.surfaceVariant} 
                    textColor={colors.text} 
                    onPress={() => setBalanceBreakdownType(null)} 
                    style={{ borderRadius: 8 }}
                >
                    Close
                </Button>
            </View>
        </View>
      </Modal>

      {/* SMART FILTER MODAL */}
      <Modal visible={isFilterModalVisible} animationType="slide" transparent={true} onRequestClose={() => setIsFilterModalVisible(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setIsFilterModalVisible(false)} />
        <View style={styles.bottomSheetContainer}>
            <View style={styles.modalHandleBar} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                <AppIcon3D name="filter" size="small" />
                <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text }}>Transaction Filters</Text>
            </View>
            
            {accountSystemMode !== 'SINGLE' && (
                <>
                    <Text variant="labelMedium" style={{ color: colors.textSecondary, marginBottom: 8 }}>ACCOUNT FILTER</Text>
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
                        {['ALL', 'BANK', 'CASH'].map((type) => {
                            const isSelected = accountFilter === type;
                            return (
                                <Chip key={type} selected={isSelected} onPress={() => setAccountFilter(type as AccountFilter)}
                                    style={[styles.filterChip, isSelected && { backgroundColor: isDark ? '#6366f1' : colors.primary, borderColor: isDark ? '#818cf8' : colors.primary }]}
                                    textStyle={[styles.filterChipText, isSelected && { color: '#ffffff', fontWeight: '800' }]}>
                                    {type.charAt(0) + type.slice(1).toLowerCase()}
                                </Chip>
                            );
                        })}
                        {accountFilter.startsWith('ID:') && (() => {
                            const accId = parseInt(accountFilter.replace('ID:', ''), 10);
                            const acc = accountsMap.get(accId);
                            return acc ? (
                                <Chip selected onPress={() => setAccountFilter('ALL')} style={[styles.filterChip, { backgroundColor: isDark ? '#6366f1' : colors.primary, borderColor: isDark ? '#818cf8' : colors.primary }]} textStyle={[styles.filterChipText, { color: '#ffffff', fontWeight: '800' }]}>
                                    {acc.name} (Active)
                                </Chip>
                            ) : null;
                        })()}
                    </View>
                </>
            )}

            <Text variant="labelMedium" style={{ color: colors.textSecondary, marginBottom: 8 }}>TIME PERIOD</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
                {['DAY', 'WEEK', 'MONTH', 'CUSTOM'].map((type) => (
                    <Chip key={type} selected={timeFilter === type} onPress={() => {
                        const nextType = type as TimeFilter;
                        setTimeFilter(nextType);
                        if (nextType === 'MONTH') {
                            const now = new Date();
                            const hasCurrentMonth = transactions.some(t => {
                                const d = parseTxDate(t.date);
                                return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
                            });
                            if (!hasCurrentMonth && transactions.length > 0) {
                                let latest = parseTxDate(transactions[0].date);
                                transactions.forEach(t => {
                                    const d = parseTxDate(t.date);
                                    if (d > latest) latest = d;
                                });
                                setSelectedDate(new Date(latest.getFullYear(), latest.getMonth(), 1));
                            } else {
                                setSelectedDate(now);
                            }
                        } else if (nextType !== 'CUSTOM') {
                            setSelectedDate(new Date());
                        }
                    }}
                        style={[styles.filterChip, timeFilter === type && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                        textStyle={[styles.filterChipText, timeFilter === type && { color: colors.onPrimary, fontWeight: '800' }]}>
                        {type.charAt(0) + type.slice(1).toLowerCase()}
                    </Chip>
                ))}
            </View>


            {timeFilter === 'CUSTOM' && (
              <View style={styles.customDateRow}>
                <Button mode="outlined" compact onPress={() => setShowStartPicker(true)} textColor={colors.text} style={{ flex: 1, borderColor: colors.border }}>{formatDate(customStart.toISOString())}</Button>
                <Text style={{alignSelf: 'center', marginHorizontal: 8, color: colors.textSecondary}}>to</Text>
                <Button mode="outlined" compact onPress={() => setShowEndPicker(true)} textColor={colors.text} style={{ flex: 1, borderColor: colors.border }}>{formatDate(customEnd.toISOString())}</Button>
              </View>
            )}

            <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} style={{ marginTop: 12, borderRadius: 8 }} onPress={() => setIsFilterModalVisible(false)}>
                Apply Filters
            </Button>
        </View>
      </Modal>

      {/* TRANSACTION DETAILS MODAL */}
      <Modal visible={isTxDialogVisible} animationType="fade" transparent={true} onRequestClose={() => setIsTxDialogVisible(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setIsTxDialogVisible(false)} />
        <View style={styles.centerModalContainer}>
            <View style={{ backgroundColor: modalData?.headerBgColor, padding: 20, alignItems: 'center', borderTopLeftRadius: 20, borderTopRightRadius: 20, marginHorizontal: -20, marginTop: -20, marginBottom: 12 }}>
                <OverlapAvatar
                    category={modalData?.activeCategory}
                    isIou={modalData?.isIou}
                    iouType={modalData?.isIouTheyPaidForMe ? 'THEY_PAID' : modalData?.isIouPaidForThem ? 'I_PAID' : 'SETTLEMENT'}
                    size="large"
                    fallbackIcon={modalData?.iconName}
                    fallbackColor={modalData?.primaryColor}
                />
                <View style={{ backgroundColor: modalData?.typeBadgeBg, paddingHorizontal: 10, paddingVertical: 2, borderRadius: 10, marginBottom: 6 }}>
                    <Text style={{ fontSize: 10, fontWeight: 'bold', color: modalData?.typeBadgeColor, letterSpacing: 0.5 }}>
                        {modalData?.typeBadgeText}
                    </Text>
                </View>
                <Text variant="titleSmall" style={{ color: colors.text, fontWeight: 'bold', marginBottom: 2, textAlign: 'center' }}>
                    {animatingTx?.title}
                </Text>
                <Text variant="headlineMedium" style={{ color: modalData?.primaryColor, fontWeight: '900' }}>
                    {formatAmount(
                        animatingTx?.type === 'EXPENSE' ? -(animatingTx?.amount || 0) : (animatingTx?.amount || 0),
                        { prefixSign: animatingTx?.type === 'INCOME', forcedDecimals: 2 }
                    )}
                </Text>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: Math.min(380, windowHeight * 0.52) }}>
                <View style={{ gap: 10 }}>
                    <View style={styles.txDetailRow}>
                        <Text variant="labelSmall" style={styles.txDetailLabel}>Date & Time</Text>
                        <Text variant="bodySmall" style={styles.txDetailValue}>{animatingTx ? formatDateTime(animatingTx.date) : ''}</Text>
                    </View>
                    <Divider style={{ backgroundColor: colors.divider }} />

                    <View style={styles.txDetailRow}>
                        <Text variant="labelSmall" style={styles.txDetailLabel}>Transaction ID</Text>
                        <Text variant="bodySmall" style={[styles.txDetailValue, { fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', color: colors.textSecondary }]}>
                            #{animatingTx?.id}
                        </Text>
                    </View>
                    <Divider style={{ backgroundColor: colors.divider }} />
                    
                    {animatingTx?.type !== 'TRANSFER' && (modalData?.activeCategoryName || modalData?.activeCategory) && (
                        <>
                            <View style={styles.txDetailRow}>
                                <Text variant="labelSmall" style={styles.txDetailLabel}>Category</Text>
                                <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: modalData?.activeCategory?.color ? (modalData?.activeCategory?.color + (isDark ? '30' : '15')) : modalData?.headerBgColor, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 }}>
                                    {modalData?.activeCategory?.icon && (
                                        <View style={{ marginRight: 4 }}>
                                            <CategoryIcon 
                                                icon={modalData.activeCategory.icon} 
                                                size={14} 
                                                color={modalData.activeCategory.color || modalData.primaryColor} 
                                            />
                                        </View>
                                    )}
                                    <Text variant="labelSmall" style={{ fontWeight: 'bold', color: modalData?.activeCategory?.color || modalData?.primaryColor }}>
                                        {modalData?.activeCategoryName}
                                    </Text>
                                </View>
                            </View>
                            <Divider style={{ backgroundColor: colors.divider }} />
                        </>
                    )}

                    <View style={styles.txDetailRow}>
                        <Text variant="labelSmall" style={styles.txDetailLabel}>
                            {accountSystemMode === 'SINGLE'
                                ? 'Account'
                                : modalData?.isIouTheyPaidForMe 
                                ? 'Paid by (Friend)' 
                                : modalData?.isIouPaidForThem 
                                ? 'Paid From' 
                                : animatingTx?.type === 'TRANSFER' 
                                ? 'From Account' 
                                : 'Account'}
                        </Text>
                        <Text variant="bodySmall" style={styles.txDetailValue}>
                            {accountSystemMode === 'SINGLE'
                                ? (modalData?.isIouTheyPaidForMe ? `${modalData?.fromAccount} (on your behalf)` : 'Personal Account')
                                : `${modalData?.fromAccount}${modalData?.isIouTheyPaidForMe ? ' (on your behalf)' : ''}`}
                        </Text>
                    </View>

                    {modalData?.isIouTheyPaidForMe && (
                        <View style={{ marginTop: 4, padding: 10, borderRadius: 10, backgroundColor: isDark ? '#241a05' : '#fefce8', borderWidth: 1, borderColor: isDark ? '#78350f' : '#fef08a' }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                <MaterialCommunityIcons name="information" size={14} color="#d97706" />
                                <Text style={{ fontSize: 11, fontWeight: 'bold', color: isDark ? '#fbbf24' : '#b45309' }}>
                                    IOU & Expense Breakdown
                                </Text>
                            </View>
                            <Text style={{ fontSize: 11, color: isDark ? '#fef3c7' : '#78350f', lineHeight: 16 }}>
                                {`• Personal Expense: Counted under "${modalData?.activeCategoryName}" in Expense Analysis.`}{"\n"}
                                • IOU Debt: You now owe {modalData?.fromAccount} {formatAmount(animatingTx?.amount || 0)}.{"\n"}
                                • Accounts: {formatAmount(0)} (No bank or cash deduction).
                            </Text>
                        </View>
                    )}

                    {modalData?.isIouPaidForThem && (
                        <View style={{ marginTop: 4, padding: 10, borderRadius: 10, backgroundColor: isDark ? '#1e1b4b' : '#eef2ff', borderWidth: 1, borderColor: isDark ? '#3730a3' : '#c7d2fe' }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                                <MaterialCommunityIcons name="information" size={14} color="#6366f1" />
                                <Text style={{ fontSize: 11, fontWeight: 'bold', color: isDark ? '#818cf8' : '#4f46e5' }}>
                                    IOU Loan Breakdown
                                </Text>
                            </View>
                            <Text style={{ fontSize: 11, color: isDark ? '#c7d2fe' : '#3730a3', lineHeight: 16 }}>
                                • Personal Expense: NOT an expense (Excluded from analytics & category budgets).{"\n"}
                                • IOU Receivable: {modalData?.toAccount} now owes you {formatAmount(animatingTx?.amount || 0)}.{"\n"}
                                • Paid From: Deducted from {modalData?.fromAccount}.
                            </Text>
                        </View>
                    )}
                    
                    {accountSystemMode !== 'SINGLE' && animatingTx?.type === 'TRANSFER' && animatingTx?.to_account_id && (
                        <>
                            <Divider style={{ backgroundColor: colors.divider }} />
                            <View style={styles.txDetailRow}>
                                <Text variant="labelSmall" style={styles.txDetailLabel}>To Account</Text>
                                <Text variant="bodySmall" style={styles.txDetailValue}>{modalData?.toAccount}</Text>
                            </View>
                        </>
                    )}

                    {/* BALANCE IMPACT SECTION (Before & After) */}
                    {animatingTx && txBalanceMap[animatingTx.id] && (
                        <View style={{ marginTop: 6, backgroundColor: colors.surfaceVariant, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: colors.border }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 6 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                                    <MaterialCommunityIcons name="scale-balance" size={14} color={colors.primary} style={{ marginRight: 6 }} />
                                    <Text style={{ fontSize: 11, fontWeight: 'bold', color: colors.primary, letterSpacing: 0.5, textTransform: 'uppercase' }}>
                                        Balance Before & After
                                    </Text>
                                </View>
                                {animatingTx.affects_balance === 0 && (
                                    <View style={{ backgroundColor: isDark ? 'rgba(245,158,11,0.18)' : '#fef3c7', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>
                                        <Text style={{ fontSize: 9.5, fontWeight: '700', color: isDark ? '#fbbf24' : '#b45309' }}>
                                            Balance unchanged
                                        </Text>
                                    </View>
                                )}
                            </View>

                            {accountSystemMode === 'SINGLE' ? (
                                /* Total Personal Balance Impact for Single Mode */
                                <View style={{ marginBottom: 4 }}>
                                    <Text style={{ fontSize: 11, color: colors.textSecondary, fontWeight: '600', marginBottom: 4 }}>
                                        Total Balance
                                    </Text>
                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <View>
                                            <Text style={{ fontSize: 10, color: colors.textMuted }}>Before</Text>
                                            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textSecondary }}>
                                                {formatAmount(txBalanceMap[animatingTx.id].totalBalanceBefore)}
                                            </Text>
                                        </View>
                                        <View style={{ alignItems: 'center', paddingHorizontal: 6 }}>
                                            <MaterialCommunityIcons 
                                                name="arrow-right-thin" 
                                                size={20} 
                                                color={animatingTx.affects_balance === 0 ? colors.textMuted : animatingTx.type === 'EXPENSE' ? colors.error : colors.success} 
                                            />
                                            <Text style={{ fontSize: 9, fontWeight: 'bold', color: animatingTx.affects_balance === 0 ? colors.textMuted : animatingTx.type === 'EXPENSE' ? colors.error : colors.success }}>
                                                {animatingTx.affects_balance === 0
                                                    ? formatAmount(0)
                                                    : formatAmount(
                                                        animatingTx.type === 'EXPENSE' ? -animatingTx.amount : animatingTx.amount,
                                                        { prefixSign: animatingTx.type !== 'EXPENSE' }
                                                    )}
                                            </Text>
                                        </View>
                                        <View style={{ alignItems: 'flex-end' }}>
                                            <Text style={{ fontSize: 10, color: colors.textMuted }}>After</Text>
                                            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                                                {formatAmount(txBalanceMap[animatingTx.id].totalBalance)}
                                            </Text>
                                        </View>
                                    </View>
                                </View>
                            ) : (
                                <>
                                    {/* Affected Account Balance */}
                                    <View style={{ marginBottom: animatingTx.type === 'TRANSFER' ? 8 : 4 }}>
                                        <Text style={{ fontSize: 11, color: colors.textSecondary, fontWeight: '600', marginBottom: 4 }}>
                                            {modalData?.fromAccount}
                                        </Text>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <View>
                                                <Text style={{ fontSize: 10, color: colors.textMuted }}>Before</Text>
                                                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textSecondary }}>
                                                    {formatAmount(txBalanceMap[animatingTx.id].accountBalanceBefore)}
                                                </Text>
                                            </View>
                                            <View style={{ alignItems: 'center', paddingHorizontal: 6 }}>
                                                <MaterialCommunityIcons 
                                                    name="arrow-right-thin" 
                                                    size={20} 
                                                    color={animatingTx.affects_balance === 0 ? colors.textMuted : animatingTx.type === 'EXPENSE' || animatingTx.type === 'TRANSFER' ? colors.error : colors.success} 
                                                />
                                                <Text style={{ fontSize: 9, fontWeight: 'bold', color: animatingTx.affects_balance === 0 ? colors.textMuted : animatingTx.type === 'EXPENSE' || animatingTx.type === 'TRANSFER' ? colors.error : colors.success }}>
                                                    {animatingTx.affects_balance === 0
                                                        ? formatAmount(0)
                                                        : formatAmount(
                                                            animatingTx.type === 'EXPENSE' || animatingTx.type === 'TRANSFER' ? -animatingTx.amount : animatingTx.amount,
                                                            { prefixSign: !(animatingTx.type === 'EXPENSE' || animatingTx.type === 'TRANSFER') }
                                                        )}
                                                </Text>
                                            </View>
                                            <View style={{ alignItems: 'flex-end' }}>
                                                <Text style={{ fontSize: 10, color: colors.textMuted }}>After</Text>
                                                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                                                    {formatAmount(txBalanceMap[animatingTx.id].accountBalance)}
                                                </Text>
                                            </View>
                                        </View>
                                    </View>

                                    {/* To Account Balance if Transfer */}
                                    {animatingTx.type === 'TRANSFER' && txBalanceMap[animatingTx.id].toAccountBalance !== undefined && (
                                        <View style={{ marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.divider }}>
                                            <Text style={{ fontSize: 11, color: colors.textSecondary, fontWeight: '600', marginBottom: 4 }}>
                                                {modalData?.toAccount}
                                            </Text>
                                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                                <View>
                                                    <Text style={{ fontSize: 10, color: colors.textMuted }}>Before</Text>
                                                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textSecondary }}>
                                                        {formatAmount(txBalanceMap[animatingTx.id].toAccountBalanceBefore ?? 0)}
                                                    </Text>
                                                </View>
                                                <View style={{ alignItems: 'center', paddingHorizontal: 6 }}>
                                                    <MaterialCommunityIcons name="arrow-right-thin" size={20} color={animatingTx.affects_balance === 0 ? colors.textMuted : colors.success} />
                                                    <Text style={{ fontSize: 9, fontWeight: 'bold', color: animatingTx.affects_balance === 0 ? colors.textMuted : colors.success }}>
                                                        {animatingTx.affects_balance === 0 ? formatAmount(0) : formatAmount(animatingTx.amount, { prefixSign: true })}
                                                    </Text>
                                                </View>
                                                <View style={{ alignItems: 'flex-end' }}>
                                                    <Text style={{ fontSize: 10, color: colors.textMuted }}>After</Text>
                                                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                                                        {formatAmount(txBalanceMap[animatingTx.id].toAccountBalance ?? 0)}
                                                    </Text>
                                                </View>
                                            </View>
                                        </View>
                                    )}

                                    {/* Total Liquid Balance */}
                                    <View style={{ marginTop: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.divider, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <Text style={{ fontSize: 10, color: colors.textSecondary, fontWeight: '500' }}>Total (Bank+Cash)</Text>
                                        <Text style={{ fontSize: 11, color: colors.text, fontWeight: '600' }}>
                                            {formatAmount(txBalanceMap[animatingTx.id].totalBalanceBefore)} → {formatAmount(txBalanceMap[animatingTx.id].totalBalance)}
                                        </Text>
                                    </View>
                                </>
                            )}
                        </View>
                    )}
                    
                    {animatingTx?.notes && animatingTx.notes.trim() !== '' && (
                        <>
                            <Divider style={{ backgroundColor: colors.divider }} />
                            <View>
                                <Text variant="labelSmall" style={[styles.txDetailLabel, {marginBottom: 4}]}>Notes</Text>
                                <Text variant="bodyMedium" style={{ color: colors.text, fontStyle: 'italic', backgroundColor: colors.surfaceVariant, padding: 8, borderRadius: 8 }}>{`"${animatingTx.notes}"`}</Text>
                            </View>
                        </>
                    )}
                </View>

                {animatingTx?.image_uri && animatingTx.image_uri.trim() !== '' && (
                    <TouchableOpacity 
                        activeOpacity={0.8} 
                        style={{ marginTop: 16, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}
                        onPress={() => setIsFullScreenImageVisible(true)}
                    >
                        <Image source={{ uri: animatingTx.image_uri }} style={{ width: '100%', height: 160, backgroundColor: colors.surfaceVariant }} resizeMode="cover" />
                    </TouchableOpacity>
                )}
            </ScrollView>

            <View style={{ flexDirection: 'row', marginTop: 16 }}>
                <IconButton icon="trash-can-outline" iconColor={colors.error} size={20} style={{ backgroundColor: isDark ? '#450a0a' : '#ffebee', borderRadius: 8, margin: 0, marginRight: 12 }} onPress={() => handleDeleteTransaction(animatingTx!.id)} />
                <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} compact style={{ flex: 1, borderRadius: 8 }} onPress={() => {
                        setIsTxDialogVisible(false);
                        const navDelay = setTimeout(() => {
                            if (isMounted.current) {
                                const isIouTransfer = animatingTx?.type === 'TRANSFER' && modalData?.isIou;
                                const isIouAddTxLoan = isIouTransfer && modalData?.isIouPaidForThem && (Boolean(animatingTx?.category_id) || Boolean(animatingTx?.image_uri));

                                if (animatingTx?.type === 'TRANSFER' && !isIouAddTxLoan) {
                                    router.push({
                                        pathname: APP_ROUTES.ADD_TRANSFER,
                                        params: { transferId: String(animatingTx.id) },
                                    });
                                } else {
                                    router.push({
                                        pathname: APP_ROUTES.ADD_TRANSACTION,
                                        params: toRouteParams({
                                            transactionId: animatingTx?.id,
                                            isIou: !!modalData?.isIou,
                                        }),
                                    });
                                }
                            }
                        }, 50); 
                        timeoutRefs.current.push(navDelay);
                    }}>
                    Edit Transaction
                </Button>
            </View>
        </View>
      </Modal>

      {showStartPicker && ( 
          <NativeDateTimePicker 
              value={customStart} mode="date" display="default" 
              onValueChange={(_event, date) => { setShowStartPicker(false); if (date) setCustomStart(date); }} 
              onDismiss={() => setShowStartPicker(false)} 
          /> 
      )}
      {showEndPicker && ( 
          <NativeDateTimePicker 
              value={customEnd} mode="date" display="default" 
              onValueChange={(_event, date) => { setShowEndPicker(false); if (date) setCustomEnd(date); }} 
              onDismiss={() => setShowEndPicker(false)} 
          /> 
      )}

      {/* IOU ACCOUNT DETAILS MODAL */}
      <Modal visible={isIouModalVisible} animationType="slide" transparent={true} onRequestClose={() => setIsIouModalVisible(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setIsIouModalVisible(false)} />
        <View style={[styles.bottomSheetContainer, { paddingBottom: Math.max(insets.bottom, 24) }]}>
          <View style={styles.modalHandleBar} />
          
          {selectedIouAccount && (
            <>
              {/* Header with Person name and balance */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MaterialCommunityIcons name="account-circle" size={24} color={isDark ? '#818cf8' : '#6366f1'} />
                    <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text }}>{selectedIouAccount.name}</Text>
                  </View>
                  <Text variant="bodySmall" style={{ color: colors.textSecondary, marginTop: 2 }}>
                    {selectedIouAccount.balance > 0 
                      ? (t('transfer.theyOweYou') || 'They owe you') 
                      : selectedIouAccount.balance < 0 
                      ? (t('transfer.youOweThem') || 'You owe them') 
                      : (t('transfer.allSettledUp') || 'All settled up')}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ 
                    fontSize: 22, 
                    fontWeight: '900', 
                    color: selectedIouAccount.balance > 0 ? colors.success : selectedIouAccount.balance < 0 ? colors.error : colors.textMuted 
                  }}>
                    {formatAmount(selectedIouAccount.balance, { prefixSign: true })}
                  </Text>
                  <Text style={{ fontSize: 10, color: colors.textSecondary, fontWeight: 'bold', textTransform: 'uppercase' }}>
                    {t('transfer.outstandingDebt') || 'Current Balance'}
                  </Text>
                </View>
              </View>

              {/* Action Buttons for IOU Settlement / Transfer */}
              {Math.abs(selectedIouAccount.balance) > 0 ? (
                <View style={{ gap: 8, marginBottom: 16 }}>
                  {/* 1. Settle Full Option */}
                  <Button 
                    mode="contained" 
                    icon="check-circle-outline" 
                    buttonColor={colors.success} 
                    textColor="#fff"
                    style={{ borderRadius: 10 }}
                    contentStyle={{ paddingVertical: 2 }}
                    labelStyle={{ fontWeight: 'bold' }}
                    onPress={() => handleOpenIouTransfer(selectedIouAccount, 'settleFull')}
                  >
                    {`${t('transfer.settleFull')} (${formatAmount(Math.abs(selectedIouAccount.balance))})`}
                  </Button>

                  {/* 2. Secondary Row: Settle Partial & Lend / Borrow More */}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <Button 
                      mode="outlined" 
                      icon="swap-horizontal" 
                      textColor={isDark ? '#818cf8' : '#6366f1'}
                      style={{ flex: 1, borderColor: isDark ? '#818cf8' : '#6366f1', borderRadius: 10 }}
                      onPress={() => handleOpenIouTransfer(selectedIouAccount, 'settlePartial')}
                    >
                      {t('transfer.settlePartial')}
                    </Button>
                    
                    <Button 
                      mode="outlined" 
                      icon={selectedIouAccount.balance >= 0 ? "arrow-top-right" : "arrow-bottom-left"} 
                      textColor={isDark ? '#38bdf8' : '#0284c7'}
                      style={{ flex: 1, borderColor: isDark ? '#38bdf8' : '#0284c7', borderRadius: 10 }}
                      onPress={() => handleOpenIouTransfer(selectedIouAccount, 'addMore')}
                    >
                      {selectedIouAccount.balance >= 0 ? t('transfer.lendMore') : t('transfer.borrowMore')}
                    </Button>
                  </View>

                  {/* 3. Add Normal Transaction */}
                  <Button 
                    mode="text" 
                    icon="plus" 
                    textColor={colors.textSecondary}
                    compact
                    style={{ alignSelf: 'center', marginTop: 2 }}
                    onPress={() => {
                      setIsIouModalVisible(false);
                      const navDelay = setTimeout(() => {
                        if (isMounted.current) {
                          router.push({
                            pathname: APP_ROUTES.ADD_TRANSACTION,
                            params: { iouAccountId: String(selectedIouAccount.id) },
                          });
                        }
                      }, 100);
                      timeoutRefs.current.push(navDelay);
                    }}
                  >
                    + Add Transaction for {selectedIouAccount.name}
                  </Button>
                </View>
              ) : (
                <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
                  <Button 
                    mode="contained" 
                    icon="plus" 
                    buttonColor={isDark ? '#4f46e5' : '#6366f1'} 
                    textColor="#fff"
                    style={{ flex: 1, borderRadius: 10 }}
                    onPress={() => {
                      setIsIouModalVisible(false);
                      const navDelay = setTimeout(() => {
                        if (isMounted.current) {
                          router.push({
                            pathname: APP_ROUTES.ADD_TRANSACTION,
                            params: { iouAccountId: String(selectedIouAccount.id) },
                          });
                        }
                      }, 100);
                      timeoutRefs.current.push(navDelay);
                    }}
                  >
                    Add Transaction
                  </Button>
                  <Button 
                    mode="outlined" 
                    icon="arrow-top-right" 
                    textColor={isDark ? '#38bdf8' : '#0284c7'}
                    style={{ flex: 1, borderColor: isDark ? '#38bdf8' : '#0284c7', borderRadius: 10 }}
                    onPress={() => handleOpenIouTransfer(selectedIouAccount, 'addMore')}
                  >
                    {t('transfer.lendMore')}
                  </Button>
                </View>
              )}

              <Text variant="labelSmall" style={{ color: colors.textSecondary, fontWeight: 'bold', textTransform: 'uppercase', marginBottom: 8 }}>
                Transaction History ({iouTransactions.length})
              </Text>

              {/* Transaction list */}
              <ScrollView style={{ maxHeight: Math.min(260, windowHeight * 0.36) }} showsVerticalScrollIndicator={false}>
                {isIouLoading ? (
                  <View style={{ padding: 24, alignItems: 'center' }}>
                    <ActivityIndicator size="small" color={isDark ? '#818cf8' : '#6366f1'} />
                  </View>
                ) : iouTransactions.length === 0 ? (
                  <View style={{ padding: 24, alignItems: 'center' }}>
                    <MaterialCommunityIcons name="receipt" size={32} color={colors.textMuted} style={{ marginBottom: 6 }} />
                    <Text style={{ color: colors.textSecondary, fontSize: 13 }}>No transactions recorded for this person yet.</Text>
                  </View>
                ) : (
                  iouTransactions.map(tx => {
                    const isTransferToIou = tx.type === 'TRANSFER' && tx.to_account_id === selectedIouAccount.id;
                    const isExpenseOnIou = tx.type === 'EXPENSE' && tx.account_id === selectedIouAccount.id;
                    const isSettlement = tx.type === 'TRANSFER' && tx.account_id === selectedIouAccount.id;

                    let badgeLabel = 'Transaction';
                    let amountColor = colors.text;
                    let amountPrefix = '';

                    if (isTransferToIou) {
                      badgeLabel = 'I Paid for Them';
                      amountColor = colors.success;
                      amountPrefix = '+';
                    } else if (isExpenseOnIou) {
                      badgeLabel = 'They Paid for Me';
                      amountColor = colors.error;
                      amountPrefix = '-';
                    } else if (isSettlement) {
                      badgeLabel = 'Settlement';
                      amountColor = isDark ? '#818cf8' : '#6366f1';
                      amountPrefix = '-';
                    }

                    const txCat = tx.category_id ? categoriesMap.get(tx.category_id) : null;

                    return (
                      <View key={tx.id} style={{ 
                        flexDirection: 'row', 
                        justifyContent: 'space-between', 
                        alignItems: 'center', 
                        paddingVertical: 10, 
                        borderBottomWidth: StyleSheet.hairlineWidth, 
                        borderBottomColor: colors.border 
                      }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}>
                          <OverlapAvatar
                            category={txCat}
                            isIou={true}
                            iouType={isExpenseOnIou ? 'THEY_PAID' : isTransferToIou ? 'I_PAID' : 'SETTLEMENT'}
                            size="small"
                          />
                          <View style={{ flex: 1 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }} numberOfLines={1}>{tx.title}</Text>
                              {tx.is_ai_generated === 1 && (
                                <View style={[styles.aiLedgerBadge, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                                  <Text style={[styles.aiLedgerBadgeText, { color: isDark ? '#c084fc' : '#7c3aed' }]}>✨ AI</Text>
                                </View>
                              )}
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                              <Text style={{ fontSize: 10, color: isDark ? '#818cf8' : '#6366f1', fontWeight: 'bold' }}>{badgeLabel}</Text>
                              {txCat && (
                                <>
                                  <Text style={{ fontSize: 10, color: colors.textSecondary }}>•</Text>
                                  <Text style={{ fontSize: 10, color: txCat.color || colors.primary, fontWeight: '600' }}>{txCat.name}</Text>
                                </>
                              )}
                              <Text style={{ fontSize: 10, color: colors.textSecondary }}>•</Text>
                              <Text style={{ fontSize: 10, color: colors.textSecondary }}>{formatDate(tx.date)}</Text>
                            </View>
                          </View>
                        </View>
                        <Text style={{ fontSize: 14, fontWeight: '900', color: amountColor }}>
                          {formatAmount(
                            amountPrefix === '-' ? -tx.amount : tx.amount,
                            { prefixSign: amountPrefix === '+' }
                          )}
                        </Text>
                      </View>
                    );
                  })
                )}
              </ScrollView>

              <Button 
                mode="outlined" 
                textColor={colors.primary} 
                icon="book-open-page-variant-outline"
                style={{ marginTop: 10, borderColor: colors.primary, borderRadius: 12 }} 
                onPress={() => {
                  const targetId = selectedIouAccount.id;
                  setIsIouModalVisible(false);
                  const navTimer = setTimeout(() => {
                    if (isMounted.current) {
                      router.push({
                        pathname: APP_ROUTES.PERSON_LEDGER,
                        params: { accountId: String(targetId) },
                      });
                    }
                  }, 120);
                  timeoutRefs.current.push(navTimer);
                }}
              >
                Open Full 2-Column Ledger & Details
              </Button>

              <Button 
                mode="text" 
                textColor={colors.textSecondary} 
                style={{ marginTop: 4 }} 
                onPress={() => setIsIouModalVisible(false)}
              >
                Close
              </Button>
            </>
          )}
        </View>
      </Modal>

      {/* FULL SCREEN IMAGE MODAL */}
      <Modal visible={isFullScreenImageVisible} transparent={true} animationType="fade" onRequestClose={() => setIsFullScreenImageVisible(false)}>
          <View style={styles.fullScreenModalBackground}>
              <TouchableOpacity style={styles.closeModalArea} onPress={() => setIsFullScreenImageVisible(false)} />
              {animatingTx?.image_uri && (
                  <Image source={{ uri: animatingTx.image_uri }} style={styles.fullScreenImage} resizeMode="contain" />
              )}
              <IconButton 
                  icon="close" iconColor="#fff" size={30} 
                  style={styles.closeModalButton} 
                  onPress={() => setIsFullScreenImageVisible(false)} 
              />
          </View>
      </Modal>
      
      {/* SNOOZE / DELAY SCHEDULED PAYMENT MODAL */}
      <SnoozePaymentModal
          visible={snoozeModalVisible}
          onClose={() => setSnoozeModalVisible(false)}
          target={snoozeTarget}
          onConfirmDelay={handleConfirmSnooze}
          mode="pending"
      />

    </View>
  );
}