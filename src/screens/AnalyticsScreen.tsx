// src/screens/AnalyticsScreen.tsx
import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, Modal, Pressable, TextInput, useWindowDimensions } from 'react-native';
import { Text, Card, Divider, List, Button, Chip, Switch, ActivityIndicator, ProgressBar } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { PieChart, LineChart } from 'react-native-gifted-charts';
import DateTimePicker from '@react-native-community/datetimepicker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DraggableFlatList, { ScaleDecorator } from 'react-native-draggable-flatlist';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { getAllTransactions, getAccounts, getCategories, parseTxDate, getBudgetProgress, getCategoryBudgets } from '../database/services';
import { formatTxDate, getTxDateSeparatorLabel, loadStoredTimezone } from '../utils/dateUtils';
import { Transaction, Category, Account, BudgetPeriod, CategoryBudgetProgress, BudgetPeriodSummary } from '../types/database';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { OverlapAvatar } from '../components/OverlapAvatar';
import CategoryIcon from '../components/CategoryIcon';
import { AppIcon3D } from '../components/AppIcon3D';

type TimeFilter = "ALL" | "MONTH" | "WEEK" | "DAY" | "CUSTOM";
type AccountFilter = "ALL" | "BANK" | "CASH" | string;
type WidgetId = 'BUDGET' | 'WEALTH' | 'CHART' | 'TREND' | 'PEAK_DAY' | 'TOP_EXPENSES';
export type BalanceDisplayMode = 'ACCOUNT' | 'TOTAL' | 'TYPE_TOTAL';
export type AccountSystemMode = 'SINGLE' | 'MULTIPLE';

interface WidgetConfig {
    id: WidgetId;
    title: string;
    visible: boolean;
}

const DEFAULT_LAYOUT: WidgetConfig[] = [
    { id: 'BUDGET', title: 'Category Budgets', visible: true },
    { id: 'WEALTH', title: 'Cash Flow & Balances', visible: true },
    { id: 'CHART', title: 'Category Breakdown', visible: true },
    { id: 'TREND', title: 'Spending Trend', visible: true },
    { id: 'PEAK_DAY', title: 'Highest Spend Day', visible: true },
    { id: 'TOP_EXPENSES', title: 'Top Expenses', visible: true },
];

export type CategoryWidgetId = 
    | 'CONTROLS'
    | 'SUMMARY'
    | 'DISTRIBUTION'
    | 'CATEGORY_PILLS'
    | 'SORT'
    | 'CATEGORY_LIST';

export interface CategoryWidgetConfig {
    id: CategoryWidgetId;
    title: string;
    visible: boolean;
}

const DEFAULT_CATEGORY_LAYOUT: CategoryWidgetConfig[] = [
    { id: 'CONTROLS', title: 'Period, Type & Search', visible: true },
    { id: 'SUMMARY', title: 'Summary Stats Banner', visible: true },
    { id: 'DISTRIBUTION', title: 'Category Proportion Bar', visible: true },
    { id: 'CATEGORY_PILLS', title: 'Quick Category Filter Pills', visible: true },
    { id: 'SORT', title: 'Sort & Direction Bar', visible: true },
    { id: 'CATEGORY_LIST', title: 'Category Cards & Drilldown', visible: true },
];

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

const VIBRANT_PALETTE = [
    '#6200ee', '#dc2626', '#d97706', '#059669', '#0284c7', 
    '#7c3aed', '#db2777', '#0891b2', '#ca8a04', '#4f46e5',
    '#0d9488', '#e11d48', '#854d0e', '#475569'
];

const DARK_VIBRANT_PALETTE = [
    '#a78bfa', '#f87171', '#fbbf24', '#34d399', '#38bdf8', 
    '#c084fc', '#fb7185', '#22d3ee', '#facc15', '#818cf8',
    '#2dd4bf', '#f472b6', '#fb923c', '#94a3b8'
];

const getSafeCategoryColor = (color: string | undefined | null, isDark: boolean, fallback: string): string => {
    if (!color) return fallback;
    if (!isDark) return color;
    const clean = color.replace('#', '');
    if (clean.length === 6) {
        const r = parseInt(clean.substring(0, 2), 16);
        const g = parseInt(clean.substring(2, 4), 16);
        const b = parseInt(clean.substring(4, 6), 16);
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        if (lum < 0.28) {
            return fallback;
        }
    }
    return color;
};

const createAnalyticsStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    subHeaderArea: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 },
    subHeaderText: { color: colors.textSecondary, fontWeight: 'bold', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1 },
    editLayoutBtnSmall: { flexDirection: 'row', alignItems: 'center', backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, borderWidth: 1, borderColor: isDark ? colors.border : '#e0e7ff', gap: 5 },
    editLayoutText: { color: isDark ? colors.text : colors.primary, fontWeight: 'bold', fontSize: 12 },

    filterHeaderBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, paddingHorizontal: 16 },
    filterSectionTitle: { fontSize: 13, fontWeight: '800', color: colors.text, textTransform: 'uppercase', letterSpacing: 0.5 },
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

    filterSection: { paddingTop: 8, paddingBottom: 8 },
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
    customDateRow: { flexDirection: 'row', marginBottom: 16, justifyContent: 'center', gap: 8 },
    customDateBtn: { borderRadius: 8, backgroundColor: colors.surface, borderColor: isDark ? 'rgba(99, 102, 241, 0.35)' : '#e0e7ff', flex: 1 },

    wealthCard: { backgroundColor: colors.card, borderRadius: 20, padding: 16, marginBottom: 20, elevation: 2, borderWidth: 1, borderColor: isDark ? 'rgba(99, 102, 241, 0.3)' : '#e0e7ff', shadowColor: colors.primary, shadowOffset: { width: 0, height: 3 }, shadowOpacity: isDark ? 0.3 : 0.06, shadowRadius: 8 },
    wealthHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
    wealthTitle: { color: colors.textSecondary, fontWeight: 'bold', letterSpacing: 0.5 },
    growthPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
    growthText: { fontSize: 11, fontWeight: 'bold', marginLeft: 4 },
    wealthRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    wealthCol: { flex: 1 },
    wealthArrowCol: { flex: 0.5, alignItems: 'center', justifyContent: 'center' },
    wealthColRight: { flex: 1, alignItems: 'flex-end' },
    wealthLabel: { color: colors.textSecondary, marginBottom: 2 },
    wealthValue: { fontWeight: '900', color: colors.text, fontSize: 18 },

    cashFlowTopRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
    cashFlowPill: { flex: 1, paddingVertical: 8, paddingHorizontal: 8, borderRadius: 12, alignItems: 'center' },
    cashFlowPillLabel: { fontSize: 9, fontWeight: 'bold', color: colors.textSecondary, letterSpacing: 0.5 },
    cashFlowPillValue: { fontSize: 13, fontWeight: '900', marginTop: 2 },

    accountTypeContainer: { backgroundColor: colors.surfaceVariant, borderRadius: 14, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
    accountTypeHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
    typeIconCircle: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
    accountTypeName: { fontSize: 13, fontWeight: '700', color: colors.text, flexShrink: 1 },
    accountTypeSubtext: { fontSize: 10, color: colors.textSecondary, marginTop: 2 },
    accountTypeNet: { fontSize: 13, fontWeight: '800' },
    affectedTag: { backgroundColor: isDark ? colors.primaryLight : '#ede7f6', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8, marginLeft: 6, flexShrink: 0 },
    affectedTagText: { fontSize: 9, fontWeight: 'bold', color: colors.primary },

    dropdownContent: { borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: 12, paddingVertical: 4 },
    dropdownItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
    dropdownItemBorder: { borderTopWidth: 1, borderTopColor: colors.divider },
    accountDetailName: { fontSize: 12, fontWeight: '600', color: colors.text, flexShrink: 1 },
    accountDetailBalances: { fontSize: 10, color: colors.textSecondary, marginTop: 2 },
    accountDetailNet: { fontSize: 12, fontWeight: '700' },
    accountDetailFlow: { fontSize: 9, color: colors.textMuted, marginTop: 1 },
    activePill: { backgroundColor: isDark ? colors.primaryLight : '#ede7f6', paddingHorizontal: 5, paddingVertical: 1, borderRadius: 6, marginLeft: 6, flexShrink: 0 },
    activePillText: { fontSize: 8, fontWeight: 'bold', color: colors.primary },
    noAccountsText: { fontSize: 11, color: colors.textMuted, fontStyle: 'italic', paddingVertical: 8, textAlign: 'center' },

    budgetSavingsBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: isDark ? colors.surfaceVariant : '#f8f9fe',
        borderRadius: 14,
        padding: 10,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: colors.border,
    },
    budgetSavingsLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    budgetSavingsIcon: {
        width: 32,
        height: 32,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
    budgetSavingsTitle: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.text,
    },
    budgetSavingsSubtitle: {
        fontSize: 10,
        color: colors.textSecondary,
        marginTop: 2,
    },
    budgetSavingsBadge: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        marginLeft: 8,
    },
    budgetSavingsBadgeText: {
        fontSize: 10,
        fontWeight: '800',
    },
    
    sectionTitle: { fontWeight: 'bold', color: colors.textSecondary, marginBottom: 8, marginLeft: 4, letterSpacing: 0.5, textTransform: 'uppercase' },
    sectionTitleNoPad: { color: colors.textSecondary, fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: 0.5 },
    chartCard: { backgroundColor: colors.card, borderRadius: 20, marginBottom: 24, elevation: 1, overflow: 'visible', borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    
    listCard: { backgroundColor: colors.card, borderRadius: 20, marginBottom: 24, overflow: 'hidden', elevation: 1, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    transactionIconBox: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', marginRight: 10, alignSelf: 'center' },
    txBalanceSubtext: { fontSize: 11, color: colors.textSecondary, marginTop: 2, fontWeight: '500' },
    
    emptyStateContainer: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderRadius: 20, padding: 32, marginTop: 12, elevation: 1, marginHorizontal: 0, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    emptyIconCircle: { width: 80, height: 80, borderRadius: 40, backgroundColor: colors.surfaceVariant, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
    emptyStateTitle: { fontWeight: 'bold', color: colors.text, marginBottom: 8 },
    emptyStateText: { textAlign: 'center', color: colors.textSecondary, marginBottom: 4, lineHeight: 22 },

    modalBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
    bottomSheetContainer: { marginTop: 'auto', backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, elevation: 5, borderTopWidth: isDark ? 1 : 0, borderColor: colors.border },
    modalHandleBar: { width: 40, height: 4, backgroundColor: colors.border, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
    editLayoutHeader: { marginBottom: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
    editRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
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

    // --- Budget Progress Widget Styles ---
    budgetCard: { backgroundColor: colors.card, borderRadius: 20, padding: 16, marginBottom: 16, elevation: 1, borderWidth: 1, borderColor: colors.border },
    budgetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
    budgetHeaderLeft: { flexDirection: 'row', alignItems: 'center', flex: 1 },
    budgetHeaderIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
    budgetTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
    budgetSubtitle: { fontSize: 11, color: colors.textSecondary, marginTop: 1 },
    budgetManageBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, borderWidth: 1, borderColor: colors.border, backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff' },
    budgetManageText: { fontSize: 11, fontWeight: '700', color: colors.primary, marginRight: 2 },
    budgetCycleTabs: { flexDirection: 'row', gap: 6, marginBottom: 12 },
    budgetCycleChip: { flex: 1, paddingVertical: 5, alignItems: 'center', borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceVariant },
    budgetCycleChipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    budgetCycleChipText: { fontSize: 11, fontWeight: '700', color: colors.textSecondary },
    budgetCycleChipTextActive: { color: colors.onPrimary },
    budgetMainProgressRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
    budgetMainSpent: { fontSize: 13, fontWeight: '800', color: colors.text },
    budgetMainRemaining: { fontSize: 12, fontWeight: '700' },
    budgetMainProgressBar: { height: 9, borderRadius: 4.5, backgroundColor: isDark ? '#374151' : '#e5e7eb', marginBottom: 12 },
    budgetCategoryBarItem: { marginTop: 10 },
    budgetCategoryHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
    budgetCategoryNameRow: { flexDirection: 'row', alignItems: 'center', flex: 1 },
    budgetCategoryIconCircle: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginRight: 6 },
    budgetCategoryName: { fontSize: 12, fontWeight: '700', color: colors.text, maxWidth: 130 },
    budgetCategorySpent: { fontSize: 11, fontWeight: '700', color: colors.text },
    budgetCategoryRemainingBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, marginLeft: 6 },
    budgetCategoryRemainingText: { fontSize: 10, fontWeight: '700' },
    budgetCategoryProgressBar: { height: 6, borderRadius: 3, backgroundColor: isDark ? '#374151' : '#e5e7eb' },
    budgetExpandBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.divider },
    budgetExpandText: { fontSize: 11, fontWeight: '700', color: colors.primary, marginRight: 4 },
    budgetEmptyCard: { backgroundColor: colors.card, borderRadius: 16, padding: 16, marginBottom: 16, borderWidth: 1, borderColor: colors.border, alignItems: 'center' },
    budgetEmptyTitle: { fontSize: 14, fontWeight: '800', color: colors.text, marginTop: 8, marginBottom: 4 },
    budgetEmptyText: { fontSize: 12, color: colors.textSecondary, textAlign: 'center', marginBottom: 12, lineHeight: 16 },

    // --- Segmented Analytics Tab Bar ---
    analyticsTabBarContainer: {
        flexDirection: 'row',
        backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
        borderRadius: 14,
        padding: 4,
        marginHorizontal: 16,
        marginBottom: 10,
        borderWidth: 1,
        borderColor: colors.border,
    },
    analyticsTabBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 9,
        borderRadius: 10,
        gap: 6,
    },
    analyticsTabBtnActive: {
        backgroundColor: colors.card,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: isDark ? 0.3 : 0.08,
        shadowRadius: 3,
        elevation: 2,
    },
    analyticsTabText: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    analyticsTabTextActive: {
        color: colors.text,
        fontWeight: '800',
    },
    tabBadgePill: {
        paddingHorizontal: 6,
        paddingVertical: 1,
        borderRadius: 10,
        backgroundColor: isDark ? colors.surfaceVariant : '#e2e8f0',
    },
    tabBadgePillActive: {
        backgroundColor: isDark ? '#312e81' : '#ede9fe',
    },
    tabBadgeText: {
        fontSize: 10,
        fontWeight: '800',
        color: colors.textSecondary,
    },
    tabBadgeTextActive: {
        color: colors.primary,
    },

    // --- Category Analysis Screen Styles ---
    categoryControlsCard: {
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 12,
        marginBottom: 14,
        borderWidth: 1,
        borderColor: colors.border,
    },
    categorySearchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
        borderRadius: 10,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderWidth: 1,
        borderColor: colors.border,
        marginBottom: 10,
    },
    categorySearchInput: {
        flex: 1,
        fontSize: 13,
        color: colors.text,
        marginLeft: 8,
        padding: 0,
    },
    categoryTypeToggleRow: {
        flexDirection: 'row',
        backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
        borderRadius: 10,
        padding: 3,
        marginBottom: 10,
    },
    categoryTypeBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 7,
        borderRadius: 8,
        gap: 6,
    },
    categoryTypeBtnActive: {
        backgroundColor: colors.card,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: isDark ? 0.25 : 0.06,
        shadowRadius: 2,
        elevation: 1,
    },
    categoryTypeText: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    categoryTypeTextActive: {
        color: colors.text,
        fontWeight: '800',
    },
    categoryChipsScroll: {
        flexDirection: 'row',
        paddingBottom: 2,
        gap: 6,
    },
    categoryChipItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: isDark ? colors.surfaceVariant : '#ffffff',
        gap: 6,
    },
    categoryChipItemActive: {
        backgroundColor: colors.primary,
        borderColor: colors.primary,
    },
    categoryChipText: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    categoryChipTextActive: {
        color: '#ffffff',
    },

    // --- Category Period Pills ---
    categoryPeriodRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        marginBottom: 10,
    },
    categoryPeriodBtn: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 20,
        backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
        borderWidth: 1,
        borderColor: colors.border,
    },
    categoryPeriodBtnActive: {
        backgroundColor: colors.primary,
        borderColor: colors.primary,
    },
    categoryPeriodBtnText: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    categoryPeriodBtnTextActive: {
        color: '#ffffff',
        fontWeight: '800',
    },

    categorySortRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 10,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: colors.divider,
        flexWrap: 'wrap',
        gap: 6,
    },
    categorySortLabel: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.textSecondary,
        marginRight: 4,
    },
    categorySortBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 8,
        backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
        borderWidth: 1,
        borderColor: colors.border,
        gap: 4,
    },
    categorySortBtnActive: {
        backgroundColor: isDark ? '#312e81' : '#ede9fe',
        borderColor: isDark ? '#6366f1' : colors.primary,
    },
    categorySortBtnText: {
        fontSize: 10,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    categorySortBtnTextActive: {
        color: colors.primary,
        fontWeight: '800',
    },
    categoryDirectionBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 8,
        backgroundColor: isDark ? '#1e293b' : '#f8fafc',
        borderWidth: 1,
        borderColor: colors.primary,
        marginLeft: 'auto',
        gap: 4,
    },
    categoryDirectionBtnText: {
        fontSize: 10,
        fontWeight: '800',
        color: colors.primary,
    },

    // --- Category Summary Banner ---
    categorySummaryBanner: {
        flexDirection: 'row',
        backgroundColor: colors.card,
        borderRadius: 14,
        padding: 12,
        marginBottom: 14,
        borderWidth: 1,
        borderColor: colors.border,
        justifyContent: 'space-around',
    },
    categorySummaryCol: {
        alignItems: 'center',
        flex: 1,
    },
    categorySummaryLabel: {
        fontSize: 10,
        fontWeight: '700',
        color: colors.textSecondary,
        textTransform: 'uppercase',
        letterSpacing: 0.4,
        marginBottom: 3,
    },
    categorySummaryVal: {
        fontSize: 14,
        fontWeight: '800',
        color: colors.text,
    },

    // --- Category Cards ---
    categoryCardItem: {
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 14,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: colors.border,
    },
    categoryCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 10,
    },
    categoryIconWrapper: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 10,
    },
    categoryTitleRow: {
        flex: 1,
    },
    categoryCardName: {
        fontSize: 14,
        fontWeight: '800',
        color: colors.text,
        marginBottom: 2,
    },
    categoryCardShare: {
        fontSize: 11,
        color: colors.textSecondary,
        fontWeight: '600',
    },
    categoryCardAmountCol: {
        alignItems: 'flex-end',
    },
    categoryCardAmount: {
        fontSize: 15,
        fontWeight: '900',
    },
    categoryProgressBarBg: {
        height: 7,
        borderRadius: 3.5,
        backgroundColor: isDark ? '#374151' : '#e5e7eb',
        overflow: 'hidden',
        marginBottom: 8,
    },
    categoryProgressBarFill: {
        height: '100%',
        borderRadius: 3.5,
    },
    categoryMetricsRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 4,
    },
    categoryMetricText: {
        fontSize: 11,
        color: colors.textSecondary,
        fontWeight: '600',
    },
    categoryBudgetRow: {
        marginTop: 6,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: colors.divider,
    },
    categoryBudgetHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 4,
    },
    categoryBudgetText: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    categoryOverBudgetBadge: {
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: 6,
        backgroundColor: isDark ? '#450a0a' : '#fee2e2',
    },
    categoryOverBudgetText: {
        fontSize: 10,
        fontWeight: '800',
        color: colors.error,
    },
    categoryBudgetBarBg: {
        height: 5,
        borderRadius: 2.5,
        backgroundColor: isDark ? '#374151' : '#e5e7eb',
        overflow: 'hidden',
    },
    categoryBudgetBarFill: {
        height: '100%',
        borderRadius: 2.5,
    },
    categoryActionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 10,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: colors.divider,
    },
    catActionBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
        borderWidth: 1,
        borderColor: colors.border,
        gap: 4,
    },
    catActionBtnText: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.primary,
    },
    categoryTxAccordion: {
        marginTop: 10,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: colors.divider,
    },
    categoryTxItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 7,
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
    },
    categoryTxTitle: {
        fontSize: 12,
        fontWeight: '700',
        color: colors.text,
    },
    categoryTxSub: {
        fontSize: 10,
        color: colors.textSecondary,
        marginTop: 1,
    },
    categoryTxAmount: {
        fontSize: 12,
        fontWeight: '800',
    },
    catEmptyCard: {
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 24,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: colors.border,
        marginTop: 8,
    },
    catEmptyTitle: {
        fontSize: 15,
        fontWeight: '800',
        color: colors.text,
        marginTop: 10,
        marginBottom: 4,
    },
    catEmptyText: {
        fontSize: 12,
        color: colors.textSecondary,
        textAlign: 'center',
        lineHeight: 18,
    },

    // --- Category Proportion / Distribution Card ---
    categoryDistributionCard: {
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 12,
        marginBottom: 14,
        borderWidth: 1,
        borderColor: colors.border,
    },
    categoryDistributionHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 10,
    },
    categoryDistributionTitle: {
        fontSize: 12,
        fontWeight: '800',
        color: colors.text,
        letterSpacing: 0.3,
    },
    categoryDistributionSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
        fontWeight: '600',
    },
    categoryDistributionBar: {
        flexDirection: 'row',
        height: 10,
        borderRadius: 5,
        overflow: 'hidden',
        backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
        marginBottom: 10,
    },
    categoryDistributionLegend: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
    },
    categoryDistributionLegendItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
        borderWidth: 1,
        borderColor: colors.border,
        gap: 5,
    },
    categoryDistributionDot: {
        width: 7,
        height: 7,
        borderRadius: 3.5,
    },
    categoryDistributionLegendText: {
        fontSize: 11,
        color: colors.text,
        fontWeight: '600',
        maxWidth: 110,
    },
    categoryDistributionLegendShare: {
        fontSize: 11,
        fontWeight: '800',
    },

    // --- Category Quick Filter Pills Card ---
    categoryPillsCard: {
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 12,
        marginBottom: 14,
        borderWidth: 1,
        borderColor: colors.border,
    },
    categoryPillsSectionTitle: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.textSecondary,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },

    // --- Category Sort Card ---
    categorySortCard: {
        backgroundColor: colors.card,
        borderRadius: 16,
        padding: 10,
        marginBottom: 14,
        borderWidth: 1,
        borderColor: colors.border,
    },
    categorySortRowClean: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 6,
    },

    // --- Category Card Options (In Edit Layout Modal) ---
    categoryCardOptionsContainer: {
        marginBottom: 14,
        backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.border,
    },
    categoryCardOptionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },

    // --- Category Edit Layout Footer Button ---
    catEditLayoutFooterBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: 14,
        backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff',
        borderWidth: 1,
        borderColor: isDark ? colors.border : '#e0e7ff',
        marginTop: 6,
        marginBottom: 16,
        gap: 6,
    },
    catEditLayoutFooterText: {
        fontSize: 13,
        fontWeight: '700',
        color: isDark ? colors.text : colors.primary,
    },
});

