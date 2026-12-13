// src/screens/ManageCategoriesScreen.tsx
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { View, StyleSheet, Alert, Keyboard, Platform, TouchableOpacity, RefreshControl, useWindowDimensions } from 'react-native';
import { Text, FAB, IconButton, Divider, Dialog, Portal, TextInput as PaperInput, Button, ActivityIndicator } from 'react-native-paper';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import DraggableFlatList, { ScaleDecorator, RenderItemParams } from 'react-native-draggable-flatlist';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { 
    getCategories, 
    updateCategory, 
    deleteCategory, 
    getCategorySortMode, 
    setCategorySortMode, 
    getCategoryCustomOrder, 
    setCategoryCustomOrder, 
    getCategoryUsageStats, 
    sortCategoriesList 
} from '../database/services';
import { Category, CategorySortMode } from '../types/database';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { isCustomIcon, saveCustomCategoryIcon } from '../utils/categoryIcon';
import { CategoryIcon } from '../components/CategoryIcon';
import { GlassSheenOverlay, RelatedScreenLink, getGlassCardStyle } from '../components/ui';
import { APP_ROUTES } from '../navigation/routes';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { showActionFeedback } from '../services/FeedbackToastService';

export default function ManageCategoriesScreen() {
    const router = useRouter();
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { formatAmount } = useCurrency();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    const [rawCategories, setRawCategories] = useState<Category[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [sortMode, setSortMode] = useState<CategorySortMode>('ALPHABETICAL');
    const [customOrder, setCustomOrder] = useState<number[]>([]);
    const [usageStats, setUsageStats] = useState<Map<number, { totalExpense: number; transactionCount: number }>>(new Map());
    const [isLoading, setIsLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const { isRunning: isMutating, run: runLocked } = useAsyncAction('Updating categories, please wait...');
    const isMountedRef = useRef(true);
    useEffect(() => {
        isMountedRef.current = true;
        return () => { isMountedRef.current = false; };
    }, []);
    
    // UI State for Editing Category
    const [isDialogVisible, setIsDialogVisible] = useState(false);
    const [editingCategory, setEditingCategory] = useState<Category | null>(null);
    const [editName, setEditName] = useState('');
    const [editIcon, setEditIcon] = useState<string>('folder');
    const [editColor, setEditColor] = useState<string>('#6366f1');
    const [isProcessing, setIsProcessing] = useState(false);

    // UI State for Priority Rank Dialog
    const [isPriorityDialogVisible, setIsPriorityDialogVisible] = useState(false);
    const [priorityTargetCategory, setPriorityTargetCategory] = useState<Category | null>(null);
    const [priorityInput, setPriorityInput] = useState<string>('1');

    const loadData = useCallback(async (isActiveCheck?: () => boolean) => {
        try {
            const [fetchedCategories, savedMode, savedOrder, fetchedStats] = await Promise.all([
                getCategories(),
                getCategorySortMode(),
                getCategoryCustomOrder(),
                getCategoryUsageStats(),
            ]);

            if (!isMountedRef.current || (isActiveCheck && !isActiveCheck())) return;

            setRawCategories(fetchedCategories);
            setSortMode(savedMode);
            setCustomOrder(savedOrder);
            setUsageStats(fetchedStats);

            const sorted = sortCategoriesList(fetchedCategories, savedMode, savedOrder, fetchedStats);
            setCategories(sorted);
        } catch (e) {
            console.error('Failed to load categories:', e);
        } finally {
            if (isMountedRef.current && (!isActiveCheck || isActiveCheck())) {
                setIsLoading(false);
                setRefreshing(false);
            }
        }
    }, []);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            loadData(() => isActive);
            return () => { isActive = false; };
        }, [loadData])
    );

    const refreshData = useCallback(async () => {
        await loadData();
    }, [loadData]);

    const onRefresh = useCallback(() => {
        setRefreshing(true);
        loadData();
    }, [loadData]);

    const handleSortModeChange = useCallback(async (newMode: CategorySortMode) => {
        setSortMode(newMode);
        const sorted = sortCategoriesList(rawCategories, newMode, customOrder, usageStats);
        setCategories(sorted);
        try {
            await setCategorySortMode(newMode);
        } catch (e) {
            console.error('Failed to save sort mode:', e);
        }
    }, [rawCategories, customOrder, usageStats]);

    // --- DRAG AND DROP REORDERING ---
    const handleDragEnd = useCallback(async (newData: Category[]) => {
        setCategories(newData); // Update UI Instantly
        const orderedIds = newData.map(cat => cat.id);
        setCustomOrder(orderedIds);
        setSortMode('CUSTOM');
        try {
            await Promise.all([
                setCategoryCustomOrder(orderedIds),
                setCategorySortMode('CUSTOM'),
            ]);
        } catch (e) {
            console.error('Failed to save category order after drag:', e);
        }
    }, []);

    const openPriorityDialog = useCallback((category: Category, currentRank: number) => {
        setPriorityTargetCategory(category);
        setPriorityInput(String(currentRank));
        setIsPriorityDialogVisible(true);
    }, []);

    const handleSavePriority = useCallback(async () => {
        if (!priorityTargetCategory) return;
        const rankNum = parseInt(priorityInput, 10);
        if (isNaN(rankNum) || rankNum < 1 || rankNum > categories.length) {
            Alert.alert(
                t('manageCategories.priorityPromptTitle'),
                `Please enter a number between 1 and ${categories.length}.`
            );
            return;
        }

        const targetIndex = rankNum - 1;
        const currentIndex = categories.findIndex(c => c.id === priorityTargetCategory.id);
        if (currentIndex === -1 || currentIndex === targetIndex) {
            setIsPriorityDialogVisible(false);
            return;
        }

        await runLocked(
            async () => {
                setIsProcessing(true);
                try {
                    const newCategories = [...categories];
                    const [removed] = newCategories.splice(currentIndex, 1);
                    newCategories.splice(targetIndex, 0, removed);

                    const newOrderIds = newCategories.map(c => c.id);
                    setCategories(newCategories);
                    setCustomOrder(newOrderIds);
                    setSortMode('CUSTOM');
                    setIsPriorityDialogVisible(false);

                    await Promise.all([
                        setCategoryCustomOrder(newOrderIds),
                        setCategorySortMode('CUSTOM'),
                    ]);
                } catch (e: any) {
                    if (isMountedRef.current) Alert.alert('Error', e?.message || 'Failed to update priority.');
                } finally {
                    if (isMountedRef.current) setIsProcessing(false);
                }
            },
            { busyMessage: 'Updating category order...' }
        );
    }, [priorityTargetCategory, priorityInput, categories, t, runLocked]);

    const openEditDialog = useCallback((category: Category) => {
        setEditingCategory(category);
        setEditName(category.name);
        setEditIcon(category.icon || 'folder');
        setEditColor(category.color || '#6366f1');
        setIsDialogVisible(true);
    }, []);

    const handlePickEditCustomIcon = useCallback(async () => {
        await runLocked(
            async () => {
                try {
                    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
                    if (!isMountedRef.current) return;
                    if (status !== 'granted') {
                        Alert.alert('Permission Denied', 'Photos permission is required to choose a custom 1:1 category icon.');
                        return;
                    }

                    const result = await ImagePicker.launchImageLibraryAsync({
                        mediaTypes: ['images'],
                        allowsEditing: true,
                        aspect: [1, 1], // Strict 1:1 ratio
                        quality: 0.85,
                    });

                    if (!isMountedRef.current) return;
                    if (!result.canceled && result.assets && result.assets.length > 0) {
                        const pickedUri = result.assets[0].uri;
                        const savedCustomIcon = await saveCustomCategoryIcon(pickedUri);
                        if (isMountedRef.current) setEditIcon(savedCustomIcon);
                    }
                } catch (e: any) {
                    if (isMountedRef.current) Alert.alert('Error', e.message || 'Failed to select custom icon.');
                }
            },
            { busyMessage: 'Opening photo picker...' }
        );
    }, [runLocked]);

    const handleSaveEdit = useCallback(async () => {
        Keyboard.dismiss();
        if (!editingCategory) return;
        if (!editName.trim()) {
            Alert.alert("Error", "Category name cannot be empty");
            return;
        }

        await runLocked(
            async () => {
                setIsProcessing(true);
                try {
                    await updateCategory(editingCategory.id, editName.trim(), editIcon, editColor);
                    if (!isMountedRef.current) return;
                    setIsDialogVisible(false);
                    await refreshData();
                } catch (e: any) {
                    if (isMountedRef.current) Alert.alert("Error", e.message || "Failed to update category");
                } finally {
                    if (isMountedRef.current) setIsProcessing(false);
                }
            },
            { busyMessage: 'Saving category, please wait...' }
        );
    }, [editingCategory, editName, editIcon, editColor, refreshData, runLocked]);

    const handleDelete = useCallback((id: number) => {
        if (isProcessing || isMutating) {
            showActionFeedback('Category update in progress...');
            return;
        }
        Alert.alert(
            "Delete Category",
            "Are you sure? Transactions using this category will be un-categorized.",
            [
                { text: "Cancel", style: "cancel" },
                { 
                    text: "Delete", 
                    style: "destructive", 
                    onPress: () => {
                        runLocked(
                            async () => {
                                setIsProcessing(true);
                                try {
                                    await deleteCategory(id);
                                    await refreshData();
                                } catch (e: any) {
                                    if (isMountedRef.current) Alert.alert("Error", e.message || "Failed to delete category.");
                                } finally {
                                    if (isMountedRef.current) setIsProcessing(false);
                                }
                            },
                            { busyMessage: 'Deleting category...' }
                        );
                    }
                }
            ]
        );
    }, [isProcessing, isMutating, refreshData, runLocked]);

    const keyExtractor = useCallback((item: Category) => item.id.toString(), []);
    const onDragEnd = useCallback(({ data }: { data: Category[] }) => {
        handleDragEnd(data);
    }, [handleDragEnd]);

    const renderCategoryItem = useCallback(({ item, drag, isActive, getIndex }: RenderItemParams<Category>) => {
        const index = getIndex ? (getIndex() ?? 0) : categories.findIndex(c => c.id === item.id);
        const rank = index + 1;
        const spent = item.totalExpense ?? 0;
        const count = item.transactionCount ?? 0;

        return (
            <ScaleDecorator>
                <View style={[styles.categoryRow, isActive && styles.activeItem]}>
                    {/* Drag Grip Handle — Exactly like ManageAccountsScreen */}
                    <TouchableOpacity 
                        onLongPress={drag} 
                        delayLongPress={100}
                        style={styles.dragHandle}
                        activeOpacity={0.7}
                        accessibilityLabel="Drag to reorder"
                    >
                        <MaterialCommunityIcons 
                            name="drag-horizontal" 
                            size={24} 
                            color={isActive ? (isDark ? '#818cf8' : colors.primary) : colors.textMuted} 
                        />
                    </TouchableOpacity>

                    {/* Category Icon */}
                    <View style={[styles.iconBox, { backgroundColor: (item.color || colors.primary) + (isDark ? '35' : '18') }]}>
                        <CategoryIcon icon={item.icon} size={22} color={item.color || colors.primary} />
                    </View>

                    {/* Category Info */}
                    <View style={styles.textContainer}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Text style={[styles.categoryName, { color: colors.text }]} numberOfLines={1}>
                                {item.name}
                            </Text>
                            {isCustomIcon(item.icon) && (
                                <Text style={{ fontSize: 9, color: colors.primary, fontWeight: '700' }}>
                                    {t('manageCategories.customIconBadge')}
                                </Text>
                            )}
                        </View>

                        {/* Subtitle / Dynamic Stats Badge */}
                        <View style={styles.statsRow}>
                            {sortMode === 'CUSTOM' ? (
                                <TouchableOpacity 
                                    onPress={() => openPriorityDialog(item, rank)}
                                    style={[styles.priorityPill, { backgroundColor: colors.primary + '18', borderColor: colors.primary + '40' }]}
                                    activeOpacity={0.6}
                                >
                                    <MaterialCommunityIcons name="format-list-numbered" size={11} color={colors.primary} style={{ marginRight: 3 }} />
                                    <Text style={[styles.priorityPillText, { color: colors.primary }]}>
                                        {t('manageCategories.priorityBadge', { rank })}
                                    </Text>
                                </TouchableOpacity>
                            ) : sortMode === 'MOST_EXPENSE' ? (
                                <Text style={[styles.statsText, { color: colors.textSecondary }]}>
                                    <Text style={{ fontWeight: '700', color: colors.text }}>{formatAmount(spent)}</Text> • {t('manageCategories.usedCount', { count })}
                                </Text>
                            ) : sortMode === 'MOST_TRANSACTIONS' ? (
                                <Text style={[styles.statsText, { color: colors.textSecondary }]}>
                                    <Text style={{ fontWeight: '700', color: colors.text }}>{t('manageCategories.usedCount', { count })}</Text> • {formatAmount(spent)}
                                </Text>
                            ) : (
                                <TouchableOpacity 
                                    onPress={() => openPriorityDialog(item, rank)}
                                    style={{ flexDirection: 'row', alignItems: 'center' }}
                                    activeOpacity={0.7}
                                >
                                    <Text style={[styles.statsText, { color: colors.textSecondary }]}>
                                        {spent > 0 || count > 0 
                                            ? `${formatAmount(spent)} • ${t('manageCategories.usedCount', { count })}` 
                                            : `#${rank} • ${t('manageCategories.changePriority')}`}
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    </View>

                    {/* Actions */}
                    <View style={styles.actionRow}>
                        <IconButton 
                            icon="pencil-outline" 
                            iconColor={colors.primary} 
                            size={20} 
                            style={styles.compactIconButton}
                            onPress={() => openEditDialog(item)} 
                            disabled={isProcessing} 
                        />
                        <IconButton 
                            icon="trash-can-outline" 
                            iconColor={colors.error} 
                            size={20} 
                            style={styles.compactIconButton}
                            onPress={() => handleDelete(item.id)} 
                            disabled={isProcessing} 
                        />
                    </View>
                </View>
                {index !== categories.length - 1 && <Divider style={{ marginLeft: 68, backgroundColor: colors.divider }} />}
            </ScaleDecorator>
        );
    }, [categories, styles, isDark, colors, sortMode, openPriorityDialog, formatAmount, t, openEditDialog, handleDelete, isProcessing]);

    if (isLoading) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color={colors.primary} />
            </View>
        );
    }

    const isEditCustom = isCustomIcon(editIcon);

    const sortOptions: { mode: CategorySortMode; label: string; icon: string }[] = [
        { mode: 'ALPHABETICAL', label: t('manageCategories.sortByAlphabetical'), icon: 'sort-alphabetical-ascending' },
        { mode: 'CUSTOM', label: t('manageCategories.sortByPriority'), icon: 'format-list-numbered' },
        { mode: 'MOST_EXPENSE', label: t('manageCategories.sortByExpense'), icon: 'cash-multiple' },
        { mode: 'MOST_TRANSACTIONS', label: t('manageCategories.sortByTransactions'), icon: 'chart-bar' },
    ];

    return (
        <GestureHandlerRootView style={styles.container}>
            {/* ── TOP SORT SELECTOR BAR ── */}
            <View style={styles.sortHeaderCard}>
                <GlassSheenOverlay borderRadius={16} variant="subtle" />
                <View style={styles.sortTitleRow}>
                    <MaterialCommunityIcons name="sort" size={16} color={colors.primary} />
                    <Text style={[styles.sortHeaderTitle, { color: colors.textSecondary }]}>
                        {t('manageCategories.sortMode').toUpperCase()}
                    </Text>
                </View>

                <View style={styles.sortPillsRow}>
                    {sortOptions.map(opt => {
                        const isSelected = sortMode === opt.mode;
                        return (
                            <TouchableOpacity
                                key={opt.mode}
                                onPress={() => handleSortModeChange(opt.mode)}
                                style={[
                                    styles.sortPill,
                                    {
                                        backgroundColor: isSelected 
                                            ? colors.primary 
                                            : (isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)'),
                                        borderColor: isSelected ? colors.primary : colors.border,
                                    }
                                ]}
                                activeOpacity={0.7}
                                accessibilityRole="button"
                                accessibilityState={{ selected: isSelected }}
                            >
                                <MaterialCommunityIcons
                                    name={opt.icon as any}
                                    size={14}
                                    color={isSelected ? colors.onPrimary : colors.text}
                                    style={{ marginRight: 4 }}
                                />
                                <Text
                                    style={[
                                        styles.sortPillText,
                                        {
                                            color: isSelected ? colors.onPrimary : colors.text,
                                            fontWeight: isSelected ? '700' : '500',
                                        }
                                    ]}
                                >
                                    {opt.label}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>

                {/* Mode Explanation Notice */}
                <View style={[styles.modeNoticeBox, { backgroundColor: isDark ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.02)' }]}>
                    <MaterialCommunityIcons 
                        name={sortMode === 'CUSTOM' ? 'information-outline' : 'lightning-bolt-outline'} 
                        size={14} 
                        color={colors.primary} 
                        style={{ marginRight: 6, marginTop: 1 }}
                    />
                    <Text style={[styles.modeNoticeText, { color: colors.textSecondary }]}>
                        {sortMode === 'ALPHABETICAL' && `${t('manageCategories.sortByAlphabetical')}: Default alphabetical sorting when adding expenses. Long-press drag handle to customize priority.`}
                        {sortMode === 'CUSTOM' && `${t('manageCategories.sortByPriority')}: Hold and drag handle to rearrange, or tap priority badge to set rank.`}
                        {sortMode === 'MOST_EXPENSE' && `${t('manageCategories.sortByExpense')}: ${t('manageCategories.autoSortedNotice')} Dragging any item switches to custom priority.`}
                        {sortMode === 'MOST_TRANSACTIONS' && `${t('manageCategories.sortByTransactions')}: ${t('manageCategories.autoSortedNotice')} Dragging any item switches to custom priority.`}
                    </Text>
                </View>
            </View>

            {/* ── CATEGORY BUDGETS CROSS-LINK ── */}
            <RelatedScreenLink
                testID="manage-categories-budgets-link"
                icon="chart-pie"
                prompt="Looking to set spending limits?"
                actionLabel="Category Budgets"
                onPress={() => router.push(APP_ROUTES.MANAGE_BUDGETS)}
                style={{ marginHorizontal: 16, marginBottom: 10 }}
            />

            {/* ── DRAGGABLE CATEGORIES LIST ── */}
            <View style={styles.card}>
                {categories.length === 0 ? (
                    <View style={{ padding: 20 }}>
                        <Text variant="bodyMedium" style={styles.noDataText}>{t('manageCategories.noCategories')}</Text>
                    </View>
                ) : (
                    <View style={{ flex: 1 }}>
                        <DraggableFlatList
                            data={categories}
                            onDragEnd={onDragEnd}
                            keyExtractor={keyExtractor}
                            showsVerticalScrollIndicator={false}
                            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />}
                            contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 80 }}
                            initialNumToRender={14}
                            maxToRenderPerBatch={12}
                            windowSize={7}
                            renderItem={renderCategoryItem}
                        />
                    </View>
                )}
            </View>

            <FAB 
                icon="plus" 
                style={[styles.fab, { bottom: Math.max(insets.bottom, 16) }]} 
                onPress={() => router.push(APP_ROUTES.ADD_CATEGORY)} 
                label={t('manageCategories.addCategory')} 
                color={colors.fabIcon}
            />

            {/* ── EDIT CATEGORY DIALOG ── */}
            <Portal>
                <Dialog visible={isDialogVisible} onDismiss={() => !isProcessing && setIsDialogVisible(false)} style={styles.dialogCard}>
                    <Dialog.Title style={{ color: colors.text, fontWeight: 'bold' }}>{t('manageCategories.editCategory')}</Dialog.Title>
                    <Dialog.ScrollArea style={{ maxHeight: Math.min(380, windowHeight * 0.52), paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            bottomOffset={Platform.OS === 'ios' ? 28 : 24}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
                            <PaperInput 
                                key={isDialogVisible ? `edit-cat-${editingCategory?.id ?? 'cat'}` : 'edit-cat-closed'}
                                label={t('manageCategories.categoryName')} 
                                defaultValue={editName} 
                                onChangeText={setEditName} 
                                mode="outlined" 
                                autoCorrect={false}
                                spellCheck={false}
                                disabled={isProcessing}
                                textColor={colors.text}
                                outlineColor={colors.border}
                                activeOutlineColor={colors.primary}
                                style={{ backgroundColor: colors.surfaceVariant, marginBottom: 16 }}
                            />

                            {/* ── 1:1 Custom Icon Edit Option ── */}
                            <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.textSecondary, marginBottom: 8, letterSpacing: 0.5 }}>
                                {t('manageCategories.customIconTitle').toUpperCase()}
                            </Text>
                            <View style={[styles.dialogIconBox, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}>
                                <View style={[styles.dialogIconPreview, { backgroundColor: editColor + (isDark ? '35' : '20'), borderColor: editColor }]}>
                                    <CategoryIcon icon={editIcon} size={28} color={editColor} />
                                </View>
                                <View style={{ flex: 1, gap: 6 }}>
                                    <Button
                                        mode={isEditCustom ? 'contained' : 'outlined'}
                                        compact
                                        icon="image-plus"
                                        onPress={handlePickEditCustomIcon}
                                        disabled={isProcessing}
                                        buttonColor={isEditCustom ? colors.primary : undefined}
                                        textColor={isEditCustom ? colors.onPrimary : colors.primary}
                                        style={{ borderRadius: 8 }}
                                    >
                                        {isEditCustom ? t('manageCategories.changePhoto') : t('manageCategories.uploadPhoto')}
                                    </Button>
                                    {isEditCustom && (
                                        <Button
                                            mode="text"
                                            compact
                                            onPress={() => setEditIcon('folder')}
                                            disabled={isProcessing}
                                            textColor={colors.textSecondary}
                                        >
                                            {t('manageCategories.resetToDefault')}
                                        </Button>
                                    )}
                                </View>
                            </View>
                            <RelatedScreenLink
                                testID="edit-category-budgets-link"
                                icon="chart-pie"
                                prompt="Set a monthly cap for categories?"
                                actionLabel="Manage Budgets"
                                onPress={() => {
                                    setIsDialogVisible(false);
                                    router.push(APP_ROUTES.MANAGE_BUDGETS);
                                }}
                                style={{ marginTop: 14 }}
                            />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setIsDialogVisible(false)} disabled={isProcessing || isMutating} textColor={colors.textSecondary}>{t('common.cancel')}</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={handleSaveEdit} loading={isProcessing || isMutating} disabled={isProcessing || isMutating}>{t('common.save')}</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* ── SET PRIORITY RANK DIALOG ── */}
                <Dialog visible={isPriorityDialogVisible} onDismiss={() => !(isProcessing || isMutating) && setIsPriorityDialogVisible(false)} style={styles.dialogCard}>
                    <Dialog.Title style={{ color: colors.text, fontWeight: 'bold' }}>
                        {t('manageCategories.priorityPromptTitle')}
                    </Dialog.Title>
                    <Dialog.Content>
                        <Text style={{ color: colors.textSecondary, fontSize: 13, marginBottom: 16 }}>
                            {t('manageCategories.priorityPromptDesc', { name: priorityTargetCategory?.name || '' })}
                        </Text>
                        <PaperInput
                            key={isPriorityDialogVisible ? `prio-${priorityTargetCategory?.id ?? 'prio'}` : 'prio-closed'}
                            mode="outlined"
                            label="Priority Rank"
                            defaultValue={priorityInput}
                            onChangeText={setPriorityInput}
                            keyboardType="numeric"
                            autoCorrect={false}
                            spellCheck={false}
                            placeholder={`1 - ${categories.length}`}
                            textColor={colors.text}
                            outlineColor={colors.border}
                            activeOutlineColor={colors.primary}
                            style={{ backgroundColor: colors.surfaceVariant }}
                            autoFocus
                        />
                        <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 8 }}>
                            Rank 1 puts this category at the very top when adding expenses.
                        </Text>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setIsPriorityDialogVisible(false)} disabled={isProcessing || isMutating} textColor={colors.textSecondary}>
                            {t('common.cancel')}
                        </Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} loading={isProcessing || isMutating} disabled={isProcessing || isMutating} onPress={handleSavePriority}>
                            {t('common.save')}
                        </Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </GestureHandlerRootView>
    );
}

