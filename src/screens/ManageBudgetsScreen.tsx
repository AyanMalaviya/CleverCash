// src/screens/ManageBudgetsScreen.tsx
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { 
    View, StyleSheet, ScrollView, RefreshControl, Alert, Keyboard, 
    TouchableOpacity, Modal, Pressable 
} from 'react-native';
import { 
    Card, Text, FAB, IconButton, 
    TextInput as PaperInput, Button, ActivityIndicator, ProgressBar 
} from 'react-native-paper';
import { useFocusEffect, useRouter } from 'expo-router';
import { APP_ROUTES } from '../navigation/routes';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { 
    getBudgetProgress, setCategoryBudget, deleteCategoryBudget, 
    getCategories 
} from '../database/services';
import { 
    BudgetPeriod, Category, CategoryBudgetProgress, BudgetPeriodSummary 
} from '../types/database';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { isBudgetAlertsEnabled, setBudgetAlertsEnabled } from '../services/BudgetAlertService';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { showActionFeedback } from '../services/FeedbackToastService';
import { AppIcon3D } from '../components/AppIcon3D';
import { GlassSheenOverlay, KeyboardModalContainer, RelatedScreenLink, getGlassCardStyle } from '../components/ui';

const PERIOD_LABELS: Record<BudgetPeriod, { label: string; periodName: string; cycleName: string }> = {
    WEEKLY: { label: 'Weekly', periodName: 'Week', cycleName: 'This Week' },
    MONTHLY: { label: 'Monthly', periodName: 'Month', cycleName: 'This Month' },
    YEARLY: { label: 'Yearly', periodName: 'Year', cycleName: 'This Year' },
};

const PRESET_AMOUNTS = [500, 1000, 2000, 5000, 10000];

const getStatusColor = (percentage: number, colors: AppColors): { color: string; label: string; bg: string } => {
    if (percentage >= 100) {
        return { color: colors.error, label: 'Over Budget', bg: colors.errorLight };
    }
    if (percentage >= 75) {
        return { color: colors.warning, label: 'Caution', bg: colors.warningLight };
    }
    return { color: colors.success, label: 'On Track', bg: colors.successLight };
};