interface AnalyticsTxRowProps {
  t: Transaction;
  fromAcc?: Account | null;
  category?: Category | null;
  balInfo?: {
    accountBalance: number;
    accountName: string;
    shortAccountName: string;
    totalBalance: number;
    typeTotalBalance: number;
    typeLabel: string;
  };
  balanceDisplayMode: BalanceDisplayMode;
  accountSystemMode?: AccountSystemMode;
  dateLabel?: string;
  showDivider: boolean;
  isPeakDay?: boolean;
}

const AnalyticsTxRow = React.memo(function AnalyticsTxRow({
  t,
  fromAcc,
  category,
  balInfo,
  balanceDisplayMode,
  accountSystemMode,
  dateLabel,
  showDivider,
  isPeakDay = false,
}: AnalyticsTxRowProps) {
  const { colors, isDark } = useAppTheme();
  const { formatAmount } = useCurrency();
  const styles = useMemo(() => createAnalyticsStyles(colors, isDark), [colors, isDark]);

  const isIou = fromAcc?.type === 'IOU';
  const isTheyPaidForMe = isIou && (t.type === 'EXPENSE' || t.type === 'INCOME');

  let desc = isPeakDay
    ? (category?.name || 'Uncategorized')
    : `${dateLabel ? dateLabel + ' • ' : ''}${category?.name || 'Uncategorized'}`;

  if (isTheyPaidForMe) {
    desc = isPeakDay
      ? `${category?.name || 'Uncategorized'} (${fromAcc?.name || 'IOU'} paid)`
      : `${dateLabel ? dateLabel + ' • ' : ''}${category?.name || 'Uncategorized'} (${fromAcc?.name || 'IOU'} paid)`;
  }

  return (
    <View key={t.id}>
      <List.Item
        title={t.title}
        titleNumberOfLines={1}
        description={desc}
        descriptionNumberOfLines={1}
        titleStyle={{ fontSize: 14, fontWeight: '700', color: colors.text }}
        descriptionStyle={{ fontSize: 11, color: colors.textSecondary }}
        style={{ paddingVertical: 6, paddingHorizontal: isPeakDay ? 16 : 12 }}
        left={() => (
          <OverlapAvatar
            category={category}
            isIou={isIou}
            iouType={isTheyPaidForMe ? 'THEY_PAID' : 'I_PAID'}
            size="small"
          />
        )}
        right={() => (
          <View style={{ alignItems: 'flex-end', justifyContent: 'center', maxWidth: 130, flexShrink: 0 }}>
            <Text style={{ fontWeight: '900', color: colors.error, fontSize: 14 }}>
              {formatAmount(-t.amount)}
            </Text>
            {balInfo !== undefined && (
              <Text style={styles.txBalanceSubtext} numberOfLines={1}>
                {accountSystemMode === 'SINGLE'
                  ? `Total: ${formatAmount(balInfo.totalBalance)}`
                  : balanceDisplayMode === 'ACCOUNT'
                  ? `${balInfo.shortAccountName}: ${formatAmount(balInfo.accountBalance)}`
                  : balanceDisplayMode === 'TOTAL'
                  ? `Total: ${formatAmount(balInfo.totalBalance)}`
                  : `${balInfo.typeLabel}: ${formatAmount(balInfo.typeTotalBalance)}`}
              </Text>
            )}
          </View>
        )}
      />
      {showDivider && (
        <Divider style={{ marginLeft: isPeakDay ? 60 : 56, backgroundColor: colors.divider }} />
      )}
    </View>
  );
});

export type CategorySortCriterion = 'AMOUNT' | 'MODIFIED' | 'DATE' | 'NAME';
export type CategorySortDirection = 'ASC' | 'DESC';
export type CategoryTimeFilter = 'ALL' | 'THIS_MONTH' | 'PAST_30_DAYS' | 'THIS_YEAR';