const createStyles = (colors: AppColors, isDark: boolean, frostedGlass = true) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    sortHeaderCard: {
        marginHorizontal: 16,
        marginTop: 12,
        marginBottom: 8,
        padding: 12,
        ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }),
    },
    sortTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 10,
    },
    sortHeaderTitle: {
        fontSize: 11,
        fontWeight: '700',
        letterSpacing: 0.8,
    },
    sortPillsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    sortPill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 20,
        borderWidth: 1,
    },
    sortPillText: {
        fontSize: 12,
    },
    modeNoticeBox: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        marginTop: 10,
        padding: 8,
        borderRadius: 8,
    },
    modeNoticeText: {
        fontSize: 11,
        lineHeight: 16,
        flex: 1,
    },
    card: { 
        flex: 1,
        marginHorizontal: 16, 
        marginBottom: 16,
        ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 20, elevated: 'medium' }),
    },
    categoryRow: { 
        flexDirection: 'row', 
        alignItems: 'center', 
        paddingVertical: 10, 
        paddingHorizontal: 8,
        backgroundColor: 'transparent',
    },
    activeItem: { 
        backgroundColor: colors.surfaceVariant, 
        elevation: 4,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.15,
        shadowRadius: 4,
    },
    dragHandle: { 
        paddingRight: 8, 
        paddingLeft: 4,
        paddingVertical: 8, 
        justifyContent: 'center',
    },
    iconBox: { 
        width: 40, 
        height: 40, 
        borderRadius: 20, 
        alignItems: 'center', 
        justifyContent: 'center', 
        marginRight: 10,
    },
    textContainer: { 
        flex: 1, 
        justifyContent: 'center', 
        marginRight: 4,
    },
    categoryName: { 
        fontSize: 15, 
        fontWeight: '700',
    },
    statsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 2,
    },
    statsText: {
        fontSize: 11,
    },
    priorityPill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 10,
        borderWidth: 1,
        alignSelf: 'flex-start',
    },
    priorityPillText: {
        fontSize: 10,
        fontWeight: '700',
    },
    noDataText: { 
        color: colors.textMuted, 
        fontStyle: 'italic', 
        textAlign: 'center', 
        marginVertical: 20, 
    },
    actionRow: { 
        flexDirection: 'row', 
        alignItems: 'center',
    },
    compactIconButton: {
        margin: 0,
        padding: 0,
        width: 32,
        height: 32,
    },
    fab: { 
        position: 'absolute', 
        margin: 16, 
        right: 0, 
        backgroundColor: colors.fabBg, 
    },
    dialogCard: { 
        backgroundColor: colors.card, 
        borderRadius: 20, 
        borderWidth: isDark ? 1 : 0, 
        borderColor: colors.border, 
    },
    dialogIconBox: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        gap: 12,
    },
    dialogIconPreview: {
        width: 48,
        height: 48,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1.5,
    },
});