export default function ManageBudgetsScreen() {
    const router = useRouter();
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { formatAmount, formatCompact, currencySymbol } = useCurrency();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    // Active period tab (default to MONTHLY)
    const [selectedPeriod, setSelectedPeriod] = useState<BudgetPeriod>('MONTHLY');
    const [isLoading, setIsLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [isProcessing, setIsProcessing] = useState(false);
    const [budgetAlertsEnabled, setBudgetAlertsEnabledState] = useState(true);
    const { isRunning: isMutating, run: runLocked } = useAsyncAction('Saving budget, please wait...');
    const isBusy = isProcessing || isMutating;
    const isMountedRef = useRef(true);
    const hasLoadedRef = useRef(false);
    const selectedPeriodRef = useRef<BudgetPeriod>('MONTHLY');
    const loadSeqRef = useRef(0);
    useEffect(() => {
        selectedPeriodRef.current = selectedPeriod;
    }, [selectedPeriod]);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    // Budget progress data
    const [summary, setSummary] = useState<BudgetPeriodSummary>({
        period: 'MONTHLY',
        totalBudget: 0,
        totalSpent: 0,
        remaining: 0,
        percentage: 0,
        isOverBudget: false,
        budgetsCount: 0,
        overBudgetCount: 0,
    });
    const [budgetItems, setBudgetItems] = useState<CategoryBudgetProgress[]>([]);
    const [allCategories, setAllCategories] = useState<Category[]>([]);

    // Modal state for Add/Edit
    const [modalVisible, setModalVisible] = useState(false);
    const [editingBudget, setEditingBudget] = useState<CategoryBudgetProgress | null>(null);
    const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
    const [budgetAmount, setBudgetAmount] = useState('');
    const [budgetInputKey, setBudgetInputKey] = useState(0);
    const [modalPeriod, setModalPeriod] = useState<BudgetPeriod>('MONTHLY');

    // Fetch data
    const loadBudgetData = useCallback(async (period: BudgetPeriod, showFullLoader = false) => {
        const seq = ++loadSeqRef.current;
        if (showFullLoader && isMountedRef.current) {
            setIsLoading(true);
        }
        try {
            const [progressData, cats] = await Promise.all([
                getBudgetProgress(period),
                getCategories(),
            ]);
            if (!isMountedRef.current || seq !== loadSeqRef.current) return;
            hasLoadedRef.current = true;
            setSummary(progressData.summary);
            setBudgetItems(progressData.items);
            setAllCategories(cats);
        } catch (error) {
            console.error('Failed to load budget data:', error);
        } finally {
            if (isMountedRef.current && seq === loadSeqRef.current) {
                setIsLoading(false);
                setRefreshing(false);
            }
        }
    }, []);

    const onRefresh = useCallback(() => {
        setRefreshing(true);
        loadBudgetData(selectedPeriodRef.current, false);
    }, [loadBudgetData]);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            isBudgetAlertsEnabled().then(val => {
                if (isActive && isMountedRef.current) setBudgetAlertsEnabledState(val);
            }).catch(() => {});
            loadBudgetData(selectedPeriodRef.current, !hasLoadedRef.current);
            return () => { isActive = false; };
        }, [loadBudgetData])
    );

    const handleToggleAlerts = useCallback(async () => {
        await runLocked(
            async () => {
                const next = !budgetAlertsEnabled;
                setBudgetAlertsEnabledState(next);
                try {
                    await setBudgetAlertsEnabled(next);
                    if (!isMountedRef.current) return;
                    Alert.alert(
                        next ? "Budget Alerts Enabled 🔔" : "Budget Alerts Disabled 🔕",
                        next
                            ? "You will receive real-time notifications when category spending reaches 80% or exceeds 100% of your budget limit."
                            : "Budget crossing notifications have been muted."
                    );
                } catch {
                    if (isMountedRef.current) setBudgetAlertsEnabledState(!next);
                }
            },
            { busyMessage: 'Updating alert settings...' }
        );
    }, [budgetAlertsEnabled, runLocked]);

    const handlePeriodChange = useCallback((period: BudgetPeriod) => {
        if (period === selectedPeriodRef.current) return;
        selectedPeriodRef.current = period;
        setSelectedPeriod(period);
        setRefreshing(true);
        loadBudgetData(period, false);
    }, [loadBudgetData]);

    // Open Add Budget modal
    const handleOpenAdd = (presetCategory?: Category) => {
        setEditingBudget(null);
        setModalPeriod(selectedPeriod);
        if (presetCategory) {
            setSelectedCategoryId(presetCategory.id);
        } else {
            // Pick first category that doesn't have a budget in this period
            const budgetedIds = new Set(budgetItems.map(b => b.category_id));
            const availableCat = allCategories.find(c => !budgetedIds.has(c.id));
            setSelectedCategoryId(availableCat ? availableCat.id : (allCategories[0]?.id ?? null));
        }
        setBudgetAmount('');
        setBudgetInputKey(k => k + 1);
        setModalVisible(true);
    };

    // Open Edit Budget modal
    const handleOpenEdit = (item: CategoryBudgetProgress) => {
        setEditingBudget(item);
        setSelectedCategoryId(item.category_id);
        setBudgetAmount(item.amount.toString());
        setBudgetInputKey(k => k + 1);
        setModalPeriod(item.period);
        setModalVisible(true);
    };

    // Save Budget
    const handleSaveBudget = useCallback(async () => {
        Keyboard.dismiss();
        if (!selectedCategoryId) {
            Alert.alert('Required', 'Please select a category for this budget.');
            return;
        }

        const amountNum = parseFloat(budgetAmount);
        if (isNaN(amountNum) || amountNum <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid budget amount greater than 0.');
            return;
        }

        await runLocked(
            async () => {
                setIsProcessing(true);
                try {
                    await setCategoryBudget(selectedCategoryId, amountNum, modalPeriod);
                    if (!isMountedRef.current) return;
                    setModalVisible(false);
                    await loadBudgetData(selectedPeriodRef.current, false);
                } catch (error: any) {
                    if (isMountedRef.current) {
                        Alert.alert('Error', error.message || 'Failed to save budget.');
                    }
                } finally {
                    if (isMountedRef.current) setIsProcessing(false);
                }
            },
            { busyMessage: 'Saving budget, please wait...' }
        );
    }, [selectedCategoryId, budgetAmount, modalPeriod, runLocked, loadBudgetData]);

    // Delete Budget
    const handleDeleteBudget = useCallback((item: CategoryBudgetProgress) => {
        if (isBusy) {
            showActionFeedback('Action already in progress...');
            return;
        }
        Alert.alert(
            'Remove Budget',
            `Are you sure you want to delete the ${item.period.toLowerCase()} budget for ${item.category_name}?`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: () => {
                        runLocked(
                            async () => {
                                setIsProcessing(true);
                                try {
                                    await deleteCategoryBudget(item.id);
                                    await loadBudgetData(selectedPeriodRef.current, false);
                                } catch (error: any) {
                                    if (isMountedRef.current) {
                                        Alert.alert('Error', error.message || 'Failed to delete budget.');
                                    }
                                } finally {
                                    if (isMountedRef.current) setIsProcessing(false);
                                }
                            },
                            { busyMessage: 'Deleting budget...' }
                        );
                    },
                },
            ]
        );
    }, [isBusy, runLocked, loadBudgetData]);

    // Unbudgeted categories for quick-add suggestions
    const unbudgetedCategories = useMemo(() => {
        const budgetedIds = new Set(budgetItems.map(b => b.category_id));
        return allCategories.filter(c => !budgetedIds.has(c.id));
    }, [allCategories, budgetItems]);

    // Active period metadata
    const activePeriodMeta = PERIOD_LABELS[selectedPeriod];
    const overallStatus = getStatusColor(summary.percentage, colors);

    if (isLoading) {
        return (
            <View style={[styles.container, styles.centered]}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={{ marginTop: 12, color: colors.textSecondary }}>{t('manageBudgets.loadingBudgets')}</Text>
            </View>
        );
    }

    return (
        <View style={styles.container}>
            {/* ── PERIOD TABS (Weekly, Monthly [Default], Yearly) ── */}
            <View style={styles.tabsContainer}>
                {(['WEEKLY', 'MONTHLY', 'YEARLY'] as BudgetPeriod[]).map((period) => {
                    const isSelected = selectedPeriod === period;
                    return (
                        <TouchableOpacity
                            key={period}
                            activeOpacity={0.7}
                            onPress={() => handlePeriodChange(period)}
                            style={[
                                styles.tabButton,
                                isSelected && { backgroundColor: colors.primary, borderColor: colors.primary },
                            ]}
                        >
                            <MaterialCommunityIcons
                                name={period === 'WEEKLY' ? 'calendar-week' : period === 'MONTHLY' ? 'calendar-month' : 'calendar-range'}
                                size={16}
                                color={isSelected ? colors.onPrimary : colors.textSecondary}
                                style={{ marginRight: 6 }}
                            />
                            <Text
                                style={[
                                    styles.tabButtonText,
                                    { color: isSelected ? colors.onPrimary : colors.textSecondary },
                                ]}
                            >
                                {period === 'WEEKLY' ? t('manageBudgets.weekly') : period === 'MONTHLY' ? t('manageBudgets.monthly') : t('manageBudgets.yearly')}
                            </Text>
                        </TouchableOpacity>
                    );
                })}
            </View>

            {/* ── NOTIFICATION ALERT BANNER / TOGGLE ── */}
            <View style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginHorizontal: 16,
                marginBottom: 10,
                paddingHorizontal: 14,
                paddingVertical: 9,
                borderRadius: 14,
                backgroundColor: isDark ? colors.surfaceVariant : '#f8f9ff',
                borderWidth: 1,
                borderColor: isDark ? colors.border : '#e0e7ff',
            }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 }}>
                    <AppIcon3D
                        name="bell"
                        size="xsmall"
                        customColor={budgetAlertsEnabled ? colors.primary : colors.textMuted}
                    />
                    <Text style={{ fontSize: 12, color: colors.text, fontWeight: '600', flex: 1, marginLeft: 8 }}>
                        {budgetAlertsEnabled ? "Alerts enabled at 80% & 100% limit" : "Budget crossing alerts muted"}
                    </Text>
                </View>
                <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={handleToggleAlerts}
                    style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 8,
                        backgroundColor: budgetAlertsEnabled ? (isDark ? '#312e81' : '#e0e7ff') : (isDark ? colors.surface : '#e2e8f0'),
                    }}
                >
                    <Text style={{ fontSize: 11, fontWeight: '700', color: budgetAlertsEnabled ? colors.primary : colors.textSecondary }}>
                        {budgetAlertsEnabled ? 'ENABLED' : 'MUTED'}
                    </Text>
                </TouchableOpacity>
            </View>

            <ScrollView 
                contentContainerStyle={[styles.scrollContent, { paddingBottom: 100 + Math.max(insets.bottom, 16) }]} 
                showsVerticalScrollIndicator={false}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />}
            >
                {/* ── TOP SUMMARY CARD ── */}
                <View style={styles.summaryCard}>
                    <GlassSheenOverlay borderRadius={18} />
                    <Card.Content style={{ padding: 16 }}>
                        <View style={styles.summaryHeaderRow}>
                            <View>
                                <Text style={[styles.summaryCycleName, { color: colors.textSecondary }]}>
                                    {activePeriodMeta.cycleName.toUpperCase()} OVERVIEW
                                </Text>
                                <Text style={[styles.summaryBudgetTitle, { color: colors.text }]}>
                                    {formatAmount(summary.totalSpent)}
                                    <Text style={{ fontSize: 16, fontWeight: 'normal', color: colors.textSecondary }}>
                                        {' '}of {formatAmount(summary.totalBudget)}
                                    </Text>
                                </Text>
                            </View>
                            <View style={[styles.statusBadge, { backgroundColor: overallStatus.bg }]}>
                                <Text style={[styles.statusBadgeText, { color: overallStatus.color }]}>
                                    {summary.percentage.toFixed(0)}% Used
                                </Text>
                            </View>
                        </View>

                        {/* Overall Progress Bar */}
                        <View style={{ marginTop: 12, marginBottom: 8 }}>
                            <ProgressBar
                                progress={Math.min(1, summary.totalBudget > 0 ? summary.totalSpent / summary.totalBudget : 0)}
                                color={overallStatus.color}
                                style={styles.mainProgressBar}
                            />
                        </View>

                        {/* Remaining / Over Indicator */}
                        <View style={styles.summaryFooterRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <MaterialCommunityIcons
                                    name={summary.isOverBudget ? 'alert-circle' : 'check-circle'}
                                    size={16}
                                    color={summary.isOverBudget ? colors.error : colors.success}
                                    style={{ marginRight: 6 }}
                                />
                                <Text style={{ fontSize: 13, fontWeight: '700', color: summary.isOverBudget ? colors.error : colors.text }}>
                                    {summary.isOverBudget
                                        ? `Over budget by ${formatAmount(Math.abs(summary.totalSpent - summary.totalBudget))}`
                                        : `${formatAmount(summary.remaining)} remaining`}
                                </Text>
                            </View>
                            <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                                {summary.budgetsCount} {summary.budgetsCount === 1 ? 'Category' : 'Categories'}
                            </Text>
                        </View>

                        {/* Over budget banner if any individual category is over */}
                        {summary.overBudgetCount > 0 && (
                            <View style={[styles.warningBanner, { backgroundColor: isDark ? '#450a0a' : '#fef2f2', borderColor: isDark ? '#7f1d1d' : '#fecaca' }]}>
                                <MaterialCommunityIcons name="alert" size={16} color={colors.error} style={{ marginRight: 6 }} />
                                <Text style={[styles.warningBannerText, { color: colors.error }]}>
                                    {summary.overBudgetCount} category limit{summary.overBudgetCount > 1 ? 's' : ''} exceeded
                                </Text>
                            </View>
                        )}
                    </Card.Content>
                </View>

                {/* ── CATEGORY BUDGETS LIST ── */}
                <View style={styles.sectionHeaderRow}>
                    <Text style={[styles.sectionTitle, { color: colors.text }]}>
                        {t('manageBudgets.title')} ({budgetItems.length})
                    </Text>
                    {budgetItems.length > 0 && (
                        <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={() => handleOpenAdd()}
                            style={[styles.addBtnSmall, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}
                        >
                            <MaterialCommunityIcons name="plus" size={14} color={colors.primary} />
                            <Text style={[styles.addBtnSmallText, { color: colors.primary }]}>{t('manageBudgets.addBudget')}</Text>
                        </TouchableOpacity>
                    )}
                </View>

                {budgetItems.length === 0 ? (
                    <View style={styles.emptyCard}>
                        <GlassSheenOverlay borderRadius={18} variant="subtle" />
                        <Card.Content style={{ alignItems: 'center', paddingVertical: 32 }}>
                            <AppIcon3D name="budget" size="large" />
                            <Text style={[styles.emptyTitle, { color: colors.text, marginTop: 12 }]}>
                                No {activePeriodMeta.label} Budgets
                            </Text>
                            <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
                                Set spending targets for your categories to keep your expenses on track for {activePeriodMeta.cycleName.toLowerCase()}.
                            </Text>
                            <Button
                                mode="contained"
                                buttonColor={colors.primary}
                                textColor={colors.onPrimary}
                                onPress={() => handleOpenAdd()}
                                style={{ marginTop: 16, borderRadius: 12 }}
                                icon="plus"
                            >
                                Set First Budget
                            </Button>
                        </Card.Content>
                    </View>
                ) : (
                    budgetItems.map((item) => {
                        const status = getStatusColor(item.percentage, colors);
                        const progressRatio = item.amount > 0 ? Math.min(1, item.spent / item.amount) : 0;
                        const catColor = item.category_color || colors.primary;

                        return (
                            <View 
                                key={item.id} 
                                style={styles.budgetItemCard}
                            >
                                <GlassSheenOverlay borderRadius={16} variant="subtle" />
                                <Card.Content style={{ padding: 14 }}>
                                    {/* Top row: Category icon, name, status pill, actions */}
                                    <View style={styles.itemTopRow}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
                                            <View style={{ marginRight: 10 }}>
                                                <AppIcon3D 
                                                    name={item.category_icon || 'folder'} 
                                                    size="small" 
                                                    customColor={catColor} 
                                                />
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.categoryName, { color: colors.text }]} numberOfLines={1}>
                                                    {item.category_name}
                                                </Text>
                                                <Text style={[styles.categoryCycleSubtext, { color: colors.textSecondary }]}>
                                                    {activePeriodMeta.label} limit
                                                </Text>
                                            </View>
                                        </View>

                                        <View style={[styles.itemStatusPill, { backgroundColor: status.bg }]}>
                                            <Text style={[styles.itemStatusPillText, { color: status.color }]}>
                                                {status.label}
                                            </Text>
                                        </View>

                                        <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 8 }}>
                                            <TouchableOpacity 
                                                onPress={() => isBusy ? showActionFeedback('Please wait...') : handleOpenEdit(item)}
                                                style={[styles.actionIconBtn, isBusy && { opacity: 0.5 }]}
                                                accessibilityState={{ busy: isBusy }}
                                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                            >
                                                <MaterialCommunityIcons name="pencil-outline" size={18} color={colors.textSecondary} />
                                            </TouchableOpacity>
                                            <TouchableOpacity 
                                                onPress={() => handleDeleteBudget(item)}
                                                style={[styles.actionIconBtn, { marginLeft: 8 }, isBusy && { opacity: 0.5 }]}
                                                accessibilityState={{ busy: isBusy }}
                                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                            >
                                                <MaterialCommunityIcons name="trash-can-outline" size={18} color={colors.error} />
                                            </TouchableOpacity>
                                        </View>
                                    </View>

                                    {/* Progress Bar */}
                                    <View style={{ marginTop: 12, marginBottom: 8 }}>
                                        <ProgressBar
                                            progress={progressRatio}
                                            color={status.color}
                                            style={styles.categoryProgressBar}
                                        />
                                    </View>

                                    {/* Bottom row: Spent vs Budget & Remaining info */}
                                    <View style={styles.itemBottomRow}>
                                        <Text style={[styles.spentAmountText, { color: colors.text }]}>
                                            {formatAmount(item.spent)}{' '}
                                            <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                                                / {formatAmount(item.amount)}
                                            </Text>
                                        </Text>

                                        <Text style={[styles.remainingText, { color: item.isOverBudget ? colors.error : colors.textSecondary }]}>
                                            {item.isOverBudget
                                                ? `Over by ${formatAmount(Math.abs(item.spent - item.amount))} (${item.percentage.toFixed(0)}%)`
                                                : `${formatAmount(item.remaining)} left (${item.percentage.toFixed(0)}%)`}
                                        </Text>
                                    </View>
                                </Card.Content>
                            </View>
                        );
                    })
                )}

                {/* ── UNBUDGETED CATEGORIES SUGGESTIONS ── */}
                {unbudgetedCategories.length > 0 && (
                    <View style={styles.suggestionsSection}>
                        <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 10 }]}>
                            Unbudgeted Categories
                        </Text>
                        <View style={styles.suggestionsGrid}>
                            {unbudgetedCategories.map((cat) => (
                                <TouchableOpacity
                                    key={cat.id}
                                    activeOpacity={0.7}
                                    onPress={() => handleOpenAdd(cat)}
                                    style={[styles.suggestionChip, { backgroundColor: colors.surface, borderColor: colors.border }]}
                                >
                                    <View style={{ marginRight: 6 }}>
                                        <AppIcon3D
                                            name={cat.icon || 'folder'}
                                            size="xsmall"
                                            customColor={cat.color || colors.primary}
                                        />
                                    </View>
                                    <Text style={[styles.suggestionChipText, { color: colors.text }]} numberOfLines={1}>
                                        {cat.name}
                                    </Text>
                                    <MaterialCommunityIcons name="plus" size={14} color={colors.primary} style={{ marginLeft: 4 }} />
                                </TouchableOpacity>
                            ))}
                        </View>
                    </View>
                )}

                <RelatedScreenLink
                    testID="manage-budgets-categories-link"
                    icon="shape-outline"
                    prompt="Need to add or edit categories?"
                    actionLabel="Manage Categories"
                    onPress={() => router.push(APP_ROUTES.MANAGE_CATEGORIES)}
                    style={{ marginTop: 4 }}
                />
            </ScrollView>

            {/* ── FAB TO ADD BUDGET ── */}
            <FAB
                icon="plus"
                label="New Budget"
                style={[styles.fab, { backgroundColor: colors.fabBg, bottom: Math.max(insets.bottom, 16) + 8 }]}
                color={colors.fabIcon}
                disabled={isBusy}
                onPress={() => handleOpenAdd()}
            />

            {/* ── ADD / EDIT BUDGET MODAL ── */}
            <Modal
                visible={modalVisible}
                transparent
                animationType="slide"
                onRequestClose={() => !isBusy && setModalVisible(false)}
            >
                <KeyboardModalContainer
                    active={modalVisible}
                    style={styles.modalAvoidContainer}
                >
                    <Pressable style={styles.modalBackdrop} onPress={() => !isBusy && setModalVisible(false)} />
                    <View style={[styles.modalContent, { backgroundColor: colors.surface, borderColor: colors.border, paddingBottom: Math.max(insets.bottom, 24) }]}>
                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            bounces={false}
                        >
                            <View style={styles.modalHeader}>
                                <View style={{ flex: 1, minWidth: 0, paddingRight: 8 }}>
                                    <Text style={[styles.modalTitle, { color: colors.text }]}>
                                        {editingBudget ? 'Edit Budget' : 'Set Category Budget'}
                                    </Text>
                                    <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
                                        Choose a category, cycle, and maximum spending limit
                                    </Text>
                                </View>
                                <IconButton
                                    icon="close"
                                    size={20}
                                    iconColor={colors.textSecondary}
                                    disabled={isBusy}
                                    onPress={() => setModalVisible(false)}
                                />
                            </View>

                            {/* Cycle Selector */}
                            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>BUDGET CYCLE</Text>
                            <View style={styles.modalPeriodRow}>
                                {(['WEEKLY', 'MONTHLY', 'YEARLY'] as BudgetPeriod[]).map((period) => {
                                    const isSelected = modalPeriod === period;
                                    return (
                                        <TouchableOpacity
                                            key={period}
                                            activeOpacity={0.7}
                                            onPress={() => setModalPeriod(period)}
                                            style={[
                                                styles.modalPeriodBtn,
                                                { borderColor: isSelected ? colors.primary : colors.border },
                                                isSelected && { backgroundColor: isDark ? colors.primaryLight : '#f0e6ff' },
                                            ]}
                                        >
                                            <Text
                                                style={[
                                                    styles.modalPeriodBtnText,
                                                    { color: isSelected ? colors.primary : colors.textSecondary },
                                                ]}
                                            >
                                                {period === 'WEEKLY' ? t('manageBudgets.weekly') : period === 'MONTHLY' ? t('manageBudgets.monthly') : t('manageBudgets.yearly')}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>

                            {/* Category Selector */}
                            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>SELECT CATEGORY</Text>
                            <ScrollView 
                                horizontal 
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={styles.categoryPickerScroll}
                            >
                                {allCategories.map((cat) => {
                                    const isSelected = selectedCategoryId === cat.id;
                                    const catColor = cat.color || colors.primary;
                                    return (
                                        <TouchableOpacity
                                            key={cat.id}
                                            activeOpacity={0.7}
                                            onPress={() => setSelectedCategoryId(cat.id)}
                                            style={[
                                                styles.categoryPickerChip,
                                                { borderColor: isSelected ? colors.primary : colors.border },
                                                isSelected && { backgroundColor: isDark ? colors.surfaceVariant : '#f3f4f6' },
                                            ]}
                                        >
                                            <View style={{ marginRight: 6 }}>
                                                <AppIcon3D 
                                                    name={cat.icon || 'folder'} 
                                                    size="xsmall" 
                                                    customColor={catColor} 
                                                />
                                            </View>
                                            <Text
                                                style={[
                                                    styles.pickerCategoryText,
                                                    { color: isSelected ? colors.primary : colors.text, fontWeight: isSelected ? '700' : '500' },
                                                ]}
                                            >
                                                {cat.name}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>

                            {/* Budget Amount Input */}
                            <Text style={[styles.inputLabel, { color: colors.textSecondary }]}>BUDGET LIMIT ({currencySymbol})</Text>
                            <PaperInput
                                key={`budget-input-${budgetInputKey}`}
                                defaultValue={budgetAmount}
                                onChangeText={setBudgetAmount}
                                keyboardType="numeric"
                                autoCorrect={false}
                                spellCheck={false}
                                placeholder="e.g. 5000"
                                placeholderTextColor={colors.textMuted}
                                style={[styles.amountInput, { backgroundColor: colors.surfaceVariant }]}
                                textColor={colors.text}
                                left={<PaperInput.Affix text={`${currencySymbol} `} />}
                            />

                            {/* Quick Preset Buttons */}
                            <View style={styles.presetsRow}>
                                {PRESET_AMOUNTS.map((preset) => (
                                    <TouchableOpacity
                                        key={preset}
                                        activeOpacity={0.7}
                                        onPress={() => {
                                            setBudgetAmount(preset.toString());
                                            setBudgetInputKey(k => k + 1);
                                        }}
                                        style={[styles.presetChip, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}
                                    >
                                        <Text style={[styles.presetChipText, { color: colors.primary }]}>
                                            {formatCompact(preset)}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </View>

                            {/* Modal Action Buttons */}
                            <View style={styles.modalActionsRow}>
                                <Button
                                    mode="outlined"
                                    disabled={isBusy}
                                    onPress={() => setModalVisible(false)}
                                    style={{ flex: 1, marginRight: 8, borderColor: colors.border }}
                                    textColor={colors.textSecondary}
                                >
                                    {t('common.cancel')}
                                </Button>
                                <Button
                                    mode="contained"
                                    buttonColor={colors.primary}
                                    textColor={colors.onPrimary}
                                    onPress={handleSaveBudget}
                                    loading={isBusy}
                                    disabled={isBusy}
                                    style={{ flex: 1, marginLeft: 8 }}
                                >
                                    {isBusy ? t('common.saving') : editingBudget ? t('manageBudgets.editBudget') : t('manageBudgets.addBudget')}
                                </Button>
                            </View>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>
        </View>
    );
}

const createStyles = (colors: AppColors, isDark: boolean, frostedGlass = true) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    centered: {
        justifyContent: 'center',
        alignItems: 'center',
    },
    tabsContainer: {
        flexDirection: 'row',
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: colors.surface,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
        gap: 8,
    },
    tabButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceVariant,
    },
    tabButtonText: {
        fontSize: 13,
        fontWeight: '700',
    },
    scrollContent: {
        padding: 16,
        paddingBottom: 90,
    },
    summaryCard: {
        marginBottom: 20,
        ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 18, elevated: 'high' }),
    },
    summaryHeaderRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
    },
    summaryCycleName: {
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.8,
        marginBottom: 4,
    },
    summaryBudgetTitle: {
        fontSize: 22,
        fontWeight: '900',
    },
    statusBadge: {
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 12,
    },
    statusBadgeText: {
        fontSize: 12,
        fontWeight: '800',
    },
    mainProgressBar: {
        height: 10,
        borderRadius: 5,
        backgroundColor: isDark ? '#374151' : '#e5e7eb',
    },
    summaryFooterRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 4,
    },
    warningBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
        marginTop: 12,
    },
    warningBannerText: {
        fontSize: 12,
        fontWeight: '700',
    },
    sectionHeaderRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    sectionTitle: {
        fontSize: 15,
        fontWeight: '800',
        letterSpacing: 0.3,
    },
    addBtnSmall: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 10,
        borderWidth: 1,
    },
    addBtnSmallText: {
        fontSize: 12,
        fontWeight: '700',
        marginLeft: 4,
    },
    budgetItemCard: {
        marginBottom: 12,
        ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }),
    },
    itemTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    categoryIconCircle: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    categoryName: {
        fontSize: 14,
        fontWeight: '700',
    },
    categoryCycleSubtext: {
        fontSize: 11,
        marginTop: 1,
    },
    itemStatusPill: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    itemStatusPillText: {
        fontSize: 11,
        fontWeight: '700',
    },
    actionIconBtn: {
        padding: 4,
    },
    categoryProgressBar: {
        height: 8,
        borderRadius: 4,
        backgroundColor: isDark ? '#374151' : '#e5e7eb',
    },
    itemBottomRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    spentAmountText: {
        fontSize: 13,
        fontWeight: '800',
    },
    remainingText: {
        fontSize: 12,
        fontWeight: '600',
    },
    emptyCard: {
        borderRadius: 16,
        borderWidth: 1,
        marginBottom: 20,
    },
    emptyIconCircle: {
        width: 70,
        height: 70,
        borderRadius: 35,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 12,
    },
    emptyTitle: {
        fontSize: 17,
        fontWeight: '800',
        marginBottom: 6,
    },
    emptySubtitle: {
        fontSize: 13,
        textAlign: 'center',
        lineHeight: 18,
        paddingHorizontal: 20,
    },
    suggestionsSection: {
        marginTop: 16,
    },
    suggestionsGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    suggestionChip: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 20,
        borderWidth: 1,
    },
    suggestionChipText: {
        fontSize: 12,
        fontWeight: '600',
        maxWidth: 120,
    },
    fab: {
        position: 'absolute',
        right: 16,
        bottom: 16,
        borderRadius: 28,
    },
    modalAvoidContainer: {
        flex: 1,
        justifyContent: 'flex-end',
    },
    modalBackdrop: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: 'rgba(0,0,0,0.5)',
    },
    modalContent: {
        marginTop: 'auto',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderTopWidth: 1,
        paddingHorizontal: 20,
        paddingTop: 16,
        paddingBottom: 24,
        maxHeight: '85%',
    },
    modalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 16,
    },
    modalTitle: {
        fontSize: 18,
        fontWeight: '800',
    },
    modalSubtitle: {
        fontSize: 12,
        marginTop: 2,
    },
    inputLabel: {
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.5,
        marginBottom: 8,
        marginTop: 10,
    },
    modalPeriodRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 10,
    },
    modalPeriodBtn: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 8,
        borderRadius: 10,
        borderWidth: 1,
    },
    modalPeriodBtnText: {
        fontSize: 12,
        fontWeight: '700',
    },
    categoryPickerScroll: {
        gap: 8,
        paddingVertical: 4,
        marginBottom: 10,
    },
    categoryPickerChip: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 12,
        borderWidth: 1.5,
    },
    pickerIconCircle: {
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 6,
    },
    pickerCategoryText: {
        fontSize: 12,
    },
    amountInput: {
        fontSize: 16,
        borderRadius: 10,
        marginBottom: 10,
    },
    presetsRow: {
        flexDirection: 'row',
        gap: 8,
        marginBottom: 20,
    },
    presetChip: {
        flex: 1,
        alignItems: 'center',
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
    },
    presetChipText: {
        fontSize: 11,
        fontWeight: '700',
    },
    modalActionsRow: {
        flexDirection: 'row',
        marginTop: 8,
    },
});