export default function AnalyticsScreen({ navigation }: any) {
    const { colors, isDark } = useAppTheme();
    const { formatAmount, formatCompact } = useCurrency();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const { width: windowWidth } = useWindowDimensions();
    const chartWidth = Math.max(220, Math.min(windowWidth - 50, 620));
    const styles = useMemo(() => createAnalyticsStyles(colors, isDark), [colors, isDark]);
    const [isLoading, setIsLoading] = useState(true);
    const [transactions, setTransactions] = useState<Transaction[]>([]);
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    
    const [layout, setLayout] = useState<WidgetConfig[]>(DEFAULT_LAYOUT);
    const [isEditingLayout, setIsEditingLayout] = useState(false);
    const [categoryLayout, setCategoryLayout] = useState<CategoryWidgetConfig[]>(DEFAULT_CATEGORY_LAYOUT);
    const [isEditingCategoryLayout, setIsEditingCategoryLayout] = useState(false);
    const [showCardMetrics, setShowCardMetrics] = useState(true);
    const [showCardActions, setShowCardActions] = useState(true);
    const [balanceDisplayMode, setBalanceDisplayMode] = useState<BalanceDisplayMode>('ACCOUNT');
    const [accountSystemMode, setAccountSystemMode] = useState<AccountSystemMode>('MULTIPLE');
    const [isBankExpanded, setIsBankExpanded] = useState(false);
    const [isCashExpanded, setIsCashExpanded] = useState(false);

    const [timeFilter, setTimeFilter] = useState<TimeFilter>("MONTH");
    const [accountFilter, setAccountFilter] = useState<AccountFilter>("ALL");
    const [isFilterModalVisible, setIsFilterModalVisible] = useState(false);
    const [selectedDate, setSelectedDate] = useState(new Date()); 
    const [customStart, setCustomStart] = useState(new Date());
    const [customEnd, setCustomEnd] = useState(new Date());
    const [showStartPicker, setShowStartPicker] = useState(false);
    const [showEndPicker, setShowEndPicker] = useState(false);
    
    const [topExpensesLimit, setTopExpensesLimit] = useState<number>(5);

    // --- Budget Progress Widget State ---
    const [budgetPeriod, setBudgetPeriod] = useState<BudgetPeriod>('MONTHLY');
    const [availableBudgetPeriods, setAvailableBudgetPeriods] = useState<BudgetPeriod[]>([]);
    const [budgetSummary, setBudgetSummary] = useState<BudgetPeriodSummary | null>(null);
    const [budgetItems, setBudgetItems] = useState<CategoryBudgetProgress[]>([]);
    const [isBudgetsExpanded, setIsBudgetsExpanded] = useState(false);
    // --- Category Analysis Tab State (Open-source Cashew / Paisa / Ivy Wallet inspired) ---
    const [analyticsTab, setAnalyticsTab] = useState<'OVERVIEW' | 'CATEGORY'>('OVERVIEW');
    const [categoryType, setCategoryType] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
    const [categoryTimeFilter, setCategoryTimeFilter] = useState<CategoryTimeFilter>('ALL');
    const [categorySortBy, setCategorySortBy] = useState<CategorySortCriterion>('AMOUNT');
    const [categorySortDirection, setCategorySortDirection] = useState<CategorySortDirection>('DESC');
    const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<number | null>(null);
    const [expandedCategoryId, setExpandedCategoryId] = useState<number | null>(null);
    const [categorySearchQuery, setCategorySearchQuery] = useState('');
    const [categorySearchKey, setCategorySearchKey] = useState(0);
    const [lastMonthSavingsInfo, setLastMonthSavingsInfo] = useState<{
        hasData: boolean;
        monthName: string;
        budget: number;
        spent: number;
        savings: number;
    } | null>(null);

    // --- Performance: O(1) Maps ---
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

    // --- OPTIMIZATION: Track mounted state ---
    const isMounted = useRef(true);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    // Load Layout & Balance Display Mode
    useEffect(() => {
        const loadLayout = async () => {
            try {
                const [savedLayout, savedCatLayout, savedMode, savedCardMetrics, savedCardActions] = await Promise.all([
                    AsyncStorage.getItem('@analytics_layout'),
                    AsyncStorage.getItem('@analytics_category_layout'),
                    AsyncStorage.getItem('@transaction_balance_mode'),
                    AsyncStorage.getItem('@analytics_cat_show_metrics'),
                    AsyncStorage.getItem('@analytics_cat_show_actions'),
                ]);
                if (savedMode && (savedMode === 'ACCOUNT' || savedMode === 'TOTAL' || savedMode === 'TYPE_TOTAL')) {
                    if (isMounted.current) setBalanceDisplayMode(savedMode as BalanceDisplayMode);
                }
                if (savedCardMetrics !== null && isMounted.current) {
                    setShowCardMetrics(savedCardMetrics === 'true');
                }
                if (savedCardActions !== null && isMounted.current) {
                    setShowCardActions(savedCardActions === 'true');
                }
                if (savedLayout && isMounted.current) {
                    let parsed: WidgetConfig[] = JSON.parse(savedLayout);
                    // Remove deprecated SUMMARY widget
                    parsed = parsed.filter((w: any) => w.id !== 'SUMMARY');
                    // Ensure BUDGET widget exists
                    if (!parsed.find((w: any) => w.id === 'BUDGET')) {
                        parsed.unshift({ id: 'BUDGET', title: 'Category Budgets', visible: true });
                    }
                    if (!parsed.find((w: any) => w.id === 'PEAK_DAY')) {
                        parsed.splice(4, 0, { id: 'PEAK_DAY', title: 'Highest Spend Day', visible: true });
                    }
                    parsed.forEach((w: any) => {
                        if (w.id === 'WEALTH') w.title = 'Cash Flow & Balances';
                        if (w.id === 'BUDGET') w.title = 'Category Budgets';
                    });
                    setLayout(parsed);
                }
                if (savedCatLayout && isMounted.current) {
                    let parsedCat: CategoryWidgetConfig[] = JSON.parse(savedCatLayout);
                    DEFAULT_CATEGORY_LAYOUT.forEach(defaultW => {
                        if (!parsedCat.find(w => w.id === defaultW.id)) {
                            parsedCat.push(defaultW);
                        }
                    });
                    setCategoryLayout(parsedCat);
                }
            } catch (e) { 
                if (isMounted.current) console.error("Failed to load layout", e); 
            }
        };
        loadLayout();
    }, []);

    useEffect(() => {
        AsyncStorage.setItem('@analytics_layout', JSON.stringify(layout));
    }, [layout]);

    useEffect(() => {
        AsyncStorage.setItem('@analytics_category_layout', JSON.stringify(categoryLayout));
    }, [categoryLayout]);

    const handleToggleCardMetrics = useCallback((val: boolean) => {
        setShowCardMetrics(val);
        AsyncStorage.setItem('@analytics_cat_show_metrics', String(val)).catch(() => {});
    }, []);

    const handleToggleCardActions = useCallback((val: boolean) => {
        setShowCardActions(val);
        AsyncStorage.setItem('@analytics_cat_show_actions', String(val)).catch(() => {});
    }, []);

    const handleBalanceDisplayModeChange = useCallback(async (mode: BalanceDisplayMode) => {
        setBalanceDisplayMode(mode);
        try {
            await AsyncStorage.setItem('@transaction_balance_mode', mode);
        } catch (e) {
            // ignore
        }
    }, []);

    const loadBudgetData = useCallback(async (targetPeriod?: BudgetPeriod, targetDate?: Date) => {
        try {
            const allBudgets = await getCategoryBudgets();
            const setPeriods = (['WEEKLY', 'MONTHLY', 'YEARLY'] as BudgetPeriod[]).filter(p =>
                allBudgets.some(b => b.period === p)
            );
            if (isMounted.current) {
                setAvailableBudgetPeriods(setPeriods);
            }

            if (setPeriods.length === 0) {
                if (isMounted.current) {
                    setBudgetSummary(null);
                    setBudgetItems([]);
                    setLastMonthSavingsInfo(null);
                }
                return;
            }

            // Determine active period
            const dateToUse = targetDate || selectedDate;
            let periodToUse = targetPeriod || budgetPeriod;

            // Auto-align budget period with time filter if not explicitly specified:
            if (!targetPeriod) {
                if (timeFilter === 'WEEK' && setPeriods.includes('WEEKLY')) {
                    periodToUse = 'WEEKLY';
                } else if (timeFilter === 'MONTH' && setPeriods.includes('MONTHLY')) {
                    periodToUse = 'MONTHLY';
                } else if (!setPeriods.includes(periodToUse)) {
                    periodToUse = setPeriods.includes('MONTHLY') ? 'MONTHLY' : setPeriods[0];
                }
            }

            if (isMounted.current) {
                setBudgetPeriod(periodToUse);
            }

            const data = await getBudgetProgress(periodToUse, dateToUse);
            if (isMounted.current) {
                setBudgetSummary(data.summary);
                setBudgetItems(data.items);
            }

            // Calculate last month savings according to budget
            if (setPeriods.includes('MONTHLY') && periodToUse === 'MONTHLY') {
                const prevMonthDate = new Date(dateToUse.getFullYear(), dateToUse.getMonth() - 1, 1);
                const prevMonthEnd = new Date(dateToUse.getFullYear(), dateToUse.getMonth(), 0, 23, 59, 59, 999);
                const prevMonthData = await getBudgetProgress('MONTHLY', prevMonthDate);

                // Check if any budget existed during that previous month (created on or before end of that month)
                const monthlyBudgets = await getCategoryBudgets('MONTHLY');
                const budgetExistedInPrevPeriod = monthlyBudgets.length > 0 && monthlyBudgets.some(b => {
                    if (!b.created_at) return true;
                    const createdDate = parseTxDate(b.created_at);
                    return !isNaN(createdDate.getTime()) && createdDate <= prevMonthEnd;
                });

                if (prevMonthData.summary.totalBudget > 0 && budgetExistedInPrevPeriod && prevMonthData.summary.totalSpent > 0) {
                    const savings = prevMonthData.summary.totalBudget - prevMonthData.summary.totalSpent;
                    if (savings > 0) {
                        if (isMounted.current) {
                            setLastMonthSavingsInfo({
                                hasData: true,
                                monthName: MONTH_NAMES[prevMonthDate.getMonth()],
                                budget: prevMonthData.summary.totalBudget,
                                spent: prevMonthData.summary.totalSpent,
                                savings,
                            });
                        }
                    } else {
                        if (isMounted.current) setLastMonthSavingsInfo(null);
                    }
                } else {
                    if (isMounted.current) setLastMonthSavingsInfo(null);
                }
            } else if (setPeriods.includes('WEEKLY') && periodToUse === 'WEEKLY') {
                const prevWeekDate = new Date(dateToUse.getTime() - 7 * 24 * 60 * 60 * 1000);
                const dayOfWeek = prevWeekDate.getDay();
                const distToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
                const prevWeekStart = new Date(prevWeekDate.getFullYear(), prevWeekDate.getMonth(), prevWeekDate.getDate() + distToMonday, 0, 0, 0, 0);
                const prevWeekEnd = new Date(prevWeekStart.getFullYear(), prevWeekStart.getMonth(), prevWeekStart.getDate() + 6, 23, 59, 59, 999);

                const prevWeekData = await getBudgetProgress('WEEKLY', prevWeekDate);

                const weeklyBudgets = await getCategoryBudgets('WEEKLY');
                const budgetExistedInPrevPeriod = weeklyBudgets.length > 0 && weeklyBudgets.some(b => {
                    if (!b.created_at) return true;
                    const createdDate = parseTxDate(b.created_at);
                    return !isNaN(createdDate.getTime()) && createdDate <= prevWeekEnd;
                });

                if (prevWeekData.summary.totalBudget > 0 && budgetExistedInPrevPeriod && prevWeekData.summary.totalSpent > 0) {
                    const savings = prevWeekData.summary.totalBudget - prevWeekData.summary.totalSpent;
                    if (savings > 0) {
                        if (isMounted.current) {
                            setLastMonthSavingsInfo({
                                hasData: true,
                                monthName: 'Last Week',
                                budget: prevWeekData.summary.totalBudget,
                                spent: prevWeekData.summary.totalSpent,
                                savings,
                            });
                        }
                    } else {
                        if (isMounted.current) setLastMonthSavingsInfo(null);
                    }
                } else {
                    if (isMounted.current) setLastMonthSavingsInfo(null);
                }
            } else {
                if (isMounted.current) setLastMonthSavingsInfo(null);
            }
        } catch (e) {
            if (isMounted.current) console.error("Budget Progress Error:", e);
        }
    }, [budgetPeriod, selectedDate, timeFilter]);

    const handleBudgetPeriodChange = useCallback((p: BudgetPeriod) => {
        setBudgetPeriod(p);
        loadBudgetData(p, selectedDate);
    }, [loadBudgetData, selectedDate]);

    // Automatically refresh budget progress when date, filter, or transactions change
    useEffect(() => {
        let active = true;
        const syncBudget = async () => {
            if (active) {
                await loadBudgetData();
            }
        };
        syncBudget();
        return () => {
            active = false;
        };
    }, [loadBudgetData, selectedDate, timeFilter, transactions]);

    // --- OPTIMIZATION: Removed timeFilter dependency to stop N+1 database queries! ---
    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            AsyncStorage.getItem('@transaction_balance_mode').then(savedMode => {
                if (isActive && isMounted.current && savedMode && (savedMode === 'ACCOUNT' || savedMode === 'TOTAL' || savedMode === 'TYPE_TOTAL')) {
                    setBalanceDisplayMode(savedMode as BalanceDisplayMode);
                }
            }).catch(() => {});
            AsyncStorage.getItem('@account_system_mode').then(savedAccMode => {
                if (isActive && isMounted.current && (savedAccMode === 'SINGLE' || savedAccMode === 'MULTIPLE')) {
                    setAccountSystemMode(savedAccMode as AccountSystemMode);
                }
            }).catch(() => {});
            const loadData = async () => {
                try {
                    await loadStoredTimezone();
                    const fetchedTxs = await getAllTransactions();
                    const fetchedAccs = await getAccounts();
                    const fetchedCats = await getCategories();
                    
                    if (isActive && isMounted.current) {
                        setTransactions(fetchedTxs);
                        setAccounts(fetchedAccs);
                        setCategories(fetchedCats);

                        // SMART INITIALIZATION: If user has recorded transactions but none in current month,
                        // auto-select the latest month so restored transactions immediately populate the pie chart & graphs!
                        if (fetchedTxs.length > 0) {
                            const now = new Date();
                            const currentMonthTxs = fetchedTxs.filter(t => {
                                const d = parseTxDate(t.date);
                                return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
                            });
                            if (currentMonthTxs.length === 0) {
                                let latest = parseTxDate(fetchedTxs[0].date);
                                fetchedTxs.forEach(t => {
                                    const d = parseTxDate(t.date);
                                    if (d > latest) latest = d;
                                });
                                setSelectedDate(new Date(latest.getFullYear(), latest.getMonth(), 1));
                            }
                        }
                    }
                } catch (error) {
                    if (isMounted.current) console.error("Analytics Load Error:", error);
                } finally {
                    if (isActive && isMounted.current) setIsLoading(false);
                }
            };
            loadData();
            loadBudgetData();
            return () => { isActive = false; };
        }, [loadBudgetData]) 
    );

    // --- OPTIMIZATION: Consolidated State Update to prevent Double Renders ---
    const handleTimeFilterChange = useCallback((type: TimeFilter) => {
        setTimeFilter(type);
        if (type === 'MONTH') {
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
        } else if (type === 'WEEK' || type === 'DAY') {
            const now = new Date();
            let hasCurrentPeriod = false;
            if (type === 'DAY') {
                hasCurrentPeriod = transactions.some(t => {
                    const d = parseTxDate(t.date);
                    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
                });
            } else if (type === 'WEEK') {
                const start = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000); start.setHours(0,0,0,0);
                hasCurrentPeriod = transactions.some(t => {
                    const d = parseTxDate(t.date);
                    return d >= start && d <= now;
                });
            }
            if (!hasCurrentPeriod && transactions.length > 0) {
                let latest = parseTxDate(transactions[0].date);
                transactions.forEach(t => {
                    const d = parseTxDate(t.date);
                    if (d > latest) latest = d;
                });
                setSelectedDate(latest);
            } else {
                setSelectedDate(now);
            }
        } else if (type !== 'CUSTOM' && type !== 'ALL') {
            setSelectedDate(new Date());
        }
    }, [transactions]);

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

    const formatDateStr = useCallback((dateString: string) => {
        return formatTxDate(dateString);
    }, []);

    const getDateSeparatorLabel = useCallback((dateString: string) => {
        return getTxDateSeparatorLabel(dateString);
    }, []);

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
        if (transactions.length === 0 || accounts.length === 0) return {};

        const sorted = [...transactions].sort((a, b) => {
            const da = parseTxDate(a.date).getTime();
            const db = parseTxDate(b.date).getTime();
            if (db !== da) return db - da;
            return (b.id || 0) - (a.id || 0);
        });

        const runningAcc: Record<number, number> = {};
        accounts.forEach(a => {
            runningAcc[a.id] = a.balance;
        });

        let runningTotal = 0;
        let runningBankTotal = 0;
        let runningCashTotal = 0;
        accounts.forEach(a => {
            if (a.type === 'BANK' || a.type === 'CASH') {
                runningTotal += a.balance;
            }
            if (a.type === 'BANK') runningBankTotal += a.balance;
            if (a.type === 'CASH') runningCashTotal += a.balance;
        });

        const map: Record<number, { 
            accountBalance: number; 
            accountName: string; 
            shortAccountName: string; 
            totalBalance: number;
            typeTotalBalance: number;
            typeLabel: string;
        }> = {};

        sorted.forEach(t => {
            const accId = t.account_id;
            const acc = accountsMap.get(accId);
            const accName = acc?.name || 'Account';
            const shortName = accName.length > 10 ? accName.slice(0, 9) + '…' : accName;
            const currentAccBal = runningAcc[accId] ?? 0;
            const currentTotalBal = runningTotal;

            let currentTypeTotal = currentAccBal;
            let typeLabel = shortName;
            if (acc?.type === 'BANK') {
                currentTypeTotal = runningBankTotal;
                typeLabel = 'Bank';
            } else if (acc?.type === 'CASH') {
                currentTypeTotal = runningCashTotal;
                typeLabel = 'Cash';
            } else if (acc?.type === 'CREDIT') {
                typeLabel = 'Credit';
            } else if (acc?.type === 'IOU') {
                typeLabel = 'IOU';
            }

            map[t.id] = {
                accountBalance: currentAccBal,
                accountName: accName,
                shortAccountName: shortName,
                totalBalance: currentTotalBal,
                typeTotalBalance: currentTypeTotal,
                typeLabel: typeLabel,
            };

            const rawType = String(t.type || '').trim().toUpperCase();
            const amt = Math.abs(Number(t.amount) || 0);
            const isLiquidAcc = acc && (acc.type === 'BANK' || acc.type === 'CASH');
            const toAcc = t.to_account_id ? accountsMap.get(t.to_account_id) : null;
            const isToLiquid = toAcc && (toAcc.type === 'BANK' || toAcc.type === 'CASH');

            if (rawType === 'EXPENSE' || rawType === 'DEBIT') {
                runningAcc[accId] = currentAccBal + amt;
                if (isLiquidAcc) runningTotal += amt;
                if (acc?.type === 'BANK') runningBankTotal += amt;
                if (acc?.type === 'CASH') runningCashTotal += amt;
            } else if (rawType === 'INCOME' || rawType === 'CREDIT') {
                runningAcc[accId] = currentAccBal - amt;
                if (isLiquidAcc) runningTotal -= amt;
                if (acc?.type === 'BANK') runningBankTotal -= amt;
                if (acc?.type === 'CASH') runningCashTotal -= amt;
            } else if (rawType === 'TRANSFER') {
                runningAcc[accId] = currentAccBal + amt;
                if (acc?.type === 'BANK') runningBankTotal += amt;
                if (acc?.type === 'CASH') runningCashTotal += amt;
                if (t.to_account_id) {
                    const toBal = runningAcc[t.to_account_id] ?? 0;
                    runningAcc[t.to_account_id] = toBal - amt;
                    if (toAcc?.type === 'BANK') runningBankTotal -= amt;
                    if (toAcc?.type === 'CASH') runningCashTotal -= amt;
                }
                if (isLiquidAcc && !isToLiquid) runningTotal += amt;
                else if (!isLiquidAcc && isToLiquid) runningTotal -= amt;
            }
        });

        return map;
    }, [transactions, accounts, accountsMap]);

    const isPrevDisabled = useMemo(() => {
        if (timeFilter === 'ALL') return true;
        const minD = new Date(minDate); minD.setHours(0,0,0,0);
        if (timeFilter === 'DAY') {
            const startOfDay = new Date(selectedDate); startOfDay.setHours(0,0,0,0);
            return startOfDay <= minD;
        } else if (timeFilter === 'WEEK') {
            const startOfWeek = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000); startOfWeek.setHours(0,0,0,0);
            return startOfWeek <= minD;
        } else if (timeFilter === 'MONTH') {
            return selectedDate.getFullYear() < minDate.getFullYear() || (selectedDate.getFullYear() === minDate.getFullYear() && selectedDate.getMonth() <= minDate.getMonth());
        }
        return false;
    }, [timeFilter, selectedDate, minDate]);

    const isNextDisabled = useMemo(() => {
        if (timeFilter === 'ALL') return true;
        const maxD = new Date(maxDate); maxD.setHours(23,59,59,999);
        if (timeFilter === 'DAY') {
            const startOfDay = new Date(selectedDate); startOfDay.setHours(0,0,0,0);
            return startOfDay >= maxD; 
        } else if (timeFilter === 'WEEK') {
            const endOfWeek = new Date(selectedDate); endOfWeek.setHours(23,59,59,999);
            return endOfWeek >= maxD;
        } else if (timeFilter === 'MONTH') {
            return selectedDate.getFullYear() > maxDate.getFullYear() || (selectedDate.getFullYear() === maxDate.getFullYear() && selectedDate.getMonth() >= maxDate.getMonth());
        }
        return false;
    }, [timeFilter, selectedDate, maxDate]);

    const getPeriodLabel = useCallback(() => {
        if (timeFilter === 'ALL') {
            return 'All Time';
        }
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

    const filteredTransactions = useMemo(() => {
        const selYear = selectedDate.getFullYear();
        const selMonth = selectedDate.getMonth();
        const selDateNum = selectedDate.getDate();

        let weekStart: Date | null = null;
        let weekEnd: Date | null = null;
        if (timeFilter === "WEEK") {
            weekStart = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000);
            weekStart.setHours(0, 0, 0, 0);
            weekEnd = new Date(selectedDate);
            weekEnd.setHours(23, 59, 59, 999);
        }

        let customStartDate: Date | null = null;
        let customEndDate: Date | null = null;
        if (timeFilter === "CUSTOM") {
            customStartDate = new Date(customStart);
            customStartDate.setHours(0, 0, 0, 0);
            customEndDate = new Date(customEnd);
            customEndDate.setHours(23, 59, 59, 999);
        }

        return transactions.filter(t => {
            const tDate = parseTxDate(t.date);
            let timeMatch = true;
            if (timeFilter === "DAY") {
                timeMatch = tDate.getFullYear() === selYear && tDate.getMonth() === selMonth && tDate.getDate() === selDateNum;
            } else if (timeFilter === "WEEK") {
                timeMatch = Boolean(weekStart && weekEnd && tDate >= weekStart && tDate <= weekEnd);
            } else if (timeFilter === "MONTH") {
                timeMatch = tDate.getMonth() === selMonth && tDate.getFullYear() === selYear;
            } else if (timeFilter === "CUSTOM") {
                timeMatch = Boolean(customStartDate && customEndDate && tDate >= customStartDate && tDate <= customEndDate);
            } else if (timeFilter === "ALL") {
                timeMatch = true;
            }
            if (!timeMatch) return false;

            if (accountFilter === 'ALL') return true;
            const acc = accountsMap.get(t.account_id);
            if (accountFilter === 'BANK') return acc?.type === 'BANK';
            if (accountFilter === 'CASH') return acc?.type === 'CASH';
            if (accountFilter.startsWith('ID:')) {
                const targetId = parseInt(accountFilter.replace('ID:', ''), 10);
                return t.account_id === targetId || t.to_account_id === targetId;
            }
            return true;
        });
    }, [transactions, timeFilter, customStart, customEnd, selectedDate, accountFilter, accountsMap]);

    // --- OPTIMIZATION: Single-Pass Array Calculation to stop 5x JS Thread Blocking! ---
    const { expenseTransactions, incomeTotal, expenseTotal, netFlow } = useMemo(() => {
        let income = 0; let expense = 0;
        const expenses: Transaction[] = [];
        
        filteredTransactions.forEach(t => {
            const rawType = String(t.type || '').trim().toUpperCase();
            const safeAmount = Math.abs(Number(t.amount) || 0);

            if (rawType === 'INCOME' || rawType === 'CREDIT') {
                income += safeAmount;
            } else if (rawType === 'EXPENSE' || rawType === 'DEBIT') {
                expense += safeAmount;
                expenses.push({ ...t, amount: safeAmount, type: 'EXPENSE' });
            }
        });

        return { 
            expenseTransactions: expenses, 
            incomeTotal: income, 
            expenseTotal: expense, 
            netFlow: income - expense, 
        };
    }, [filteredTransactions]);

    const { 
        openingBalance, 
        closingBalance, 
        growthPercentage,
        bankSummary,
        cashSummary,
    } = useMemo(() => {
        let currentTotalBal = 0;
        accounts.filter(a => a.type !== 'IOU').forEach(a => currentTotalBal += a.balance);

        let startOfPeriod = new Date(); let endOfPeriod = new Date();
        if (timeFilter === 'ALL') {
            startOfPeriod = new Date(minDate); startOfPeriod.setHours(0,0,0,0);
            endOfPeriod = new Date(maxDate); endOfPeriod.setHours(23,59,59,999);
        } else if (timeFilter === 'DAY') {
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

        const futureImpacts: Record<number, number> = {};
        const accountFlow: Record<number, {
            account: Account;
            opening: number;
            closing: number;
            cashIn: number;
            cashOut: number;
            net: number;
            isAffected: boolean;
            txCount: number;
        }> = {};

        accounts.forEach(a => {
            futureImpacts[a.id] = 0;
            accountFlow[a.id] = {
                account: a,
                opening: a.balance,
                closing: a.balance,
                cashIn: 0,
                cashOut: 0,
                net: 0,
                isAffected: false,
                txCount: 0,
            };
        });

        let totalFutureImpact = 0; 
        let totalPeriodImpact = 0;

        transactions.forEach(t => {
            const tDate = parseTxDate(t.date);
            const rawType = String(t.type || '').trim().toUpperCase();
            const safeAmount = Math.abs(Number(t.amount) || 0);

            const acc = accountsMap.get(t.account_id);
            const isLiquidAcc = acc && acc.type !== 'IOU';
            const toAcc = t.to_account_id ? accountsMap.get(t.to_account_id) : null;
            const isToLiquid = toAcc && toAcc.type !== 'IOU';

            let affectedTotal = 0;
            if (rawType === 'INCOME' || rawType === 'CREDIT') {
                if (isLiquidAcc) affectedTotal += safeAmount;
            } else if (rawType === 'EXPENSE' || rawType === 'DEBIT') {
                if (isLiquidAcc) affectedTotal -= safeAmount;
            } else if (rawType === 'TRANSFER') {
                if (isLiquidAcc && !isToLiquid) affectedTotal -= safeAmount;
                else if (!isLiquidAcc && isToLiquid) affectedTotal += safeAmount;
            }

            if (tDate > endOfPeriod) {
                totalFutureImpact += affectedTotal;

                if (rawType === 'INCOME' || rawType === 'CREDIT') {
                    if (futureImpacts[t.account_id] !== undefined) futureImpacts[t.account_id] += safeAmount;
                } else if (rawType === 'EXPENSE' || rawType === 'DEBIT') {
                    if (futureImpacts[t.account_id] !== undefined) futureImpacts[t.account_id] -= safeAmount;
                } else if (rawType === 'TRANSFER') {
                    if (futureImpacts[t.account_id] !== undefined) futureImpacts[t.account_id] -= safeAmount;
                    if (t.to_account_id && futureImpacts[t.to_account_id] !== undefined) {
                        futureImpacts[t.to_account_id] += safeAmount;
                    }
                }
            } else if (tDate >= startOfPeriod && tDate <= endOfPeriod) {
                totalPeriodImpact += affectedTotal;

                if (rawType === 'INCOME' || rawType === 'CREDIT') {
                    if (accountFlow[t.account_id]) {
                        accountFlow[t.account_id].cashIn += safeAmount;
                        accountFlow[t.account_id].txCount += 1;
                        accountFlow[t.account_id].isAffected = true;
                    }
                } else if (rawType === 'EXPENSE' || rawType === 'DEBIT') {
                    if (accountFlow[t.account_id]) {
                        accountFlow[t.account_id].cashOut += safeAmount;
                        accountFlow[t.account_id].txCount += 1;
                        accountFlow[t.account_id].isAffected = true;
                    }
                } else if (rawType === 'TRANSFER') {
                    if (accountFlow[t.account_id]) {
                        accountFlow[t.account_id].cashOut += safeAmount;
                        accountFlow[t.account_id].txCount += 1;
                        accountFlow[t.account_id].isAffected = true;
                    }
                    if (t.to_account_id && accountFlow[t.to_account_id]) {
                        accountFlow[t.to_account_id].cashIn += safeAmount;
                        accountFlow[t.to_account_id].txCount += 1;
                        accountFlow[t.to_account_id].isAffected = true;
                    }
                }
            }
        });

        accounts.forEach(a => {
            const item = accountFlow[a.id];
            const futureImp = futureImpacts[a.id] || 0;
            item.closing = a.balance - futureImp;
            item.net = item.cashIn - item.cashOut;
            item.opening = item.closing - item.net;
        });

        const closingBal = currentTotalBal - totalFutureImpact;
        const openingBal = closingBal - totalPeriodImpact; 
        const growth = openingBal !== 0 ? ((closingBal - openingBal) / Math.abs(openingBal)) * 100 : 0;

        const bankAccountsList = accounts
            .filter(a => a.type === 'BANK')
            .map(a => accountFlow[a.id])
            .filter(Boolean);

        const cashAccountsList = accounts
            .filter(a => a.type === 'CASH')
            .map(a => accountFlow[a.id])
            .filter(Boolean);

        const bankOpening = bankAccountsList.reduce((sum, item) => sum + item.opening, 0);
        const bankClosing = bankAccountsList.reduce((sum, item) => sum + item.closing, 0);
        const bankCashIn = bankAccountsList.reduce((sum, item) => sum + item.cashIn, 0);
        const bankCashOut = bankAccountsList.reduce((sum, item) => sum + item.cashOut, 0);
        const bankAffectedCount = bankAccountsList.filter(item => item.isAffected).length;

        const cashOpening = cashAccountsList.reduce((sum, item) => sum + item.opening, 0);
        const cashClosing = cashAccountsList.reduce((sum, item) => sum + item.closing, 0);
        const cashIn = cashAccountsList.reduce((sum, item) => sum + item.cashIn, 0);
        const cashOut = cashAccountsList.reduce((sum, item) => sum + item.cashOut, 0);
        const cashAffectedCount = cashAccountsList.filter(item => item.isAffected).length;

        return { 
            openingBalance: openingBal, 
            closingBalance: closingBal, 
            growthPercentage: growth,
            bankSummary: {
                opening: bankOpening,
                closing: bankClosing,
                cashIn: bankCashIn,
                cashOut: bankCashOut,
                net: bankClosing - bankOpening,
                accounts: bankAccountsList,
                affectedCount: bankAffectedCount
            },
            cashSummary: {
                opening: cashOpening,
                closing: cashClosing,
                cashIn: cashIn,
                cashOut: cashOut,
                net: cashClosing - cashOpening,
                accounts: cashAccountsList,
                affectedCount: cashAffectedCount
            }
        };
    }, [accounts, transactions, timeFilter, selectedDate, customStart, customEnd, minDate, maxDate]);

    // Now securely using the pre-filtered expense array!
    const categoryData = useMemo(() => {
        const totals: Record<number, number> = {};
        expenseTransactions.forEach(t => {
            const catId = t.category_id ? Number(t.category_id) : 0;
            const safeAmount = Math.abs(Number(t.amount) || 0);
            if (safeAmount > 0) {
                totals[catId] = (totals[catId] || 0) + safeAmount;
            }
        });
        const palette = isDark ? DARK_VIBRANT_PALETTE : VIBRANT_PALETTE;
        const data = Object.keys(totals).map((key, idx) => {
            const catId = Number(key);
            const cat = categoriesMap.get(catId);
            const fallbackColor = palette[idx % palette.length];
            const safeColor = getSafeCategoryColor(cat?.color, isDark, fallbackColor);
            return { 
                catId,
                value: totals[catId], 
                color: safeColor, 
                text: cat?.name || (catId === 0 ? 'Uncategorized' : `Category ${catId}`), 
                icon: cat?.icon || 'folder-outline' 
            };
        }).filter(d => d.value > 0).sort((a, b) => b.value - a.value);

        return data.length > 0 ? data : [{ catId: 0, value: 1, color: isDark ? colors.surfaceVariant : '#e5e7eb', text: 'No Data' }];
    }, [expenseTransactions, categoriesMap, isDark, colors]);

    const trendData = useMemo(() => {
        if (timeFilter === 'ALL') {
            const expensesByMonth: Record<string, { label: string; value: number }> = {};
            expenseTransactions.forEach(t => {
                const d = parseTxDate(t.date);
                const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                const label = `${MONTH_NAMES[d.getMonth()]} '${String(d.getFullYear()).slice(-2)}`;
                if (!expensesByMonth[key]) expensesByMonth[key] = { label, value: 0 };
                expensesByMonth[key].value += t.amount;
            });
            const sortedKeys = Object.keys(expensesByMonth).sort();
            const monthlyData = sortedKeys.map(k => ({
                label: expensesByMonth[k].label,
                value: expensesByMonth[k].value,
                dataPointText: expensesByMonth[k].value > 0 ? formatCompact(expensesByMonth[k].value) : '',
            }));
            if (monthlyData.length > 12) {
                monthlyData.forEach((pt, idx) => { if (idx % Math.ceil(monthlyData.length / 6) !== 0 && idx !== monthlyData.length - 1) pt.label = ''; });
            }
            return monthlyData.length > 0 ? monthlyData : [{ label: 'N/A', value: 0 }];
        }

        if (timeFilter === 'DAY') {
            const hourlyData = Array.from({length: 24}, (_, i) => ({ label: `${i}h`, value: 0, dataPointText: '' }));
            expenseTransactions.forEach(t => { const h = parseTxDate(t.date).getHours(); hourlyData[h].value += t.amount; });
            hourlyData.forEach(pt => { if (pt.value > 0) pt.dataPointText = formatCompact(pt.value); });
            hourlyData.forEach((pt, idx) => { if (idx % 6 !== 0 && idx !== 23) pt.label = ''; });
            return hourlyData;
        }

        let startDate = new Date(); let endDate = new Date();
        if (timeFilter === "WEEK") {
            startDate = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000); endDate = new Date(selectedDate);
        } else if (timeFilter === "MONTH") {
            startDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
            endDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 0);
            const now = new Date();
            if (selectedDate.getFullYear() === now.getFullYear() && selectedDate.getMonth() === now.getMonth()) {
                if (endDate > now) endDate = now;
            }
        } else if (timeFilter === "CUSTOM") {
            startDate = new Date(customStart); endDate = new Date(customEnd);
        }
        startDate.setHours(0,0,0,0);
        
        const expensesByDate: Record<string, number> = {};
        expenseTransactions.forEach(t => {
            const d = parseTxDate(t.date); d.setHours(0,0,0,0);
            expensesByDate[d.toISOString()] = (expensesByDate[d.toISOString()] || 0) + t.amount;
        });

        const continuousData = []; let currentDate = new Date(startDate);
        while (currentDate <= endDate) {
            const iso = currentDate.toISOString();
            const amount = expensesByDate[iso] || 0;
            const dd = String(currentDate.getDate()).padStart(2, '0');
            const mm = String(currentDate.getMonth() + 1).padStart(2, '0');
            continuousData.push({
                label: timeFilter === 'WEEK' ? `${dd}/${mm}` : dd, 
                value: amount,
                dataPointText: amount > 0 ? formatCompact(amount) : '',
            });
            currentDate.setDate(currentDate.getDate() + 1);
        }

        if (continuousData.length > 15) {
            continuousData.forEach((pt, idx) => { if (idx % Math.ceil(continuousData.length / 6) !== 0) pt.label = ''; });
        }
        return continuousData.length > 0 ? continuousData : [{ label: 'N/A', value: 0 }];
    }, [expenseTransactions, timeFilter, selectedDate, customStart, customEnd, minDate, maxDate, formatCompact]);

    const chartMaxValue = useMemo(() => {
        const peak = Math.max(...trendData.map(d => d.value), 100); return peak * 1.3; 
    }, [trendData]);

    const topExpenses = useMemo(() => {
        return [...expenseTransactions].sort((a, b) => b.amount - a.amount).slice(0, topExpensesLimit);
    }, [expenseTransactions, topExpensesLimit]);

    const peakDayInfo = useMemo(() => {
        if (expenseTransactions.length === 0) return null;

        const grouped: Record<string, { total: number, transactions: Transaction[], dateStr: string }> = {};
        expenseTransactions.forEach(t => {
            const d = parseTxDate(t.date);
            const dKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; 
            if (!grouped[dKey]) grouped[dKey] = { total: 0, transactions: [], dateStr: t.date };
            grouped[dKey].total += t.amount;
            grouped[dKey].transactions.push(t);
        });

        let maxKey = Object.keys(grouped)[0];
        for (const key in grouped) {
            if (grouped[key].total > grouped[maxKey].total) maxKey = key;
        }
        
        grouped[maxKey].transactions.sort((a,b) => b.amount - a.amount);
        return grouped[maxKey];
    }, [expenseTransactions]);

    // --- CATEGORY ANALYSIS DATA ENGINE (Cashew / Paisa / Ivy Wallet inspired) ---
    // Scoped transactions for Category Analysis (Defaults to All Time)
    const categoryTransactions = useMemo(() => {
        let list = transactions;
        const now = new Date();
        if (categoryTimeFilter === 'THIS_MONTH') {
            list = list.filter(t => {
                const d = parseTxDate(t.date);
                return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
            });
        } else if (categoryTimeFilter === 'PAST_30_DAYS') {
            const past30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
            past30.setHours(0, 0, 0, 0);
            list = list.filter(t => {
                const d = parseTxDate(t.date);
                return d >= past30;
            });
        } else if (categoryTimeFilter === 'THIS_YEAR') {
            list = list.filter(t => {
                const d = parseTxDate(t.date);
                return d.getFullYear() === now.getFullYear();
            });
        }
        if (accountFilter !== 'ALL') {
            list = list.filter(t => {
                const acc = accountsMap.get(t.account_id);
                if (accountFilter === 'BANK') return acc?.type === 'BANK';
                if (accountFilter === 'CASH') return acc?.type === 'CASH';
                if (accountFilter.startsWith('ID:')) {
                    const targetId = parseInt(accountFilter.replace('ID:', ''), 10);
                    return t.account_id === targetId || t.to_account_id === targetId;
                }
                return true;
            });
        }
        return list;
    }, [transactions, categoryTimeFilter, accountFilter, accountsMap]);

    const categoryAnalysisData = useMemo(() => {
        // Filter by selected type (EXPENSE or INCOME)
        const relevantTxs = categoryTransactions.filter(t => t.type === categoryType);
        const totalAmount = relevantTxs.reduce((sum, t) => sum + Math.abs(Number(t.amount) || 0), 0);

        // Group by category
        const groups: Record<number, {
            catId: number;
            category: Category | null;
            txs: Transaction[];
            total: number;
        }> = {};

        relevantTxs.forEach(t => {
            const catId = t.category_id ? Number(t.category_id) : 0;
            if (!groups[catId]) {
                groups[catId] = {
                    catId,
                    category: categoriesMap.get(catId) || null,
                    txs: [],
                    total: 0,
                };
            }
            groups[catId].txs.push(t);
            groups[catId].total += Math.abs(Number(t.amount) || 0);
        });

        const palette = isDark ? DARK_VIBRANT_PALETTE : VIBRANT_PALETTE;
        let items = Object.values(groups).map((group, idx) => {
            const cat = group.category;
            const fallbackColor = palette[idx % palette.length];
            const safeColor = getSafeCategoryColor(cat?.color, isDark, fallbackColor);
            const share = totalAmount > 0 ? (group.total / totalAmount) * 100 : 0;
            const avg = group.txs.length > 0 ? group.total / group.txs.length : 0;

            let maxTx: Transaction | null = null;
            let latestTxId = 0;
            let latestTxDateMs = 0;
            let latestTxDateStr = '';

            group.txs.forEach(t => {
                if (!maxTx || Math.abs(t.amount) > Math.abs(maxTx.amount)) {
                    maxTx = t;
                }
                if (t.id > latestTxId) {
                    latestTxId = t.id;
                }
                const dMs = parseTxDate(t.date).getTime();
                if (dMs > latestTxDateMs) {
                    latestTxDateMs = dMs;
                    latestTxDateStr = t.date;
                }
            });

            const sortedTxs = [...group.txs].sort((a, b) => {
                return parseTxDate(b.date).getTime() - parseTxDate(a.date).getTime();
            });

            return {
                catId: group.catId,
                name: cat?.name || (group.catId === 0 ? 'Uncategorized' : `Category ${group.catId}`),
                icon: cat?.icon || (group.catId === 0 ? 'help-circle-outline' : 'folder-outline'),
                color: safeColor,
                total: group.total,
                txCount: group.txs.length,
                share,
                avg,
                maxAmount: maxTx ? Math.abs((maxTx as Transaction).amount) : 0,
                latestTxId,
                latestTxDateMs,
                latestTxDateStr,
                txs: sortedTxs,
            };
        });

        // Search query filtering
        const query = categorySearchQuery.trim().toLowerCase();
        if (query) {
            items = items.filter(item => {
                const nameMatches = item.name.toLowerCase().includes(query);
                const txMatches = item.txs.some(t => t.title.toLowerCase().includes(query) || (t.notes && t.notes.toLowerCase().includes(query)));
                return nameMatches || txMatches;
            });
        }

        // Selected category filter
        if (selectedCategoryFilter !== null) {
            items = items.filter(item => item.catId === selectedCategoryFilter);
        }

        // Sorting (Amount, Latest Modified, Date, Alphabetical with ASC/DESC)
        items.sort((a, b) => {
            let diff = 0;
            if (categorySortBy === 'AMOUNT') {
                diff = categorySortDirection === 'DESC' ? b.total - a.total : a.total - b.total;
            } else if (categorySortBy === 'MODIFIED') {
                diff = categorySortDirection === 'DESC' ? b.latestTxId - a.latestTxId : a.latestTxId - b.latestTxId;
            } else if (categorySortBy === 'DATE') {
                diff = categorySortDirection === 'DESC' ? b.latestTxDateMs - a.latestTxDateMs : a.latestTxDateMs - b.latestTxDateMs;
            } else if (categorySortBy === 'NAME') {
                diff = categorySortDirection === 'ASC' ? a.name.localeCompare(b.name) : b.name.localeCompare(a.name);
            }
            return diff;
        });

        const allCategoryPills = Object.values(groups).map(g => ({
            catId: g.catId,
            name: g.category?.name || (g.catId === 0 ? 'Uncategorized' : `Category ${g.catId}`),
            icon: g.category?.icon || (g.catId === 0 ? 'help-circle-outline' : 'folder-outline'),
            count: g.txs.length,
            total: g.total,
        })).sort((a, b) => b.total - a.total);

        const highestCategory = items.length > 0 ? items.reduce((max, it) => it.total > max.total ? it : max, items[0]) : null;

        return {
            items,
            totalAmount,
            txCount: relevantTxs.length,
            categoryCount: Object.keys(groups).length,
            highestCategory,
            allCategoryPills,
        };
    }, [categoryTransactions, categoryType, categoriesMap, isDark, categorySearchQuery, selectedCategoryFilter, categorySortBy, categorySortDirection]);

    if (isLoading) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color={colors.primary} />
            </View>
        );
    }

    const renderWealthFlow = () => {
        if (filteredTransactions.length === 0 || accounts.length === 0) return null;
        return (
            <Card style={styles.wealthCard} key="WEALTH">
                <View style={styles.wealthHeader}>
                    <Text variant="labelSmall" style={styles.wealthTitle}>{t('analytics.cashFlowBalances').toUpperCase()}</Text>
                    <View style={[styles.growthPill, { backgroundColor: growthPercentage >= 0 ? (isDark ? '#052e16' : '#e8f5e9') : (isDark ? '#450a0a' : '#ffebee') }]}>
                        <MaterialCommunityIcons name={growthPercentage >= 0 ? "trending-up" : "trending-down"} size={14} color={growthPercentage >= 0 ? colors.success : colors.error} />
                        <Text style={[styles.growthText, { color: growthPercentage >= 0 ? colors.success : colors.error }]}>
                            {Math.abs(growthPercentage).toFixed(1)}%
                        </Text>
                    </View>
                </View>

                {/* --- 1. TOTAL CASH IN, TOTAL CASH OUT, NET BALANCE ROW --- */}
                <View style={styles.cashFlowTopRow}>
                    <View style={[styles.cashFlowPill, { backgroundColor: isDark ? '#052e16' : '#e8f5e9' }]}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <MaterialCommunityIcons name="arrow-bottom-left" size={14} color={colors.success} style={{ marginRight: 2 }} />
                            <Text style={styles.cashFlowPillLabel}>CASH IN</Text>
                        </View>
                        <Text style={[styles.cashFlowPillValue, { color: colors.success }]} numberOfLines={1} adjustsFontSizeToFit>
                            {formatAmount(incomeTotal, { prefixSign: true })}
                        </Text>
                    </View>

                    <View style={[styles.cashFlowPill, { backgroundColor: isDark ? '#450a0a' : '#ffebee' }]}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <MaterialCommunityIcons name="arrow-top-right" size={14} color={colors.error} style={{ marginRight: 2 }} />
                            <Text style={styles.cashFlowPillLabel}>CASH OUT</Text>
                        </View>
                        <Text style={[styles.cashFlowPillValue, { color: colors.error }]} numberOfLines={1} adjustsFontSizeToFit>
                            {formatAmount(-expenseTotal)}
                        </Text>
                    </View>

                    <View style={[styles.cashFlowPill, { backgroundColor: netFlow >= 0 ? (isDark ? colors.surfaceVariant : '#f0f4ff') : (isDark ? '#451a03' : '#fff3e0') }]}>
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <MaterialCommunityIcons name="scale-balance" size={14} color={netFlow >= 0 ? colors.primary : (isDark ? '#fb923c' : '#c2410c')} style={{ marginRight: 2 }} />
                            <Text style={styles.cashFlowPillLabel}>BALANCE</Text>
                        </View>
                        <Text style={[styles.cashFlowPillValue, { color: netFlow >= 0 ? colors.primary : (isDark ? '#fb923c' : '#c2410c') }]} numberOfLines={1} adjustsFontSizeToFit>
                            {formatAmount(netFlow, { prefixSign: true })}
                        </Text>
                    </View>
                </View>

                {/* --- 2. TOTAL OPENING AND CLOSING BALANCES --- */}
                <View style={styles.wealthRow}>
                    <View style={styles.wealthCol}>
                        <Text variant="bodySmall" style={styles.wealthLabel}>Total Opening</Text>
                        <Text variant="titleMedium" style={styles.wealthValue}>{formatAmount(openingBalance)}</Text>
                    </View>
                    <View style={styles.wealthArrowCol}>
                        <MaterialCommunityIcons name="arrow-right-thin" size={24} color={colors.textMuted} />
                        <Text style={{fontSize: 10, color: netFlow >= 0 ? colors.success : colors.error, fontWeight: 'bold'}}>
                            {formatAmount(netFlow, { prefixSign: true, hideSymbol: true })}
                        </Text>
                    </View>
                    <View style={styles.wealthColRight}>
                        <Text variant="bodySmall" style={styles.wealthLabel}>Total Closing</Text>
                        <Text variant="titleMedium" style={styles.wealthValue}>{formatAmount(closingBalance)}</Text>
                    </View>
                </View>

                {accountSystemMode === 'SINGLE' ? (
                    <View style={{ marginTop: 14, backgroundColor: colors.surfaceVariant, padding: 12, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: colors.border }}>
                        <AppIcon3D name="wallet" size="small" />
                        <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Personal Account</Text>
                            <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                Single Mode • Total Balance {formatAmount(closingBalance)}
                            </Text>
                        </View>
                        <View style={{ backgroundColor: isDark ? colors.surfaceVariant : '#ecfdf5', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
                            <Text style={{ fontSize: 10, fontWeight: '700', color: isDark ? '#4ade80' : '#15803d' }}>
                                Combined
                            </Text>
                        </View>
                    </View>
                ) : (
                    <View>
                        <Divider style={{ marginVertical: 14, backgroundColor: colors.divider }} />

                        {/* --- 3. BANK BALANCE DROPDOWN --- */}
                        <View style={styles.accountTypeContainer}>
                            <TouchableOpacity 
                                activeOpacity={0.7} 
                                style={styles.accountTypeHeader}
                                onPress={() => setIsBankExpanded(prev => !prev)}
                            >
                                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                                    <AppIcon3D name="bank" size="small" />
                                    <View style={{ marginLeft: 10, flex: 1 }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                            <Text style={styles.accountTypeName}>Bank Balance</Text>
                                            {bankSummary.affectedCount > 0 && (
                                                <View style={styles.affectedTag}>
                                                    <Text style={styles.affectedTagText}>
                                                        {bankSummary.affectedCount} active
                                                    </Text>
                                                </View>
                                            )}
                                        </View>
                                        <Text style={styles.accountTypeSubtext}>
                                            Open: {formatAmount(bankSummary.opening)} → Close: {formatAmount(bankSummary.closing)}
                                        </Text>
                                    </View>
                                </View>
                                <View style={{ alignItems: 'flex-end', marginLeft: 8, flexShrink: 0 }}>
                                    <Text style={[styles.accountTypeNet, { color: bankSummary.net >= 0 ? colors.success : colors.error }]}>
                                        {formatAmount(bankSummary.net, { prefixSign: true })}
                                    </Text>
                                    <MaterialCommunityIcons 
                                        name={isBankExpanded ? "chevron-up" : "chevron-down"} 
                                        size={18} 
                                        color={colors.textSecondary} 
                                    />
                                </View>
                            </TouchableOpacity>

                            {/* EXPANDED BANK ACCOUNTS LIST */}
                            {isBankExpanded && (
                                <View style={styles.dropdownContent}>
                                    {bankSummary.accounts.length === 0 ? (
                                        <Text style={styles.noAccountsText}>No bank accounts found</Text>
                                    ) : (
                                        bankSummary.accounts.map((item, idx) => (
                                            <View key={item.account.id} style={[styles.dropdownItem, idx > 0 && styles.dropdownItemBorder]}>
                                                <View style={{ flex: 1 }}>
                                                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                                        <Text style={styles.accountDetailName} numberOfLines={1}>{item.account.name}</Text>
                                                        {item.isAffected && (
                                                            <View style={styles.activePill}>
                                                                <Text style={styles.activePillText}>{item.txCount} tx</Text>
                                                            </View>
                                                        )}
                                                    </View>
                                                    <Text style={styles.accountDetailBalances}>
                                                        Opening: {formatAmount(item.opening)}  →  Closing: {formatAmount(item.closing)}
                                                    </Text>
                                                </View>
                                                <View style={{ alignItems: 'flex-end', marginLeft: 8, flexShrink: 0 }}>
                                                    <Text style={[styles.accountDetailNet, { color: item.net >= 0 ? colors.success : colors.error }]}>
                                                        {formatAmount(item.net, { prefixSign: true })}
                                                    </Text>
                                                    <Text style={styles.accountDetailFlow}>
                                                        +{formatAmount(item.cashIn, { hideSymbol: true })} / -{formatAmount(item.cashOut, { hideSymbol: true })}
                                                    </Text>
                                                </View>
                                            </View>
                                        ))
                                    )}
                                </View>
                            )}
                        </View>

                        {/* --- 4. CASH BALANCE DROPDOWN --- */}
                        <View style={[styles.accountTypeContainer, { marginTop: 10 }]}>
                            <TouchableOpacity 
                                activeOpacity={0.7} 
                                style={styles.accountTypeHeader}
                                onPress={() => setIsCashExpanded(prev => !prev)}
                            >
                                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                                    <AppIcon3D name="cash" size="small" />
                                    <View style={{ marginLeft: 10, flex: 1 }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                            <Text style={styles.accountTypeName}>Cash Balance</Text>
                                            {cashSummary.affectedCount > 0 && (
                                                <View style={[styles.affectedTag, { backgroundColor: isDark ? '#052e16' : '#e8f5e9' }]}>
                                                    <Text style={[styles.affectedTagText, { color: colors.success }]}>
                                                        {cashSummary.affectedCount} active
                                                    </Text>
                                                </View>
                                            )}
                                        </View>
                                        <Text style={styles.accountTypeSubtext}>
                                            Open: {formatAmount(cashSummary.opening)} → Close: {formatAmount(cashSummary.closing)}
                                        </Text>
                                    </View>
                                </View>
                                <View style={{ alignItems: 'flex-end', marginLeft: 8, flexShrink: 0 }}>
                                    <Text style={[styles.accountTypeNet, { color: cashSummary.net >= 0 ? colors.success : colors.error }]}>
                                        {formatAmount(cashSummary.net, { prefixSign: true })}
                                    </Text>
                                    <MaterialCommunityIcons 
                                        name={isCashExpanded ? "chevron-up" : "chevron-down"} 
                                        size={18} 
                                        color={colors.textSecondary} 
                                    />
                                </View>
                            </TouchableOpacity>

                            {/* EXPANDED CASH ACCOUNTS LIST */}
                            {isCashExpanded && (
                                <View style={styles.dropdownContent}>
                                    {cashSummary.accounts.length === 0 ? (
                                        <Text style={styles.noAccountsText}>No cash accounts found</Text>
                                    ) : (
                                        cashSummary.accounts.map((item, idx) => (
                                            <View key={item.account.id} style={[styles.dropdownItem, idx > 0 && styles.dropdownItemBorder]}>
                                                <View style={{ flex: 1 }}>
                                                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                                        <Text style={styles.accountDetailName} numberOfLines={1}>{item.account.name}</Text>
                                                        {item.isAffected && (
                                                            <View style={[styles.activePill, { backgroundColor: isDark ? '#052e16' : '#e8f5e9' }]}>
                                                                <Text style={[styles.activePillText, { color: colors.success }]}>{item.txCount} tx</Text>
                                                            </View>
                                                        )}
                                                    </View>
                                                    <Text style={styles.accountDetailBalances}>
                                                        Opening: {formatAmount(item.opening)}  →  Closing: {formatAmount(item.closing)}
                                                    </Text>
                                                </View>
                                                <View style={{ alignItems: 'flex-end', marginLeft: 8, flexShrink: 0 }}>
                                                    <Text style={[styles.accountDetailNet, { color: item.net >= 0 ? colors.success : colors.error }]}>
                                                        {formatAmount(item.net, { prefixSign: true })}
                                                    </Text>
                                                    <Text style={styles.accountDetailFlow}>
                                                        +{formatAmount(item.cashIn, { hideSymbol: true })} / -{formatAmount(item.cashOut, { hideSymbol: true })}
                                                    </Text>
                                                </View>
                                            </View>
                                        ))
                                    )}
                                </View>
                            )}
                        </View>
                    </View>
                )}
            </Card>
        );
    };

    const renderChart = () => {
        const hasExpenses = expenseTransactions.length > 0 && expenseTotal > 0;
        return (
            <View key="CHART">
                <Text variant="labelSmall" style={styles.sectionTitle}>{t('analytics.categoryBreakdown')}</Text>
                <Card style={styles.chartCard}>
                    <Card.Content style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12 }}>
                        <View style={{ flex: 0.45, alignItems: 'center' }}>
                            <PieChart 
                                data={categoryData}
                                donut
                                radius={55}
                                innerRadius={35}
                                innerCircleColor={colors.card}
                                backgroundColor="transparent"
                                strokeColor={colors.card}
                                strokeWidth={1.5}
                                centerLabelComponent={() => (
                                    <View style={{justifyContent: 'center', alignItems: 'center'}}>
                                        <Text style={{fontSize: 9, color: colors.textSecondary}}>Total</Text>
                                        <Text style={{fontSize: 14, fontWeight: '900', color: colors.text}}>
                                            {hasExpenses ? formatCompact(expenseTotal) : formatAmount(0)}
                                        </Text>
                                    </View>
                                )}
                            />
                        </View>
                        <View style={{ flex: 0.55, paddingLeft: 8 }}>
                            {!hasExpenses ? (
                                <View style={{ alignItems: 'center', paddingVertical: 12 }}>
                                    <AppIcon3D name="help" size="small" style={{ marginBottom: 4 }} />
                                    <Text variant="labelSmall" style={{ color: colors.textSecondary, marginTop: 4, textAlign: 'center' }}>
                                        No expenses in this period
                                    </Text>
                                </View>
                            ) : (
                                <View>
                                    {categoryData.slice(0, 5).map((item, idx) => (
                                        <TouchableOpacity 
                                            key={idx} 
                                            style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 3 }}
                                            activeOpacity={0.7}
                                            onPress={() => {
                                                if (item.catId !== undefined) {
                                                    setSelectedCategoryFilter(item.catId);
                                                    setExpandedCategoryId(item.catId);
                                                }
                                                setAnalyticsTab('CATEGORY');
                                            }}
                                        >
                                            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: item.color, marginRight: 8 }} />
                                            <View style={{ flex: 1 }}>
                                                <Text variant="labelSmall" numberOfLines={1} style={{ color: colors.textSecondary }}>{item.text}</Text>
                                            </View>
                                            <Text variant="labelMedium" style={{ fontWeight: 'bold', color: colors.text }}>{formatAmount(item.value)}</Text>
                                        </TouchableOpacity>
                                    ))}
                                    {categoryData.length > 5 && (
                                        <TouchableOpacity
                                            onPress={() => setAnalyticsTab('CATEGORY')}
                                            style={{ marginTop: 2, paddingLeft: 18 }}
                                            activeOpacity={0.7}
                                        >
                                            <Text variant="labelSmall" style={{ color: colors.primary, fontStyle: 'italic', fontWeight: '700' }}>
                                                +{categoryData.length - 5} more categories →
                                            </Text>
                                        </TouchableOpacity>
                                    )}
                                    <TouchableOpacity 
                                        style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 10, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.divider }}
                                        onPress={() => setAnalyticsTab('CATEGORY')}
                                        activeOpacity={0.7}
                                    >
                                        <MaterialCommunityIcons name="shape-outline" size={14} color={colors.primary} style={{ marginRight: 4 }} />
                                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>
                                            Analyze by Categories →
                                        </Text>
                                    </TouchableOpacity>
                                </View>
                            )}
                        </View>
                    </Card.Content>
                </Card>
            </View>
        );
    };

    const renderTrend = () => (
        <View key="TREND">
            <Text variant="labelSmall" style={styles.sectionTitle}>
                {timeFilter === 'DAY' ? t('analytics.spendingTrend') : t('analytics.spendingTrend')}
            </Text>
            <Card style={styles.chartCard}>
                <Card.Content style={{ paddingLeft: 0, paddingRight: 16, paddingTop: 20 }}>
                    <LineChart
                        data={trendData} maxValue={chartMaxValue} color={colors.error} thickness={3}
                        dataPointsColor={colors.error} dataPointsRadius={4} textShiftY={-12} textColor={colors.textSecondary} textFontSize={10}
                        hideRules hideYAxisText yAxisThickness={0} xAxisThickness={0} width={chartWidth} height={140} curved
                        initialSpacing={20} endSpacing={20} areaChart startFillColor={isDark ? "rgba(255, 59, 48, 0.3)" : "rgba(255, 59, 48, 0.2)"} endFillColor="rgba(255, 59, 48, 0.0)"
                    />
                </Card.Content>
            </Card>
        </View>
    );

    const renderPeakDay = () => {
        if (!peakDayInfo || timeFilter === 'DAY') return null;
        return (
            <View key="PEAK_DAY" style={{ marginBottom: 24 }}>
                <Text variant="labelSmall" style={styles.sectionTitle}>Highest Spend Day</Text>
                <Card style={[styles.chartCard, { marginBottom: 0, overflow: 'hidden' }]}>
                    <View style={{ backgroundColor: isDark ? '#450a0a' : '#ffebee', padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <View>
                            <Text style={{ color: colors.error, fontWeight: 'bold', fontSize: 12, textTransform: 'uppercase' }}>{formatDateStr(peakDayInfo.dateStr)}</Text>
                            <Text style={{ color: colors.error, fontWeight: '900', fontSize: 24 }}>{formatAmount(peakDayInfo.total)}</Text>
                        </View>
                        <AppIcon3D name="chart" size="large" />
                    </View>
                    <Card.Content style={{ padding: 0 }}>
                        {peakDayInfo.transactions.map((t, idx) => (
                            <AnalyticsTxRow
                                key={t.id}
                                t={t}
                                fromAcc={accountsMap.get(t.account_id)}
                                category={t.category_id ? categoriesMap.get(t.category_id) : null}
                                balInfo={txBalanceMap[t.id]}
                                balanceDisplayMode={balanceDisplayMode}
                                accountSystemMode={accountSystemMode}
                                showDivider={idx < peakDayInfo.transactions.length - 1}
                                isPeakDay={true}
                            />
                        ))}
                    </Card.Content>
                </Card>
            </View>
        );
    };

    const renderTopExpenses = () => (
        <View key="TOP_EXPENSES">
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingHorizontal: 4 }}>
                <Text variant="labelSmall" style={styles.sectionTitleNoPad}>Top Expenses</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{fontSize: 10, color: colors.textSecondary, marginRight: 4, fontWeight: 'bold'}}>SHOW:</Text>
                    {[5, 10, 20].map(val => (
                        <TouchableOpacity 
                            key={val} 
                            onPress={() => setTopExpensesLimit(val)}
                            style={{ 
                                backgroundColor: topExpensesLimit === val ? colors.primary : colors.surfaceVariant,
                                paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, marginLeft: 4
                            }}
                        >
                            <Text style={{ fontSize: 10, fontWeight: 'bold', color: topExpensesLimit === val ? '#fff' : colors.textSecondary }}>
                                {val}
                            </Text>
                        </TouchableOpacity>
                    ))}
                </View>
            </View>
            <Card style={styles.listCard}>
                <Card.Content style={{ padding: 0 }}>
                    {topExpenses.length === 0 ? (
                        <Text style={{ padding: 16, textAlign: 'center', color: colors.textMuted }}>No expenses to show.</Text>
                    ) : (
                        topExpenses.map((t, index) => (
                            <AnalyticsTxRow
                                key={t.id}
                                t={t}
                                fromAcc={accountsMap.get(t.account_id)}
                                category={t.category_id ? categoriesMap.get(t.category_id) : null}
                                balInfo={txBalanceMap[t.id]}
                                balanceDisplayMode={balanceDisplayMode}
                                accountSystemMode={accountSystemMode}
                                dateLabel={getDateSeparatorLabel(t.date)}
                                showDivider={index < topExpenses.length - 1}
                                isPeakDay={false}
                            />
                        ))
                    )}
                </Card.Content>
            </Card>
        </View>
    );

    const renderBudgetBarsWidget = () => {
        const hasConfiguredBudgets = availableBudgetPeriods.length > 0;

        // Disappear if the current time filter does not support budgets (DAY, ALL, CUSTOM)
        if (timeFilter === 'DAY' || timeFilter === 'ALL' || timeFilter === 'CUSTOM') {
            return null;
        }

        // For WEEK filter: disappear if no WEEKLY budget is configured
        if (timeFilter === 'WEEK' && !availableBudgetPeriods.includes('WEEKLY')) {
            return null;
        }

        // For MONTH filter: disappear if budgets are configured but none for MONTHLY
        if (timeFilter === 'MONTH' && hasConfiguredBudgets && !availableBudgetPeriods.includes('MONTHLY')) {
            return null;
        }

        const totalBudget = budgetSummary?.totalBudget || 0;
        const totalSpent = budgetSummary?.totalSpent || 0;
        const remaining = budgetSummary?.remaining || 0;
        const percentage = budgetSummary?.percentage || 0;
        const isOver = budgetSummary?.isOverBudget || false;

        const getBarColor = (pct: number) => {
            if (pct >= 100) return colors.error;
            if (pct >= 75) return colors.warning;
            return colors.success;
        };

        const periodSubtitle = budgetPeriod === 'MONTHLY'
            ? `${MONTH_NAMES[selectedDate.getMonth()]} ${selectedDate.getFullYear()} • ${budgetItems.length} ${budgetItems.length === 1 ? 'category' : 'categories'}`
            : budgetPeriod === 'WEEKLY'
            ? `${getPeriodLabel()} • ${budgetItems.length} ${budgetItems.length === 1 ? 'category' : 'categories'}`
            : `Yearly ${selectedDate.getFullYear()} • ${budgetItems.length} ${budgetItems.length === 1 ? 'category' : 'categories'}`;

        return (
            <View key="BUDGET" style={{ marginBottom: 16 }}>
                {!hasConfiguredBudgets ? (
                    <Card style={styles.budgetEmptyCard}>
                        <AppIcon3D name="budget" size="large" style={{ marginBottom: 8 }} />
                        <Text style={styles.budgetEmptyTitle}>Category Budgets</Text>
                        <Text style={styles.budgetEmptyText}>
                            Set weekly or monthly spending limits for your categories to track your financial goals.
                        </Text>
                        <Button
                            mode="contained"
                            onPress={() => navigation.navigate('ManageBudgets')}
                            buttonColor={colors.primary}
                            textColor={colors.onPrimary}
                            style={{ borderRadius: 12 }}
                            labelStyle={{ fontSize: 12, fontWeight: '700' }}
                            icon="plus"
                            compact
                        >
                            Set Category Budgets
                        </Button>
                    </Card>
                ) : (
                    <Card style={styles.budgetCard}>
                        {/* Header */}
                        <View style={styles.budgetHeader}>
                            <View style={styles.budgetHeaderLeft}>
                                <AppIcon3D name="budget" size="small" style={{ marginRight: 10 }} />
                                <View>
                                    <Text style={styles.budgetTitle}>Budget Progress</Text>
                                    <Text style={styles.budgetSubtitle}>
                                        {periodSubtitle}
                                    </Text>
                                </View>
                            </View>

                            <TouchableOpacity
                                activeOpacity={0.7}
                                onPress={() => navigation.navigate('ManageBudgets')}
                                style={styles.budgetManageBtn}
                            >
                                <Text style={styles.budgetManageText}>Manage</Text>
                                <MaterialCommunityIcons name="chevron-right" size={14} color={colors.primary} />
                            </TouchableOpacity>
                        </View>

                        {/* Last Month Savings Mention according to budget */}
                        {lastMonthSavingsInfo?.hasData && lastMonthSavingsInfo.savings > 0 && (
                            <View style={styles.budgetSavingsBanner}>
                                <View style={styles.budgetSavingsLeft}>
                                    <AppIcon3D name="budget" size="small" style={{ marginRight: 10 }} />
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.budgetSavingsTitle}>
                                            {`Saved ${formatAmount(lastMonthSavingsInfo.savings)} in ${lastMonthSavingsInfo.monthName}`}
                                        </Text>
                                        <Text style={styles.budgetSavingsSubtitle}>
                                            {`Spent ${formatAmount(lastMonthSavingsInfo.spent)} of ${formatAmount(lastMonthSavingsInfo.budget)} budget`}
                                        </Text>
                                    </View>
                                </View>
                                <View style={[styles.budgetSavingsBadge, { backgroundColor: isDark ? '#065f46' : '#d1fae5' }]}>
                                    <Text style={[styles.budgetSavingsBadgeText, { color: colors.success }]}>
                                        {`+${Math.round((lastMonthSavingsInfo.savings / lastMonthSavingsInfo.budget) * 100)}% Saved`}
                                    </Text>
                                </View>
                            </View>
                        )}

                        {/* Quick Period Selector Tabs - ONLY show if multiple periods are configured and not on WEEK filter! */}
                        {availableBudgetPeriods.length > 1 && timeFilter !== 'WEEK' && (
                            <View style={styles.budgetCycleTabs}>
                                {availableBudgetPeriods.map((p) => {
                                    const isSelected = budgetPeriod === p;
                                    return (
                                        <TouchableOpacity
                                            key={p}
                                            activeOpacity={0.7}
                                            onPress={() => handleBudgetPeriodChange(p)}
                                            style={[
                                                styles.budgetCycleChip,
                                                isSelected && styles.budgetCycleChipActive,
                                            ]}
                                        >
                                            <Text
                                                style={[
                                                    styles.budgetCycleChipText,
                                                    isSelected && styles.budgetCycleChipTextActive,
                                                ]}
                                            >
                                                {p === 'WEEKLY' ? 'Weekly' : p === 'MONTHLY' ? 'Monthly' : 'Yearly'}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        )}

                        {/* Total Summary Row */}
                        <View style={styles.budgetMainProgressRow}>
                            <Text style={styles.budgetMainSpent}>
                                Spent {formatAmount(totalSpent)}{' '}
                                <Text style={{ color: colors.textSecondary, fontSize: 11, fontWeight: 'normal' }}>
                                    of {formatAmount(totalBudget)}
                                </Text>
                            </Text>
                            <Text
                                style={[
                                    styles.budgetMainRemaining,
                                    { color: isOver ? colors.error : colors.success },
                                ]}
                            >
                                {isOver
                                    ? `Over by ${formatAmount(Math.abs(totalSpent - totalBudget))} (${percentage.toFixed(0)}%)`
                                    : `${formatAmount(remaining)} left (${percentage.toFixed(0)}%)`}
                            </Text>
                        </View>

                        {/* Total Progress Bar */}
                        <ProgressBar
                            progress={Math.min(1, totalBudget > 0 ? totalSpent / totalBudget : 0)}
                            color={getBarColor(percentage)}
                            style={styles.budgetMainProgressBar}
                        />

                        {/* Category Budget Bars */}
                        {(isBudgetsExpanded ? budgetItems : budgetItems.slice(0, 3)).map((item) => {
                            const barColor = getBarColor(item.percentage);
                            const catColor = item.category_color || colors.primary;
                            return (
                                <View key={item.id} style={styles.budgetCategoryBarItem}>
                                    <View style={styles.budgetCategoryHeaderRow}>
                                        <View style={styles.budgetCategoryNameRow}>
                                            <AppIcon3D
                                                name={item.category_icon || 'folder'}
                                                customColor={catColor}
                                                size="xsmall"
                                                style={{ marginRight: 6 }}
                                            />
                                            <Text style={styles.budgetCategoryName} numberOfLines={1}>
                                                {item.category_name}
                                            </Text>
                                        </View>

                                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                            <Text style={styles.budgetCategorySpent}>
                                                {formatAmount(item.spent)} / {formatAmount(item.amount)}
                                            </Text>
                                            <View
                                                style={[
                                                    styles.budgetCategoryRemainingBadge,
                                                    { backgroundColor: item.isOverBudget ? (isDark ? '#450a0a' : '#fef2f2') : (isDark ? '#064e3b' : '#ecfdf5') },
                                                ]}
                                            >
                                                <Text
                                                    style={[
                                                        styles.budgetCategoryRemainingText,
                                                        { color: item.isOverBudget ? colors.error : colors.success },
                                                    ]}
                                                >
                                                    {item.isOverBudget ? `+${formatAmount(Math.abs(item.spent - item.amount))}` : formatAmount(item.remaining)}
                                                </Text>
                                            </View>
                                        </View>
                                    </View>

                                    <ProgressBar
                                        progress={Math.min(1, item.amount > 0 ? item.spent / item.amount : 0)}
                                        color={barColor}
                                        style={styles.budgetCategoryProgressBar}
                                    />
                                </View>
                            );
                        })}

                        {/* Expand / Collapse toggle if > 3 items */}
                        {budgetItems.length > 3 && (
                            <TouchableOpacity
                                activeOpacity={0.7}
                                onPress={() => setIsBudgetsExpanded(!isBudgetsExpanded)}
                                style={styles.budgetExpandBtn}
                            >
                                <Text style={styles.budgetExpandText}>
                                    {isBudgetsExpanded ? 'Show Less' : `Show ${budgetItems.length - 3} More Categories`}
                                </Text>
                                <MaterialCommunityIcons
                                    name={isBudgetsExpanded ? 'chevron-up' : 'chevron-down'}
                                    size={16}
                                    color={colors.primary}
                                />
                            </TouchableOpacity>
                        )}
                    </Card>
                )}
            </View>
        );
    };


    const renderCategoryAnalysis = () => {
        const { items, totalAmount, categoryCount, highestCategory, allCategoryPills } = categoryAnalysisData;
        const isExpense = categoryType === 'EXPENSE';
        const avgPerCategory = categoryCount > 0 ? totalAmount / categoryCount : 0;

        const toggleSort = (criterion: CategorySortCriterion) => {
            if (categorySortBy === criterion) {
                setCategorySortDirection(prev => prev === 'DESC' ? 'ASC' : 'DESC');
            } else {
                setCategorySortBy(criterion);
                setCategorySortDirection(criterion === 'NAME' ? 'ASC' : 'DESC');
            }
        };

        const getSortIndicator = (criterion: CategorySortCriterion) => {
            if (categorySortBy !== criterion) return '';
            return categorySortDirection === 'ASC' ? ' ↑' : ' ↓';
        };

        const renderCategoryControls = () => (
            <View style={styles.categoryControlsCard}>
                {/* Period Selector Chips (Cashew / Paisa style - Default: All Time) */}
                <View style={styles.categoryPeriodRow}>
                    {([
                        { key: 'ALL', label: 'All Time' },
                        { key: 'THIS_MONTH', label: 'This Month' },
                        { key: 'PAST_30_DAYS', label: 'Past 30 Days' },
                        { key: 'THIS_YEAR', label: 'This Year' },
                    ] as const).map(p => {
                        const isActive = categoryTimeFilter === p.key;
                        return (
                            <TouchableOpacity
                                key={p.key}
                                activeOpacity={0.7}
                                style={[styles.categoryPeriodBtn, isActive && styles.categoryPeriodBtnActive]}
                                onPress={() => setCategoryTimeFilter(p.key)}
                            >
                                <Text style={[styles.categoryPeriodBtnText, isActive && styles.categoryPeriodBtnTextActive]}>
                                    {p.label}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>

                {/* Search Bar */}
                <View style={styles.categorySearchRow}>
                    <MaterialCommunityIcons name="magnify" size={18} color={colors.textSecondary} />
                    <TextInput
                        key={`cat-search-${categorySearchKey}`}
                        style={styles.categorySearchInput}
                        placeholder="Search category or transaction..."
                        placeholderTextColor={colors.textMuted}
                        defaultValue={categorySearchQuery}
                        onChangeText={setCategorySearchQuery}
                        autoCorrect={false}
                        spellCheck={false}
                    />
                    {categorySearchQuery.length > 0 && (
                        <TouchableOpacity onPress={() => { setCategorySearchQuery(''); setCategorySearchKey(k => k + 1); }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                            <MaterialCommunityIcons name="close-circle" size={16} color={colors.textMuted} />
                        </TouchableOpacity>
                    )}
                </View>

                {/* Expense vs Income Toggle */}
                <View style={styles.categoryTypeToggleRow}>
                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={[styles.categoryTypeBtn, isExpense && styles.categoryTypeBtnActive]}
                        onPress={() => {
                            setCategoryType('EXPENSE');
                            setSelectedCategoryFilter(null);
                        }}
                    >
                        <MaterialCommunityIcons
                            name="arrow-up-circle-outline"
                            size={15}
                            color={isExpense ? colors.error : colors.textSecondary}
                        />
                        <Text style={[styles.categoryTypeText, isExpense && styles.categoryTypeTextActive]}>
                            Expenses ({categoryTransactions.filter(t => t.type === 'EXPENSE').length})
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={[styles.categoryTypeBtn, !isExpense && styles.categoryTypeBtnActive]}
                        onPress={() => {
                            setCategoryType('INCOME');
                            setSelectedCategoryFilter(null);
                        }}
                    >
                        <MaterialCommunityIcons
                            name="arrow-down-circle-outline"
                            size={15}
                            color={!isExpense ? colors.success : colors.textSecondary}
                        />
                        <Text style={[styles.categoryTypeText, !isExpense && styles.categoryTypeTextActive]}>
                            Income ({categoryTransactions.filter(t => t.type === 'INCOME').length})
                        </Text>
                    </TouchableOpacity>
                </View>
            </View>
        );

        const renderCategorySummary = () => {
            if (categoryCount === 0 && totalAmount === 0) return null;
            return (
                <View style={styles.categorySummaryBanner}>
                    <View style={styles.categorySummaryCol}>
                        <Text style={styles.categorySummaryLabel}>{isExpense ? 'Total Spent' : 'Total Earned'}</Text>
                        <Text style={[styles.categorySummaryVal, { color: isExpense ? colors.error : colors.success }]} numberOfLines={1} adjustsFontSizeToFit>
                            {formatAmount(totalAmount)}
                        </Text>
                    </View>
                    <View style={styles.categorySummaryCol}>
                        <Text style={styles.categorySummaryLabel}>Categories</Text>
                        <Text style={styles.categorySummaryVal}>{categoryCount}</Text>
                    </View>
                    <View style={styles.categorySummaryCol}>
                        <Text style={styles.categorySummaryLabel}>Avg / Category</Text>
                        <Text style={styles.categorySummaryVal} numberOfLines={1} adjustsFontSizeToFit>
                            {formatAmount(avgPerCategory)}
                        </Text>
                    </View>
                    {highestCategory && (
                        <View style={styles.categorySummaryCol}>
                            <Text style={styles.categorySummaryLabel}>Top Category</Text>
                            <Text style={[styles.categorySummaryVal, { color: colors.primary }]} numberOfLines={1}>
                                {highestCategory.name}
                            </Text>
                        </View>
                    )}
                </View>
            );
        };

        const renderCategoryDistribution = () => {
            if (totalAmount <= 0 || items.length === 0) return null;
            const significantItems = items.filter(it => it.share >= 0.5);
            if (significantItems.length === 0) return null;

            return (
                <View style={styles.categoryDistributionCard}>
                    <View style={styles.categoryDistributionHeader}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <AppIcon3D name="chart-pie" size="xsmall" />
                            <Text style={styles.categoryDistributionTitle}>Wallet Distribution</Text>
                        </View>
                        <Text style={styles.categoryDistributionSubtitle}>
                            {significantItems.length} {significantItems.length === 1 ? 'category' : 'categories'}
                        </Text>
                    </View>

                    {/* Stacked Proportion Bar */}
                    <View style={styles.categoryDistributionBar}>
                        {significantItems.map((item, idx) => {
                            const isFirst = idx === 0;
                            const isLast = idx === significantItems.length - 1;
                            return (
                                <View
                                    key={item.catId}
                                    style={{
                                        flex: Math.max(item.share, 1),
                                        backgroundColor: item.color || colors.primary,
                                        height: 10,
                                        borderTopLeftRadius: isFirst ? 5 : 0,
                                        borderBottomLeftRadius: isFirst ? 5 : 0,
                                        borderTopRightRadius: isLast ? 5 : 0,
                                        borderBottomRightRadius: isLast ? 5 : 0,
                                        marginRight: isLast ? 0 : 2,
                                    }}
                                />
                            );
                        })}
                    </View>

                    {/* Top Categories Legend Chips */}
                    <View style={styles.categoryDistributionLegend}>
                        {items.slice(0, 6).map(item => {
                            const isSelected = selectedCategoryFilter === item.catId;
                            return (
                                <TouchableOpacity
                                    key={item.catId}
                                    activeOpacity={0.7}
                                    onPress={() => setSelectedCategoryFilter(isSelected ? null : item.catId)}
                                    style={[
                                        styles.categoryDistributionLegendItem,
                                        isSelected && { backgroundColor: item.color + '25', borderColor: item.color }
                                    ]}
                                >
                                    <View style={[styles.categoryDistributionDot, { backgroundColor: item.color || colors.primary }]} />
                                    <Text style={styles.categoryDistributionLegendText} numberOfLines={1}>
                                        {item.name}
                                    </Text>
                                    <Text style={[styles.categoryDistributionLegendShare, { color: item.color || colors.primary }]}>
                                        {item.share.toFixed(0)}%
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </View>
                </View>
            );
        };

        const renderCategoryPills = () => {
            if (allCategoryPills.length === 0) return null;
            return (
                <View style={styles.categoryPillsCard}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <Text style={styles.categoryPillsSectionTitle}>
                            Quick Filter
                        </Text>
                        {selectedCategoryFilter !== null && (
                            <TouchableOpacity onPress={() => setSelectedCategoryFilter(null)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                                <Text style={{ fontSize: 11, color: colors.primary, fontWeight: '700' }}>Show All</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryChipsScroll}>
                        <TouchableOpacity
                            activeOpacity={0.7}
                            style={[styles.categoryChipItem, selectedCategoryFilter === null && styles.categoryChipItemActive]}
                            onPress={() => setSelectedCategoryFilter(null)}
                        >
                            <MaterialCommunityIcons
                                name="view-grid-outline"
                                size={14}
                                color={selectedCategoryFilter === null ? '#ffffff' : colors.textSecondary}
                            />
                            <Text style={[styles.categoryChipText, selectedCategoryFilter === null && styles.categoryChipTextActive]}>
                                All ({allCategoryPills.length})
                            </Text>
                        </TouchableOpacity>

                        {allCategoryPills.map(pill => {
                            const isSelected = selectedCategoryFilter === pill.catId;
                            return (
                                <TouchableOpacity
                                    key={pill.catId}
                                    activeOpacity={0.7}
                                    style={[styles.categoryChipItem, isSelected && styles.categoryChipItemActive]}
                                    onPress={() => setSelectedCategoryFilter(isSelected ? null : pill.catId)}
                                >
                                    <MaterialCommunityIcons
                                        name={(pill.icon as any) || 'folder-outline'}
                                        size={14}
                                        color={isSelected ? '#ffffff' : colors.textSecondary}
                                    />
                                    <Text style={[styles.categoryChipText, isSelected && styles.categoryChipTextActive]}>
                                        {pill.name}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                </View>
            );
        };

        const renderCategorySort = () => (
            <View style={styles.categorySortCard}>
                <View style={styles.categorySortRowClean}>
                    <Text style={styles.categorySortLabel}>SORT:</Text>
                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={[styles.categorySortBtn, categorySortBy === 'AMOUNT' && styles.categorySortBtnActive]}
                        onPress={() => toggleSort('AMOUNT')}
                    >
                        <Text style={[styles.categorySortBtnText, categorySortBy === 'AMOUNT' && styles.categorySortBtnTextActive]}>
                            Amount{getSortIndicator('AMOUNT')}
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={[styles.categorySortBtn, categorySortBy === 'MODIFIED' && styles.categorySortBtnActive]}
                        onPress={() => toggleSort('MODIFIED')}
                    >
                        <Text style={[styles.categorySortBtnText, categorySortBy === 'MODIFIED' && styles.categorySortBtnTextActive]}>
                            Latest Modified{getSortIndicator('MODIFIED')}
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={[styles.categorySortBtn, categorySortBy === 'DATE' && styles.categorySortBtnActive]}
                        onPress={() => toggleSort('DATE')}
                    >
                        <Text style={[styles.categorySortBtnText, categorySortBy === 'DATE' && styles.categorySortBtnTextActive]}>
                            Date{getSortIndicator('DATE')}
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={[styles.categorySortBtn, categorySortBy === 'NAME' && styles.categorySortBtnActive]}
                        onPress={() => toggleSort('NAME')}
                    >
                        <Text style={[styles.categorySortBtnText, categorySortBy === 'NAME' && styles.categorySortBtnTextActive]}>
                            {categorySortBy === 'NAME' && categorySortDirection === 'DESC' ? 'Z-A' : 'A-Z'}{getSortIndicator('NAME')}
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={styles.categoryDirectionBtn}
                        onPress={() => setCategorySortDirection(prev => prev === 'DESC' ? 'ASC' : 'DESC')}
                    >
                        <MaterialCommunityIcons
                            name={categorySortDirection === 'DESC' ? 'arrow-down' : 'arrow-up'}
                            size={13}
                            color={colors.primary}
                        />
                        <Text style={styles.categoryDirectionBtnText}>
                            {categorySortDirection === 'DESC' ? 'Desc' : 'Asc'}
                        </Text>
                    </TouchableOpacity>
                </View>
            </View>
        );

        const renderCategoryList = () => {
            if (items.length === 0) {
                return (
                    <View style={styles.catEmptyCard}>
                        <AppIcon3D name="category" size="large" style={{ marginBottom: 8 }} />
                        <Text style={styles.catEmptyTitle}>No Categories Match</Text>
                        <Text style={styles.catEmptyText}>
                            {categorySearchQuery || selectedCategoryFilter !== null
                                ? 'No category transactions match your current search or category filter. Try clearing filters.'
                                : `There are no ${categoryType.toLowerCase()} transactions logged in this selected period.`}
                        </Text>
                        {(categorySearchQuery || selectedCategoryFilter !== null) && (
                            <Button
                                mode="outlined"
                                compact
                                style={{ marginTop: 12, borderColor: colors.primary }}
                                textColor={colors.primary}
                                onPress={() => {
                                    setCategorySearchQuery('');
                                    setCategorySearchKey(k => k + 1);
                                    setSelectedCategoryFilter(null);
                                }}
                            >
                                Clear Category Filters
                            </Button>
                        )}
                    </View>
                );
            }

            return items.map(item => {
                const isExpanded = expandedCategoryId === item.catId;

                return (
                    <View key={item.catId} style={styles.categoryCardItem}>
                        {/* Header */}
                        <TouchableOpacity
                            activeOpacity={0.7}
                            style={styles.categoryCardHeader}
                            onPress={() => setExpandedCategoryId(isExpanded ? null : item.catId)}
                        >
                            <View style={[styles.categoryIconWrapper, { backgroundColor: item.color + '22' }]}>
                                <CategoryIcon
                                    icon={item.icon}
                                    color={item.color}
                                    size={22}
                                />
                            </View>
                            <View style={styles.categoryTitleRow}>
                                <Text style={styles.categoryCardName} numberOfLines={1}>
                                    {item.name}
                                </Text>
                                <Text style={styles.categoryCardShare}>
                                    {item.share.toFixed(1)}% of wallet • {item.txCount} tx{item.txCount === 1 ? '' : 's'}
                                </Text>
                            </View>
                            <View style={styles.categoryCardAmountCol}>
                                <Text style={[styles.categoryCardAmount, { color: isExpense ? colors.error : colors.success }]}>
                                    {formatAmount(item.total)}
                                </Text>
                                <MaterialCommunityIcons
                                    name={isExpanded ? 'chevron-up' : 'chevron-down'}
                                    size={18}
                                    color={colors.textSecondary}
                                />
                            </View>
                        </TouchableOpacity>

                        {/* Visual Wallet Share Progress Bar (Cashew / Paisa style) */}
                        <View style={styles.categoryProgressBarBg}>
                            <View
                                style={[
                                    styles.categoryProgressBarFill,
                                    { width: `${Math.min(item.share, 100)}%`, backgroundColor: item.color },
                                ]}
                            />
                        </View>

                        {/* Metrics Row (Conditional based on showCardMetrics) */}
                        {showCardMetrics && (
                            <View style={styles.categoryMetricsRow}>
                                <Text style={styles.categoryMetricText}>
                                    Avg: {formatAmount(item.avg)}
                                </Text>
                                {item.maxAmount > 0 && (
                                    <Text style={styles.categoryMetricText}>
                                        Largest: {formatAmount(item.maxAmount)}
                                    </Text>
                                )}
                                {item.latestTxDateStr ? (
                                    <Text style={styles.categoryMetricText}>
                                        Latest: {formatTxDate(item.latestTxDateStr)}
                                    </Text>
                                ) : null}
                            </View>
                        )}

                        {/* Quick Actions Row (Conditional based on showCardActions) */}
                        {showCardActions && (
                            <View style={styles.categoryActionRow}>
                                <TouchableOpacity
                                    activeOpacity={0.7}
                                    style={styles.catActionBtn}
                                    onPress={() => {
                                        navigation.navigate('AddTransaction', {
                                            categoryId: item.catId > 0 ? item.catId : undefined,
                                            type: categoryType,
                                        });
                                    }}
                                >
                                    <MaterialCommunityIcons name="plus" size={13} color={colors.primary} />
                                    <Text style={styles.catActionBtnText}>
                                        Add in {item.name.length > 10 ? item.name.slice(0, 9) + '…' : item.name}
                                    </Text>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    activeOpacity={0.7}
                                    style={styles.catActionBtn}
                                    onPress={() => setExpandedCategoryId(isExpanded ? null : item.catId)}
                                >
                                    <MaterialCommunityIcons
                                        name={isExpanded ? 'eye-off-outline' : 'history'}
                                        size={13}
                                        color={colors.primary}
                                    />
                                    <Text style={styles.catActionBtnText}>
                                        {isExpanded ? 'Hide' : `${item.txCount} txs`}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        )}

                        {/* Accordion Transaction Drilldown (Ivy Wallet style) */}
                        {isExpanded && (
                            <View style={styles.categoryTxAccordion}>
                                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textSecondary, marginBottom: 6 }}>
                                    Transactions in selected period:
                                </Text>
                                {item.txs.map((t, tIdx) => {
                                    const fromAcc = accountsMap.get(t.account_id);
                                    return (
                                        <TouchableOpacity
                                            key={t.id}
                                            activeOpacity={0.7}
                                            style={[styles.categoryTxItem, tIdx === item.txs.length - 1 && { borderBottomWidth: 0 }]}
                                            onPress={() => navigation.navigate('AddTransaction', { transactionToEdit: t })}
                                        >
                                            <View style={{ flex: 1, marginRight: 8 }}>
                                                <Text style={styles.categoryTxTitle} numberOfLines={1}>
                                                    {t.title}
                                                </Text>
                                                <Text style={styles.categoryTxSub} numberOfLines={1}>
                                                    {formatTxDate(t.date)} {fromAcc ? `• ${fromAcc.name}` : ''}
                                                </Text>
                                                {t.notes ? (
                                                    <Text style={[styles.categoryTxSub, { fontStyle: 'italic', color: colors.textMuted }]} numberOfLines={1}>
                                                        💬 {t.notes}
                                                    </Text>
                                                ) : null}
                                            </View>
                                            <View style={{ alignItems: 'flex-end' }}>
                                                <Text style={[styles.categoryTxAmount, { color: isExpense ? colors.error : colors.success }]}>
                                                    {formatAmount(Math.abs(t.amount))}
                                                </Text>
                                                <MaterialCommunityIcons name="pencil-outline" size={12} color={colors.textMuted} style={{ marginTop: 2 }} />
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        )}
                    </View>
                );
            });
        };

        return (
            <View style={{ paddingHorizontal: 16 }}>
                {/* DYNAMIC CATEGORY LAYOUT ENGINE */}
                {categoryLayout.filter(w => w.visible).map(widget => {
                    switch (widget.id) {
                        case 'CONTROLS':
                            return <View key="CAT_CONTROLS">{renderCategoryControls()}</View>;
                        case 'SUMMARY':
                            return <View key="CAT_SUMMARY">{renderCategorySummary()}</View>;
                        case 'DISTRIBUTION':
                            return <View key="CAT_DISTRIBUTION">{renderCategoryDistribution()}</View>;
                        case 'CATEGORY_PILLS':
                            return <View key="CAT_PILLS">{renderCategoryPills()}</View>;
                        case 'SORT':
                            return <View key="CAT_SORT">{renderCategorySort()}</View>;
                        case 'CATEGORY_LIST':
                            return <View key="CAT_LIST">{renderCategoryList()}</View>;
                        default:
                            return null;
                    }
                })}

                {/* Footer trigger to customize category layout */}
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.catEditLayoutFooterBtn}
                    onPress={() => setIsEditingCategoryLayout(true)}
                >
                    <AppIcon3D name="tune" size="xsmall" />
                    <Text style={styles.catEditLayoutFooterText}>Customize Category Layout</Text>
                </TouchableOpacity>
            </View>
        );
    };

    return (
        <View style={styles.container}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                
                <View style={styles.subHeaderArea}>
                    <Text style={styles.subHeaderText}>{t('analytics.title')}</Text>
                    <TouchableOpacity 
                        activeOpacity={0.7} 
                        style={styles.editLayoutBtnSmall} 
                        onPress={() => {
                            if (analyticsTab === 'OVERVIEW') {
                                setIsEditingLayout(true);
                            } else {
                                setIsEditingCategoryLayout(true);
                            }
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={analyticsTab === 'OVERVIEW' ? "Customize analytics layout" : "Customize category layout"}
                    >
                        <AppIcon3D name="tune" size="xsmall" />
                        <Text style={styles.editLayoutText}>{t('analytics.editLayout')}</Text>
                    </TouchableOpacity>
                </View>

                {/* --- SEGMENTED ANALYTICS TAB BAR (Overview vs By Category) --- */}
                <View style={styles.analyticsTabBarContainer}>
                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={[styles.analyticsTabBtn, analyticsTab === 'OVERVIEW' && styles.analyticsTabBtnActive]}
                        onPress={() => setAnalyticsTab('OVERVIEW')}
                    >
                        <MaterialCommunityIcons
                            name="chart-pie"
                            size={16}
                            color={analyticsTab === 'OVERVIEW' ? colors.primary : colors.textSecondary}
                        />
                        <Text style={[styles.analyticsTabText, analyticsTab === 'OVERVIEW' && styles.analyticsTabTextActive]}>
                            Overview
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={[styles.analyticsTabBtn, analyticsTab === 'CATEGORY' && styles.analyticsTabBtnActive]}
                        onPress={() => setAnalyticsTab('CATEGORY')}
                    >
                        <MaterialCommunityIcons
                            name="shape-outline"
                            size={16}
                            color={analyticsTab === 'CATEGORY' ? colors.primary : colors.textSecondary}
                        />
                        <Text style={[styles.analyticsTabText, analyticsTab === 'CATEGORY' && styles.analyticsTabTextActive]}>
                            By Category
                        </Text>
                        {categoryAnalysisData.categoryCount > 0 && (
                            <View style={[styles.tabBadgePill, analyticsTab === 'CATEGORY' && styles.tabBadgePillActive]}>
                                <Text style={[styles.tabBadgeText, analyticsTab === 'CATEGORY' && styles.tabBadgeTextActive]}>
                                    {categoryAnalysisData.categoryCount}
                                </Text>
                            </View>
                        )}
                    </TouchableOpacity>
                </View>

                {/* COMBINED FILTER & PERIOD BAR (Overview Only) */}
                {analyticsTab === 'OVERVIEW' && (
                    <View style={styles.filterHeaderBar}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                            <Text variant="labelSmall" style={styles.filterSectionTitle}>{t('analytics.timePeriod')}</Text>
                            <View style={styles.countPill}>
                                <Text style={styles.countPillText}>{filteredTransactions.length} tx</Text>
                            </View>
                        </View>

                        <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1, justifyContent: 'flex-end' }}>
                            {['DAY', 'WEEK', 'MONTH'].includes(timeFilter) ? (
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
                                        {timeFilter === 'CUSTOM' ? `${formatDateStr(customStart.toISOString())} - ${formatDateStr(customEnd.toISOString())}` : 'All Time'}
                                    </Text>
                                    {accountFilter !== 'ALL' && <View style={styles.activeFilterDot} />}
                                    <MaterialCommunityIcons name="menu-down" size={15} color={isDark ? colors.text : colors.textSecondary} />
                                </TouchableOpacity>
                            )}
                        </View>
                    </View>
                )}

                {analyticsTab === 'OVERVIEW' ? (
                    <View style={{ paddingHorizontal: 16 }}>
                        {/* DYNAMIC LAYOUT ENGINE */}
                        {layout.filter(w => w.visible).map(widget => {
                            if (widget.id === 'BUDGET') {
                                return renderBudgetBarsWidget();
                            }
                            if (filteredTransactions.length === 0) {
                                return null;
                            }
                            switch(widget.id) {
                                case 'WEALTH': return renderWealthFlow();
                                case 'CHART': return renderChart();
                                case 'TREND': return renderTrend();
                                case 'PEAK_DAY': return renderPeakDay();
                                case 'TOP_EXPENSES': return renderTopExpenses();
                                default: return null;
                            }
                        })}

                        {filteredTransactions.length === 0 && (
                            <View style={styles.emptyStateContainer}>
                                <AppIcon3D name="analytics" size="xlarge" style={{ marginBottom: 16 }} />
                                <Text variant="titleMedium" style={styles.emptyStateTitle}>{t('analytics.noDataForPeriod')}</Text>
                                <Text variant="bodyMedium" style={styles.emptyStateText}>
                                    {transactions.length > 0 && timeFilter !== 'ALL'
                                        ? `No transactions found for the selected ${timeFilter.toLowerCase()} period, but you have ${transactions.length} total transaction${transactions.length === 1 ? '' : 's'} recorded.`
                                        : 'There are no transactions logged for this specific time period.'}
                                </Text>
                                {transactions.length > 0 && timeFilter !== 'ALL' && (
                                    <Button
                                        mode="contained"
                                        onPress={() => handleTimeFilterChange('ALL')}
                                        buttonColor={colors.primary}
                                        textColor={colors.onPrimary}
                                        style={{ marginTop: 16 }}
                                    >
                                        View All Time ({transactions.length})
                                    </Button>
                                )}
                            </View>
                        )}
                    </View>
                ) : (
                    renderCategoryAnalysis()
                )}
                
                <View style={{ height: Math.max(insets.bottom, 16) + 60 }} />
                
                {showStartPicker && ( <DateTimePicker value={customStart} mode="date" display="default" onValueChange={(e: any, date?: Date) => { setShowStartPicker(false); if (date) setCustomStart(date); }} onDismiss={() => setShowStartPicker(false)} /> )}
                {showEndPicker && ( <DateTimePicker value={customEnd} mode="date" display="default" onValueChange={(e: any, date?: Date) => { setShowEndPicker(false); if (date) setCustomEnd(date); }} onDismiss={() => setShowEndPicker(false)} /> )}
            </ScrollView>

            {/* EDIT LAYOUT MODAL */}
            <Modal visible={isEditingLayout} animationType="fade" transparent={true} onRequestClose={() => setIsEditingLayout(false)}>
                <GestureHandlerRootView style={{ flex: 1 }}>
                    <Pressable style={styles.modalBackdrop} onPress={() => setIsEditingLayout(false)} />
                    <View style={[styles.bottomSheetContainer, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <View style={styles.modalHandleBar} />
                        <View style={styles.editLayoutHeader}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                <AppIcon3D name="tune" size="small" />
                                <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text }}>Customize Analytics</Text>
                            </View>
                            <Text variant="labelSmall" style={{ color: colors.textSecondary, marginTop: 4 }}>Drag to reorder. Toggle to hide sections.</Text>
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
                                <View>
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
                                            ? `Shows affected account & balance (e.g. HDFC: ${formatAmount(12500)})` 
                                            : balanceDisplayMode === 'TOTAL' 
                                            ? `Shows total liquid balance (e.g. Total: ${formatAmount(45200)})` 
                                            : `Shows total for Bank or Cash (e.g. Bank: ${formatAmount(38000)} / Cash: ${formatAmount(7200)})`}
                                    </Text>
                                </View>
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
                                            <Switch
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

            {/* EDIT CATEGORY LAYOUT MODAL */}
            <Modal visible={isEditingCategoryLayout} animationType="fade" transparent={true} onRequestClose={() => setIsEditingCategoryLayout(false)}>
                <GestureHandlerRootView style={{ flex: 1 }}>
                    <Pressable style={styles.modalBackdrop} onPress={() => setIsEditingCategoryLayout(false)} />
                    <View style={[styles.bottomSheetContainer, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <View style={styles.modalHandleBar} />
                        <View style={styles.editLayoutHeader}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                <AppIcon3D name="tune" size="small" />
                                <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text }}>Customize By Category</Text>
                            </View>
                            <Text variant="labelSmall" style={{ color: colors.textSecondary, marginTop: 4 }}>Drag to reorder sections. Toggle to show or hide.</Text>
                        </View>

                        {/* Card Detail Toggles */}
                        <View style={styles.categoryCardOptionsContainer}>
                            <View style={styles.categoryCardOptionRow}>
                                <View style={{ flex: 1, marginRight: 8 }}>
                                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Show Card Metrics</Text>
                                    <Text style={{ fontSize: 11, color: colors.textSecondary }}>Display Avg, Largest, and Latest date inside cards</Text>
                                </View>
                                <Switch
                                    value={showCardMetrics}
                                    color={isDark ? '#6366f1' : colors.primary}
                                    onValueChange={handleToggleCardMetrics}
                                />
                            </View>

                            <View style={[styles.categoryCardOptionRow, { borderTopWidth: 1, borderTopColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)', paddingTop: 8, marginTop: 8 }]}>
                                <View style={{ flex: 1, marginRight: 8 }}>
                                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>Show Quick Action Buttons</Text>
                                    <Text style={{ fontSize: 11, color: colors.textSecondary }}>{"Quick 'Add in...' and transaction list toggle buttons"}</Text>
                                </View>
                                <Switch
                                    value={showCardActions}
                                    color={isDark ? '#6366f1' : colors.primary}
                                    onValueChange={handleToggleCardActions}
                                />
                            </View>
                        </View>

                        <View style={{ height: 260 }}>
                            <DraggableFlatList
                                data={categoryLayout}
                                onDragEnd={({ data }) => setCategoryLayout(data)}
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
                                            <Switch
                                                value={item.visible}
                                                color={isDark ? '#6366f1' : colors.primary}
                                                onValueChange={(val) => {
                                                    const newLayout = categoryLayout.map(w => w.id === item.id ? { ...w, visible: val } : w);
                                                    setCategoryLayout(newLayout);
                                                }}
                                            />
                                        </View>
                                    </ScaleDecorator>
                                )}
                            />
                        </View>

                        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                            <Button 
                                mode="outlined" 
                                style={{ flex: 1, borderRadius: 12, borderColor: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.15)' }} 
                                textColor={colors.text}
                                onPress={() => setCategoryLayout(DEFAULT_CATEGORY_LAYOUT)}
                            >
                                Reset Default
                            </Button>
                            <Button 
                                mode="contained" 
                                buttonColor={isDark ? '#6366f1' : colors.primary} 
                                textColor="#ffffff" 
                                style={{ flex: 1, borderRadius: 12 }} 
                                onPress={() => setIsEditingCategoryLayout(false)}
                            >
                                Done
                            </Button>
                        </View>
                    </View>
                </GestureHandlerRootView>
            </Modal>

            {/* SMART FILTER & PERIOD MODAL */}
            <Modal 
                visible={isFilterModalVisible} 
                animationType="slide" 
                transparent={true} 
                onRequestClose={() => setIsFilterModalVisible(false)}
            >
                <Pressable style={styles.modalBackdrop} onPress={() => setIsFilterModalVisible(false)} />
                <View style={[styles.bottomSheetContainer, { paddingBottom: Math.max(insets.bottom, 24) }]}>
                    <View style={styles.modalHandleBar} />
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                        <AppIcon3D name="filter" size="small" />
                        <Text variant="titleMedium" style={{ fontWeight: 'bold', color: colors.text }}>Analytics Filters</Text>
                    </View>
                    
                    {accountSystemMode !== 'SINGLE' && (
                        <>
                            <Text variant="labelMedium" style={{ color: colors.textSecondary, marginBottom: 8, fontWeight: '700' }}>ACCOUNT FILTER</Text>
                            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
                                {['ALL', 'BANK', 'CASH'].map((type) => {
                                    const isSelected = accountFilter === type;
                                    return (
                                        <Chip 
                                            key={type} 
                                            selected={isSelected} 
                                            onPress={() => setAccountFilter(type as AccountFilter)}
                                            style={[styles.filterChip, isSelected && { backgroundColor: isDark ? '#6366f1' : colors.primary, borderColor: isDark ? '#818cf8' : colors.primary }]}
                                            textStyle={[styles.filterChipText, isSelected && { color: '#ffffff', fontWeight: '800' }]}
                                        >
                                            {type === 'ALL' ? 'All Accounts' : type.charAt(0) + type.slice(1).toLowerCase()}
                                        </Chip>
                                    );
                                })}
                                {accountFilter.startsWith('ID:') && (() => {
                                    const accId = parseInt(accountFilter.replace('ID:', ''), 10);
                                    const acc = accountsMap.get(accId);
                                    return acc ? (
                                        <Chip 
                                            selected 
                                            onPress={() => setAccountFilter('ALL')} 
                                            style={[styles.filterChip, { backgroundColor: isDark ? '#6366f1' : colors.primary, borderColor: isDark ? '#818cf8' : colors.primary }]} 
                                            textStyle={[styles.filterChipText, { color: '#ffffff', fontWeight: '800' }]}
                                        >
                                            {acc.name} (Active)
                                        </Chip>
                                    ) : null;
                                })()}
                            </View>
                        </>
                    )}

                    <Text variant="labelMedium" style={{ color: colors.textSecondary, marginBottom: 8, fontWeight: '700' }}>TIME PERIOD</Text>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>
                        {(['ALL', 'MONTH', 'WEEK', 'DAY', 'CUSTOM'] as TimeFilter[]).map((type) => (
                            <Chip 
                                key={type} 
                                selected={timeFilter === type} 
                                onPress={() => handleTimeFilterChange(type)}
                                style={[styles.filterChip, timeFilter === type && { backgroundColor: colors.primary, borderColor: colors.primary }]}
                                textStyle={[styles.filterChipText, timeFilter === type && { color: colors.onPrimary, fontWeight: '800' }]}
                            >
                                {type === 'ALL' ? 'All Time' : type.charAt(0) + type.slice(1).toLowerCase()}
                            </Chip>
                        ))}
                    </View>

                    {timeFilter === 'CUSTOM' && (
                      <View style={styles.customDateRow}>
                        <Button mode="outlined" compact onPress={() => setShowStartPicker(true)} textColor={colors.text} style={{ flex: 1, borderColor: colors.border }}>
                            {formatDateStr(customStart.toISOString())}
                        </Button>
                        <Text style={{ alignSelf: 'center', marginHorizontal: 8, color: colors.textSecondary }}>to</Text>
                        <Button mode="outlined" compact onPress={() => setShowEndPicker(true)} textColor={colors.text} style={{ flex: 1, borderColor: colors.border }}>
                            {formatDateStr(customEnd.toISOString())}
                        </Button>
                      </View>
                    )}

                    <Button 
                        mode="contained" 
                        buttonColor={colors.primary} 
                        textColor={colors.onPrimary}
                        style={{ marginTop: 12, borderRadius: 8 }} 
                        onPress={() => setIsFilterModalVisible(false)}
                    >
                        {t('common.apply')}
                    </Button>
                </View>
            </Modal>
        </View>
    );
}