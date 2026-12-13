// src/screens/RecycleBinScreen.tsx
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import {
    View,
    StyleSheet,
    FlatList,
    Alert,
    TouchableOpacity,
    RefreshControl,
    Platform,
    StatusBar,
    TextInput,
    ScrollView,
} from 'react-native';
import {
    Text,
    IconButton,
    Button,
    ActivityIndicator,
    Badge,
    Checkbox,
} from 'react-native-paper';
import { NativeDateTimePicker } from '../components/ui/NativeDateTimePicker';
import { GlassSheenOverlay, RelatedScreenLink, getGlassCardStyle } from '../components/ui';
import { useFocusEffect, useRouter } from 'expo-router';
import { APP_ROUTES } from '../navigation/routes';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import {
    getRecycleBinItems,
    restoreRecycleBinItem,
    restoreRecycleBinItems,
    permanentlyDeleteRecycleBinItem,
    permanentlyDeleteRecycleBinItems,
    emptyRecycleBin,
    getAccounts,
} from '../database/services';
import { Account, RecycleBinItem } from '../types/database';
import { parseTxDate } from '../utils/balanceTimeline';
import { formatTxDateTime, loadStoredTimezone } from '../utils/dateUtils';
import { showActionFeedback } from '../services/FeedbackToastService';

type TypeFilter = 'ALL' | 'EXPENSE' | 'INCOME' | 'TRANSFER';
type DateFieldMode = 'DELETED' | 'TX';
type DatePreset = 'ALL' | 'TODAY' | '7D' | '30D' | 'CUSTOM';
type SortMode = 'DELETED_DESC' | 'DELETED_ASC' | 'TX_DESC' | 'TX_ASC' | 'AMOUNT_DESC';

interface ParsedRecycleItem extends RecycleBinItem {
    txDateIso: string;
    txMs: number;
    deletedMs: number;
    notes: string;
    toAccountName: string | null;
    skipBalanceRollback: boolean;
    hasReceipt: boolean;
    txDateFormatted: string;
    deletedAtFormatted: string;
}

function formatDeletedTime(deletedAt: string): string {
    const date = parseTxDate(deletedAt);
    if (isNaN(date.getTime())) return '';
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();

    const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (isToday) return `Today, ${timeStr}`;

    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) {
        return `Yesterday, ${timeStr}`;
    }

    return `${date.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })}, ${timeStr}`;
}

const formatShortDate = (d: Date): string =>
    d.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' });

const startOfDay = (d: Date): Date => {
    const copy = new Date(d);
    copy.setHours(0, 0, 0, 0);
    return copy;
};

const endOfDay = (d: Date): Date => {
    const copy = new Date(d);
    copy.setHours(23, 59, 59, 999);
    return copy;
};

export default function RecycleBinScreen() {
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { formatAmount } = useCurrency();
    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    const [items, setItems] = useState<RecycleBinItem[]>([]);
    const [accountsMap, setAccountsMap] = useState<Map<number, Account>>(new Map());
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [actionInProgress, setActionInProgress] = useState<number | 'all' | null>(null);
    const mutationInFlightRef = useRef(false);
    const isMountedRef = useRef(true);
    const loadSeqRef = useRef(0);
    useEffect(() => {
        isMountedRef.current = true;
        return () => { isMountedRef.current = false; };
    }, []);
    const [isSelectionMode, setIsSelectionMode] = useState(false);
    const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());

    // Search & Filters state
    const [searchQuery, setSearchQuery] = useState('');
    const [searchKey, setSearchKey] = useState(0);
    const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
    const [accountFilter, setAccountFilter] = useState<string>('ALL');
    const [dateFieldMode, setDateFieldMode] = useState<DateFieldMode>('DELETED');
    const [datePreset, setDatePreset] = useState<DatePreset>('ALL');
    const [customStart, setCustomStart] = useState<Date>(() => {
        const d = new Date();
        d.setDate(d.getDate() - 30);
        return startOfDay(d);
    });
    const [customEnd, setCustomEnd] = useState<Date>(() => endOfDay(new Date()));
    const [showStartPicker, setShowStartPicker] = useState(false);
    const [showEndPicker, setShowEndPicker] = useState(false);
    const [sortMode, setSortMode] = useState<SortMode>('DELETED_DESC');
    const [showFiltersPanel, setShowFiltersPanel] = useState(false);

    const loadData = useCallback(async (isActiveCheck?: () => boolean) => {
        const seq = ++loadSeqRef.current;
        try {
            await loadStoredTimezone();
            const [data, fetchedAccounts] = await Promise.all([
                getRecycleBinItems(),
                getAccounts(),
            ]);
            if (!isMountedRef.current || seq !== loadSeqRef.current || (isActiveCheck && !isActiveCheck())) return;
            const map = new Map<number, Account>();
            fetchedAccounts.forEach((a) => map.set(a.id, a));
            setAccountsMap(map);
            setItems(data);
        } catch (error) {
            console.warn('[RecycleBinScreen] Load error:', error);
        } finally {
            if (isMountedRef.current && seq === loadSeqRef.current && (!isActiveCheck || isActiveCheck())) {
                setIsLoading(false);
                setIsRefreshing(false);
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

    const handleRefresh = useCallback(() => {
        setIsRefreshing(true);
        loadData();
    }, [loadData]);

    const parsedItems = useMemo<ParsedRecycleItem[]>(() => {
        return items.map((item) => {
            let payload: any = {};
            try {
                payload = JSON.parse(item.payload || '{}') || {};
            } catch {
                payload = {};
            }
            const txDateIso = payload.date || item.deleted_at;
            const txMs = parseTxDate(txDateIso).getTime();
            const deletedMs = parseTxDate(item.deleted_at).getTime();
            const toAccName = payload.to_account_id
                ? (accountsMap.get(Number(payload.to_account_id))?.name ?? null)
                : null;
            return {
                ...item,
                txDateIso,
                txMs,
                deletedMs,
                notes: typeof payload.notes === 'string' ? payload.notes.trim() : '',
                toAccountName: toAccName,
                skipBalanceRollback: Boolean(payload._skip_balance_rollback),
                hasReceipt: Boolean(payload.image_uri),
                txDateFormatted: formatTxDateTime(txDateIso),
                deletedAtFormatted: formatDeletedTime(item.deleted_at),
            };
        });
    }, [items, accountsMap]);

    const distinctAccountNames = useMemo(() => {
        const names = new Set<string>();
        parsedItems.forEach((item) => {
            if (item.account_name) names.add(item.account_name);
            if (item.toAccountName) names.add(item.toAccountName);
        });
        return Array.from(names).sort((a, b) => a.localeCompare(b));
    }, [parsedItems]);

    const hasActiveFilters = useMemo(() => {
        return (
            searchQuery.trim().length > 0 ||
            typeFilter !== 'ALL' ||
            accountFilter !== 'ALL' ||
            datePreset !== 'ALL' ||
            sortMode !== 'DELETED_DESC'
        );
    }, [searchQuery, typeFilter, accountFilter, datePreset, sortMode]);

    const filteredItems = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const words = q ? q.split(/\s+/).filter(Boolean) : [];

        let rangeStartMs: number | null = null;
        let rangeEndMs: number | null = null;
        if (datePreset !== 'ALL') {
            const now = new Date();
            if (datePreset === 'TODAY') {
                rangeStartMs = startOfDay(now).getTime();
                rangeEndMs = endOfDay(now).getTime();
            } else if (datePreset === '7D') {
                const s = startOfDay(now);
                s.setDate(s.getDate() - 6);
                rangeStartMs = s.getTime();
                rangeEndMs = endOfDay(now).getTime();
            } else if (datePreset === '30D') {
                const s = startOfDay(now);
                s.setDate(s.getDate() - 29);
                rangeStartMs = s.getTime();
                rangeEndMs = endOfDay(now).getTime();
            } else if (datePreset === 'CUSTOM') {
                const sMs = startOfDay(customStart).getTime();
                const eMs = endOfDay(customEnd).getTime();
                rangeStartMs = Math.min(sMs, eMs);
                rangeEndMs = Math.max(sMs, eMs);
            }
        }

        const filtered = parsedItems.filter((item) => {
            if (typeFilter !== 'ALL' && (item.type || item.item_type) !== typeFilter) {
                return false;
            }
            if (
                accountFilter !== 'ALL' &&
                item.account_name !== accountFilter &&
                item.toAccountName !== accountFilter
            ) {
                return false;
            }
            if (rangeStartMs !== null && rangeEndMs !== null) {
                const targetMs = dateFieldMode === 'TX' ? item.txMs : item.deletedMs;
                if (isNaN(targetMs) || targetMs < rangeStartMs || targetMs > rangeEndMs) {
                    return false;
                }
            }
            if (words.length > 0) {
                const corpus = [
                    item.title,
                    item.notes,
                    item.account_name || '',
                    item.toAccountName || '',
                    item.category_name || '',
                    item.type || item.item_type,
                    String(item.amount),
                    item.txDateFormatted,
                    item.deletedAtFormatted,
                ]
                    .join(' ')
                    .toLowerCase();
                if (!words.every((w) => corpus.includes(w))) {
                    return false;
                }
            }
            return true;
        });

        filtered.sort((a, b) => {
            if (sortMode === 'DELETED_ASC') return (a.deletedMs - b.deletedMs) || (a.id - b.id);
            if (sortMode === 'TX_DESC') return (b.txMs - a.txMs) || (b.id - a.id);
            if (sortMode === 'TX_ASC') return (a.txMs - b.txMs) || (a.id - b.id);
            if (sortMode === 'AMOUNT_DESC') return (b.amount - a.amount) || (b.deletedMs - a.deletedMs);
            return (b.deletedMs - a.deletedMs) || (b.id - a.id);
        });

        return filtered;
    }, [parsedItems, searchQuery, typeFilter, accountFilter, datePreset, dateFieldMode, customStart, customEnd, sortMode]);

    const handleResetFilters = useCallback(() => {
        setSearchQuery('');
        setSearchKey((k) => k + 1);
        setTypeFilter('ALL');
        setAccountFilter('ALL');
        setDatePreset('ALL');
        setDateFieldMode('DELETED');
        setSortMode('DELETED_DESC');
    }, []);

    const cycleSortMode = useCallback(() => {
        const order: SortMode[] = ['DELETED_DESC', 'DELETED_ASC', 'TX_DESC', 'TX_ASC', 'AMOUNT_DESC'];
        setSortMode((prev) => order[(order.indexOf(prev) + 1) % order.length]);
    }, []);

    const getSortLabel = (mode: SortMode): string => {
        switch (mode) {
            case 'DELETED_ASC': return 'Deleted: Oldest';
            case 'TX_DESC': return 'Tx Date: Newest';
            case 'TX_ASC': return 'Tx Date: Oldest';
            case 'AMOUNT_DESC': return 'Amount: High → Low';
            default: return 'Deleted: Newest';
        }
    };

    const handleToggleSelect = useCallback((id: number) => {
        setSelectedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);

    const handleToggleSelectAll = useCallback(() => {
        setSelectedIds((prev) => {
            if (filteredItems.length > 0 && filteredItems.every((i) => prev.has(i.id))) {
                return new Set();
            }
            return new Set(filteredItems.map((i) => i.id));
        });
    }, [filteredItems]);

    const handleBulkRestore = useCallback(() => {
        if (selectedIds.size === 0) return;
        const count = selectedIds.size;
        Alert.alert(
            'Restore Transactions',
            `Restore the ${count} selected transaction(s) back to your ledger?\n\nAccount balances will be updated automatically where applicable.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: `Restore (${count})`,
                    onPress: async () => {
                        if (mutationInFlightRef.current) {
                            showActionFeedback('Recycle bin action in progress...');
                            return;
                        }
                        mutationInFlightRef.current = true;
                        setActionInProgress('all');
                        try {
                            const restored = await restoreRecycleBinItems(Array.from(selectedIds));
                            if (!isMountedRef.current) return;
                            setSelectedIds(new Set());
                            setIsSelectionMode(false);
                            await loadData();
                            if (isMountedRef.current) {
                                Alert.alert('Restored ✅', `Restored ${restored} transaction(s) to your ledger.`);
                            }
                        } catch (e: any) {
                            if (isMountedRef.current) Alert.alert('Restore Failed', e.message || 'Could not restore items.');
                        } finally {
                            mutationInFlightRef.current = false;
                            if (isMountedRef.current) setActionInProgress(null);
                        }
                    },
                },
            ]
        );
    }, [selectedIds, loadData]);

    const handleBulkPermanentDelete = useCallback(() => {
        if (mutationInFlightRef.current || actionInProgress !== null) {
            showActionFeedback('Recycle bin action in progress...');
            return;
        }
        if (selectedIds.size === 0) return;
        const count = selectedIds.size;
        Alert.alert(
            'Delete Permanently',
            `Permanently erase the ${count} selected transaction(s) from the Recycle Bin?\n\nThis action cannot be undone.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: `Delete (${count})`,
                    style: 'destructive',
                    onPress: async () => {
                        if (mutationInFlightRef.current) {
                            showActionFeedback('Deleting items...');
                            return;
                        }
                        mutationInFlightRef.current = true;
                        setActionInProgress('all');
                        try {
                            const deleted = await permanentlyDeleteRecycleBinItems(Array.from(selectedIds));
                            if (!isMountedRef.current) return;
                            setSelectedIds(new Set());
                            setIsSelectionMode(false);
                            await loadData();
                            if (isMountedRef.current) {
                                Alert.alert('Deleted Permanently', `Erased ${deleted} item(s) from the Recycle Bin.`);
                            }
                        } catch (e: any) {
                            if (isMountedRef.current) Alert.alert('Error', e.message || 'Failed to delete items permanently.');
                        } finally {
                            mutationInFlightRef.current = false;
                            if (isMountedRef.current) setActionInProgress(null);
                        }
                    },
                },
            ]
        );
    }, [actionInProgress, selectedIds, loadData]);

    const handleRestore = useCallback((item: ParsedRecycleItem) => {
        if (mutationInFlightRef.current || actionInProgress !== null) {
            showActionFeedback('Please wait, recycle bin action in progress...');
            return;
        }
        const balanceNote = item.skipBalanceRollback
            ? 'This item was deleted without changing account balances, so restoring it will keep current balances unchanged.'
            : 'Your account balance will be updated automatically.';
        Alert.alert(
            'Restore Transaction',
            `Restore "${item.title}" (${formatAmount(item.amount)}) back to your ledger?\n\n${balanceNote}`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Restore',
                    onPress: async () => {
                        if (mutationInFlightRef.current) {
                            showActionFeedback('Restoring transaction...');
                            return;
                        }
                        mutationInFlightRef.current = true;
                        setActionInProgress(item.id);
                        try {
                            await restoreRecycleBinItem(item.id);
                            await loadData();
                            if (isMountedRef.current) {
                                Alert.alert('Restored ✅', `"${item.title}" was restored to your ledger.`);
                            }
                        } catch (e: any) {
                            if (isMountedRef.current) Alert.alert('Restore Failed', e.message || 'Could not restore this item.');
                        } finally {
                            mutationInFlightRef.current = false;
                            if (isMountedRef.current) setActionInProgress(null);
                        }
                    },
                },
            ]
        );
    }, [actionInProgress, formatAmount, loadData]);

    const handlePermanentDelete = useCallback((item: ParsedRecycleItem) => {
        if (mutationInFlightRef.current || actionInProgress !== null) {
            showActionFeedback('Please wait, recycle bin action in progress...');
            return;
        }
        Alert.alert(
            'Delete Permanently',
            `Permanently erase "${item.title}" from the Recycle Bin?\n\nThis cannot be undone.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete Permanently',
                    style: 'destructive',
                    onPress: async () => {
                        if (mutationInFlightRef.current) {
                            showActionFeedback('Deleting transaction...');
                            return;
                        }
                        mutationInFlightRef.current = true;
                        setActionInProgress(item.id);
                        try {
                            await permanentlyDeleteRecycleBinItem(item.id);
                            await loadData();
                        } catch (e: any) {
                            if (isMountedRef.current) Alert.alert('Error', e.message || 'Failed to delete permanently.');
                        } finally {
                            mutationInFlightRef.current = false;
                            if (isMountedRef.current) setActionInProgress(null);
                        }
                    },
                },
            ]
        );
    }, [actionInProgress, loadData]);

    const handleEmptyBin = useCallback(() => {
        if (mutationInFlightRef.current || actionInProgress !== null) {
            showActionFeedback('Emptying recycle bin, please wait...');
            return;
        }
        if (items.length === 0) return;
        Alert.alert(
            'Empty Recycle Bin',
            `Permanently delete all ${items.length} item(s) in the Recycle Bin?\n\nAll data and receipts will be erased completely.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Empty Bin',
                    style: 'destructive',
                    onPress: async () => {
                        if (mutationInFlightRef.current) {
                            showActionFeedback('Emptying recycle bin...');
                            return;
                        }
                        mutationInFlightRef.current = true;
                        setActionInProgress('all');
                        try {
                            await emptyRecycleBin();
                            await loadData();
                            if (isMountedRef.current) {
                                Alert.alert('Recycle Bin Cleared', 'All binned items have been permanently deleted.');
                            }
                        } catch (e: any) {
                            if (isMountedRef.current) Alert.alert('Error', e.message || 'Failed to empty recycle bin.');
                        } finally {
                            mutationInFlightRef.current = false;
                            if (isMountedRef.current) setActionInProgress(null);
                        }
                    },
                },
            ]
        );
    }, [actionInProgress, items.length, loadData]);

    const topInset = Platform.OS === 'android' ? Math.max(insets.top, StatusBar.currentHeight || 0) : insets.top;

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            {/* ── Header ── */}
            <View style={[styles.header, { paddingTop: Math.max(topInset, 12), backgroundColor: colors.card, borderBottomColor: colors.border }]}>
                <IconButton
                    icon={isSelectionMode ? 'close' : 'arrow-left'}
                    size={22}
                    iconColor={colors.text}
                    onPress={() => {
                        if (isSelectionMode) {
                            setIsSelectionMode(false);
                            setSelectedIds(new Set());
                        } else {
                            router.back();
                        }
                    }}
                />
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MaterialCommunityIcons name="delete-restore" size={22} color={colors.primary} />
                    <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
                        {isSelectionMode ? `${selectedIds.size} Selected` : 'Recycle Bin'}
                    </Text>
                    {!isSelectionMode && items.length > 0 && (
                        <Badge style={[styles.countBadge, { backgroundColor: colors.primary }]}>
                            {filteredItems.length !== items.length ? `${filteredItems.length}/${items.length}` : items.length}
                        </Badge>
                    )}
                </View>
                {items.length > 0 && (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                        <Button
                            mode="text"
                            textColor={colors.primary}
                            compact
                            onPress={() => {
                                if (isSelectionMode) {
                                    handleToggleSelectAll();
                                } else {
                                    setIsSelectionMode(true);
                                    setSelectedIds(new Set());
                                }
                            }}
                            labelStyle={{ fontSize: 13, fontWeight: '700' }}
                        >
                            {isSelectionMode
                                ? (filteredItems.length > 0 && filteredItems.every((i) => selectedIds.has(i.id)) ? 'Deselect' : 'All')
                                : 'Select'}
                        </Button>
                        {!isSelectionMode && (
                            <Button
                                mode="text"
                                textColor={colors.error}
                                compact
                                onPress={handleEmptyBin}
                                disabled={actionInProgress !== null}
                                labelStyle={{ fontSize: 13, fontWeight: '700' }}
                            >
                                Empty Bin
                            </Button>
                        )}
                    </View>
                )}
            </View>

            {/* ── Permanent Retention Notice + Search & Filters ── */}
            {items.length > 0 && (
                <View style={[styles.controlsSection, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
                    {/* No Expiry Pill */}
                    <View style={styles.topMetaRow}>
                        <View style={[styles.noExpiryBadge, { backgroundColor: isDark ? 'rgba(16,185,129,0.14)' : '#ecfdf5', borderColor: isDark ? 'rgba(16,185,129,0.35)' : '#bbf7d0' }]}>
                            <MaterialCommunityIcons name="infinity" size={14} color={colors.success} />
                            <Text style={[styles.noExpiryText, { color: colors.success }]}>
                                No expiry • Kept until restored or deleted
                            </Text>
                        </View>
                        <TouchableOpacity
                            onPress={() => setShowFiltersPanel((prev) => !prev)}
                            style={[
                                styles.filterToggleBtn,
                                {
                                    backgroundColor: showFiltersPanel || hasActiveFilters ? colors.primary + '18' : colors.surfaceVariant,
                                    borderColor: showFiltersPanel || hasActiveFilters ? colors.primary : colors.border,
                                },
                            ]}
                            activeOpacity={0.75}
                        >
                            <MaterialCommunityIcons
                                name="tune-variant"
                                size={15}
                                color={showFiltersPanel || hasActiveFilters ? colors.primary : colors.textSecondary}
                            />
                            <Text style={{ fontSize: 11.5, fontWeight: '700', color: showFiltersPanel || hasActiveFilters ? colors.primary : colors.textSecondary }}>
                                Filters
                            </Text>
                        </TouchableOpacity>
                    </View>

                    {/* Search Bar */}
                    <View style={[styles.searchBox, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}>
                        <MaterialCommunityIcons name="magnify" size={18} color={colors.textMuted} />
                        <TextInput
                            key={searchKey}
                            style={[styles.searchInput, { color: colors.text }]}
                            placeholder="Search title, account, category, amount, date, notes..."
                            placeholderTextColor={colors.textMuted}
                            defaultValue={searchQuery}
                            onChangeText={setSearchQuery}
                            autoCapitalize="none"
                            autoCorrect={false}
                            spellCheck={false}
                        />
                        {searchQuery.length > 0 && (
                            <TouchableOpacity
                                onPress={() => {
                                    setSearchQuery('');
                                    setSearchKey((k) => k + 1);
                                }}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                                <MaterialCommunityIcons name="close-circle" size={18} color={colors.textMuted} />
                            </TouchableOpacity>
                        )}
                    </View>

                    {/* Quick Type & Sort Strip */}
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
                        {(['ALL', 'EXPENSE', 'INCOME', 'TRANSFER'] as TypeFilter[]).map((tf) => {
                            const active = typeFilter === tf;
                            const label = tf === 'ALL' ? 'All Types' : tf === 'EXPENSE' ? 'Expenses' : tf === 'INCOME' ? 'Income' : 'Transfers';
                            const chipIcon =
                                tf === 'ALL'
                                    ? 'format-list-bulleted'
                                    : tf === 'EXPENSE'
                                        ? 'arrow-up-circle-outline'
                                        : tf === 'INCOME'
                                            ? 'arrow-down-circle-outline'
                                            : 'swap-horizontal';
                            return (
                                <TouchableOpacity
                                    key={tf}
                                    onPress={() => setTypeFilter(tf)}
                                    style={[
                                        styles.filterChip,
                                        {
                                            backgroundColor: active ? colors.primary : colors.surfaceVariant,
                                            borderColor: active ? colors.primary : colors.border,
                                        },
                                    ]}
                                    activeOpacity={0.75}
                                >
                                    <MaterialCommunityIcons
                                        name={chipIcon}
                                        size={13}
                                        color={active ? '#fff' : colors.textSecondary}
                                        style={{ marginRight: 4 }}
                                    />
                                    <Text style={[styles.filterChipText, { color: active ? '#fff' : colors.textSecondary }]}>
                                        {label}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}

                        <TouchableOpacity
                            onPress={cycleSortMode}
                            style={[styles.filterChip, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}
                            activeOpacity={0.75}
                        >
                            <MaterialCommunityIcons name="sort" size={13} color={colors.primary} style={{ marginRight: 4 }} />
                            <Text style={[styles.filterChipText, { color: colors.primary }]}>{getSortLabel(sortMode)}</Text>
                        </TouchableOpacity>
                    </ScrollView>

                    {/* Expanded Date & Account Filters Panel */}
                    {showFiltersPanel && (
                        <View style={[styles.expandedFilters, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}>
                            {/* Date Field Selector */}
                            <View style={styles.filterHeaderRow}>
                                <Text style={[styles.filterGroupLabel, { color: colors.textSecondary }]}>DATE FILTER</Text>
                                <View style={styles.dateFieldSwitchRow}>
                                    {(['DELETED', 'TX'] as DateFieldMode[]).map((df) => {
                                        const active = dateFieldMode === df;
                                        return (
                                            <TouchableOpacity
                                                key={df}
                                                onPress={() => setDateFieldMode(df)}
                                                style={[
                                                    styles.miniSwitchBtn,
                                                    {
                                                        backgroundColor: active ? colors.primary : colors.card,
                                                        borderColor: active ? colors.primary : colors.border,
                                                    },
                                                ]}
                                            >
                                                <Text style={{ fontSize: 10.5, fontWeight: '700', color: active ? '#fff' : colors.textSecondary }}>
                                                    {df === 'DELETED' ? 'Deleted Date' : 'Tx Date'}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </View>

                            {/* Date Range Presets */}
                            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chipsRow, { paddingTop: 6, paddingBottom: 2 }]}>
                                {([
                                    { id: 'ALL', label: 'All Dates' },
                                    { id: 'TODAY', label: 'Today' },
                                    { id: '7D', label: 'Last 7 Days' },
                                    { id: '30D', label: 'Last 30 Days' },
                                    { id: 'CUSTOM', label: 'Custom Range' },
                                ] as { id: DatePreset; label: string }[]).map((preset) => {
                                    const active = datePreset === preset.id;
                                    return (
                                        <TouchableOpacity
                                            key={preset.id}
                                            onPress={() => setDatePreset(preset.id)}
                                            style={[
                                                styles.filterChip,
                                                {
                                                    backgroundColor: active ? colors.primary : colors.card,
                                                    borderColor: active ? colors.primary : colors.border,
                                                },
                                            ]}
                                        >
                                            <Text style={[styles.filterChipText, { color: active ? '#fff' : colors.textSecondary }]}>
                                                {preset.label}
                                            </Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </ScrollView>

                            {/* Custom Date Pickers */}
                            {datePreset === 'CUSTOM' && (
                                <View style={styles.customDateRow}>
                                    <TouchableOpacity
                                        onPress={() => setShowStartPicker(true)}
                                        style={[styles.customDateBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                                    >
                                        <MaterialCommunityIcons name="calendar-start" size={14} color={colors.primary} />
                                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.text }}>
                                            From: {formatShortDate(customStart)}
                                        </Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity
                                        onPress={() => setShowEndPicker(true)}
                                        style={[styles.customDateBtn, { backgroundColor: colors.card, borderColor: colors.border }]}
                                    >
                                        <MaterialCommunityIcons name="calendar-end" size={14} color={colors.primary} />
                                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.text }}>
                                            To: {formatShortDate(customEnd)}
                                        </Text>
                                    </TouchableOpacity>
                                </View>
                            )}

                            {/* Account Filter Pills */}
                            {distinctAccountNames.length > 0 && (
                                <View style={{ marginTop: 8 }}>
                                    <Text style={[styles.filterGroupLabel, { color: colors.textSecondary, marginBottom: 6 }]}>ACCOUNT</Text>
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.chipsRow, { paddingVertical: 0 }]}>
                                        <TouchableOpacity
                                            onPress={() => setAccountFilter('ALL')}
                                            style={[
                                                styles.filterChip,
                                                {
                                                    backgroundColor: accountFilter === 'ALL' ? colors.primary : colors.card,
                                                    borderColor: accountFilter === 'ALL' ? colors.primary : colors.border,
                                                },
                                            ]}
                                        >
                                            <Text style={[styles.filterChipText, { color: accountFilter === 'ALL' ? '#fff' : colors.textSecondary }]}>
                                                All Accounts
                                            </Text>
                                        </TouchableOpacity>
                                        {distinctAccountNames.map((accName) => {
                                            const active = accountFilter === accName;
                                            return (
                                                <TouchableOpacity
                                                    key={accName}
                                                    onPress={() => setAccountFilter(active ? 'ALL' : accName)}
                                                    style={[
                                                        styles.filterChip,
                                                        {
                                                            backgroundColor: active ? colors.primary : colors.card,
                                                            borderColor: active ? colors.primary : colors.border,
                                                        },
                                                    ]}
                                                >
                                                    <Text style={[styles.filterChipText, { color: active ? '#fff' : colors.textSecondary }]}>
                                                        {accName}
                                                    </Text>
                                                </TouchableOpacity>
                                            );
                                        })}
                                    </ScrollView>
                                </View>
                            )}

                            {hasActiveFilters && (
                                <TouchableOpacity onPress={handleResetFilters} style={styles.resetLinkRow}>
                                    <MaterialCommunityIcons name="filter-off-outline" size={13} color={colors.primary} />
                                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.primary }}>Reset All Filters</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    )}
                </View>
            )}

            {/* ── Main List / Content ── */}
            {isLoading ? (
                <View style={styles.centerContainer}>
                    <ActivityIndicator size="large" color={colors.primary} />
                </View>
            ) : items.length === 0 ? (
                <View style={styles.centerContainer}>
                    <MaterialCommunityIcons name="delete-empty-outline" size={72} color={colors.textMuted} style={{ opacity: 0.6 }} />
                    <Text style={[styles.emptyTitle, { color: colors.text }]}>Recycle Bin is Empty</Text>
                    <Text style={[styles.emptyDesc, { color: colors.textSecondary }]}>
                        When you delete transactions or transfers, they will be safely kept here without expiry until you restore or permanently delete them.
                    </Text>
                    <RelatedScreenLink
                        testID="recycle-bin-empty-fix-balance-link"
                        icon="scale-balance"
                        prompt="Looking for updating balance?"
                        actionLabel="Fix Balances"
                        onPress={() => router.push(APP_ROUTES.BALANCE_FIX)}
                        style={{ marginTop: 6, width: '100%' }}
                    />
                </View>
            ) : filteredItems.length === 0 ? (
                <View style={styles.centerContainer}>
                    <MaterialCommunityIcons name="text-box-search-outline" size={64} color={colors.textMuted} style={{ opacity: 0.65 }} />
                    <Text style={[styles.emptyTitle, { color: colors.text }]}>No Matching Binned Items</Text>
                    <Text style={[styles.emptyDesc, { color: colors.textSecondary }]}>
                        No deleted items match your current search or date filters.
                    </Text>
                    <Button mode="outlined" onPress={handleResetFilters} style={{ marginTop: 6, borderRadius: 10 }}>
                        Reset Filters
                    </Button>
                </View>
            ) : (
                <FlatList
                    data={filteredItems}
                    keyExtractor={(item) => String(item.id)}
                    initialNumToRender={10}
                    maxToRenderPerBatch={10}
                    windowSize={7}
                    removeClippedSubviews
                    contentContainerStyle={{
                        paddingHorizontal: 14,
                        paddingTop: 12,
                        paddingBottom: isSelectionMode ? Math.max(insets.bottom, 16) + 80 : Math.max(insets.bottom, 16) + 32,
                        gap: 10,
                    }}
                    refreshControl={
                        <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} colors={[colors.primary]} />
                    }
                    renderItem={({ item }) => {
                        const isProcessing = actionInProgress === item.id || actionInProgress === 'all';
                        const isIncome = item.type === 'INCOME';
                        const isTransfer = item.type === 'TRANSFER';
                        const accentColor = isIncome ? '#22c55e' : isTransfer ? '#0ea5e9' : '#ef4444';
                        const isSelected = selectedIds.has(item.id);

                        return (
                            <TouchableOpacity
                                activeOpacity={0.85}
                                onLongPress={() => {
                                    if (!isSelectionMode) {
                                        setIsSelectionMode(true);
                                        setSelectedIds(new Set([item.id]));
                                    }
                                }}
                                onPress={() => {
                                    if (isSelectionMode) {
                                        handleToggleSelect(item.id);
                                    }
                                }}
                            >
                                <View
                                    style={[
                                        styles.itemCard,
                                        isSelected && {
                                            backgroundColor: isDark ? '#1a1e33' : '#ede9fe',
                                            borderColor: colors.primary,
                                            borderWidth: 1.5,
                                        },
                                        { opacity: isProcessing ? 0.6 : 1 },
                                    ]}
                                >
                                    <GlassSheenOverlay borderRadius={16} variant="subtle" />
                                    <View style={[styles.accentBar, { backgroundColor: accentColor }]} />

                                    {isSelectionMode && (
                                        <View style={{ justifyContent: 'center', paddingLeft: 10 }}>
                                            <Checkbox
                                                status={isSelected ? 'checked' : 'unchecked'}
                                                color={colors.primary}
                                                onPress={() => handleToggleSelect(item.id)}
                                            />
                                        </View>
                                    )}

                                    <View style={styles.cardContent}>
                                        {/* Row 1: Title + Amount */}
                                        <View style={styles.rowBetween}>
                                            <View style={{ flex: 1, marginRight: 10 }}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                    <Text style={[styles.itemTitle, { color: colors.text }]} numberOfLines={1}>
                                                        {item.title}
                                                    </Text>
                                                    <View style={[styles.typeBadge, { backgroundColor: accentColor + '20' }]}>
                                                        <Text style={[styles.typeBadgeText, { color: accentColor }]}>
                                                            {item.type || item.item_type}
                                                        </Text>
                                                    </View>
                                                </View>
                                                <View style={[styles.rowInline, { gap: 6, marginTop: 4, flexWrap: 'wrap' }]}>
                                                    {item.account_name && (
                                                        <View style={styles.rowInline}>
                                                            <MaterialCommunityIcons name="bank-outline" size={11} color={colors.textSecondary} />
                                                            <Text style={[styles.itemSub, { color: colors.textSecondary }]}>
                                                                {' '}
                                                                {item.account_name}
                                                                {isTransfer && item.toAccountName ? ` → ${item.toAccountName}` : ''}
                                                            </Text>
                                                        </View>
                                                    )}
                                                    {item.category_name && (
                                                        <View style={styles.rowInline}>
                                                            <Text style={[styles.itemSub, { color: colors.textMuted }]}>•</Text>
                                                            <Text style={[styles.itemSub, { color: colors.textSecondary }]}> {item.category_name}</Text>
                                                        </View>
                                                    )}
                                                    {item.hasReceipt && (
                                                        <View style={styles.rowInline}>
                                                            <Text style={[styles.itemSub, { color: colors.textMuted }]}>•</Text>
                                                            <MaterialCommunityIcons name="image-outline" size={11} color={colors.primary} style={{ marginLeft: 3 }} />
                                                        </View>
                                                    )}
                                                </View>
                                            </View>
                                            <Text style={[styles.itemAmount, { color: accentColor }]}>
                                                {isIncome ? '+' : isTransfer ? '' : '-'}{formatAmount(item.amount)}
                                            </Text>
                                        </View>

                                        {item.notes.length > 0 && (
                                            <Text style={[styles.notesPreview, { color: colors.textSecondary }]} numberOfLines={1}>
                                                “{item.notes}”
                                            </Text>
                                        )}

                                        {/* Row 2: Transaction Date & Deleted Timestamp */}
                                        <View style={[styles.datesBox, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}>
                                            <View style={styles.dateMetaItem}>
                                                <MaterialCommunityIcons name="calendar-clock" size={12} color={colors.primary} />
                                                <Text style={[styles.dateMetaText, { color: colors.textSecondary }]} numberOfLines={1}>
                                                    Tx: {item.txDateFormatted}
                                                </Text>
                                            </View>
                                            <View style={styles.dateMetaItem}>
                                                <MaterialCommunityIcons name="delete-clock-outline" size={12} color={colors.textMuted} />
                                                <Text style={[styles.dateMetaText, { color: colors.textMuted }]} numberOfLines={1}>
                                                    Deleted: {item.deletedAtFormatted}
                                                </Text>
                                            </View>
                                            {item.skipBalanceRollback && (
                                                <View style={styles.dateMetaItem}>
                                                    <MaterialCommunityIcons name="shield-check-outline" size={12} color={colors.textMuted} />
                                                    <Text style={[styles.dateMetaText, { color: colors.textMuted }]} numberOfLines={1}>
                                                        Balance kept on delete
                                                    </Text>
                                                </View>
                                            )}
                                        </View>

                                        {/* Row 3: Action Buttons */}
                                        {!isSelectionMode && (
                                            <View style={styles.actionsRow}>
                                                <TouchableOpacity
                                                    style={[
                                                        styles.restoreBtn,
                                                        { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff', borderColor: colors.primary + '55' },
                                                    ]}
                                                    onPress={() => handleRestore(item)}
                                                    activeOpacity={isProcessing || actionInProgress !== null ? 1 : 0.7}
                                                    accessibilityState={{ busy: isProcessing }}
                                                >
                                                    {isProcessing ? (
                                                        <ActivityIndicator size="small" color={colors.primary} />
                                                    ) : (
                                                        <>
                                                            <MaterialCommunityIcons name="restore" size={16} color={colors.primary} />
                                                            <Text style={[styles.restoreBtnText, { color: colors.primary }]}>
                                                                Restore to Ledger
                                                            </Text>
                                                        </>
                                                    )}
                                                </TouchableOpacity>

                                                <TouchableOpacity
                                                    style={[
                                                        styles.permDeleteBtn,
                                                        { backgroundColor: isDark ? '#2a1215' : '#fef2f2', borderColor: '#ef444455' },
                                                    ]}
                                                    onPress={() => handlePermanentDelete(item)}
                                                    activeOpacity={isProcessing || actionInProgress !== null ? 1 : 0.7}
                                                    accessibilityState={{ busy: isProcessing }}
                                                >
                                                    {isProcessing ? (
                                                        <ActivityIndicator size="small" color={colors.error} />
                                                    ) : (
                                                        <>
                                                            <MaterialCommunityIcons name="delete-forever-outline" size={16} color={colors.error} />
                                                            <Text style={[styles.permDeleteBtnText, { color: colors.error }]}>
                                                                Delete
                                                            </Text>
                                                        </>
                                                    )}
                                                </TouchableOpacity>
                                            </View>
                                        )}
                                    </View>
                                </View>
                            </TouchableOpacity>
                        );
                    }}
                    ListFooterComponent={
                        <RelatedScreenLink
                            testID="recycle-bin-fix-balance-link"
                            icon="scale-balance"
                            prompt="Need to adjust an account balance?"
                            actionLabel="Fix Balances"
                            onPress={() => router.push(APP_ROUTES.BALANCE_FIX)}
                            style={{ marginTop: 4 }}
                        />
                    }
                />
            )}

            {/* ── Bottom Bulk Actions Bar ── */}
            {isSelectionMode && filteredItems.length > 0 && (
                <View style={[styles.bulkActionBar, { backgroundColor: colors.card, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 12) }]}>
                    <Button
                        mode="contained"
                        buttonColor={colors.primary}
                        textColor={colors.onPrimary}
                        icon="restore"
                        disabled={selectedIds.size === 0 || actionInProgress !== null}
                        loading={actionInProgress === 'all'}
                        onPress={handleBulkRestore}
                        style={{ flex: 1 }}
                    >
                        Restore ({selectedIds.size})
                    </Button>
                    <Button
                        mode="contained"
                        buttonColor={colors.error}
                        textColor="#ffffff"
                        icon="delete-forever"
                        disabled={selectedIds.size === 0 || actionInProgress !== null}
                        loading={actionInProgress === 'all'}
                        onPress={handleBulkPermanentDelete}
                        style={{ flex: 1, marginLeft: 10 }}
                    >
                        Delete ({selectedIds.size})
                    </Button>
                </View>
            )}

            {showStartPicker && (
                <NativeDateTimePicker
                    value={customStart}
                    mode="date"
                    display="default"
                    onValueChange={(_, selected) => {
                        setShowStartPicker(false);
                        if (selected) setCustomStart(startOfDay(selected));
                    }}
                    onDismiss={() => setShowStartPicker(false)}
                />
            )}
            {showEndPicker && (
                <NativeDateTimePicker
                    value={customEnd}
                    mode="date"
                    display="default"
                    onValueChange={(_, selected) => {
                        setShowEndPicker(false);
                        if (selected) setCustomEnd(endOfDay(selected));
                    }}
                    onDismiss={() => setShowEndPicker(false)}
                />
            )}
        </View>
    );
}

const createStyles = (colors: AppColors, isDark: boolean, frostedGlass = true) =>
    StyleSheet.create({
        container: { flex: 1 },
        header: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 8,
            paddingBottom: 8,
            borderBottomWidth: StyleSheet.hairlineWidth,
        },
        headerTitle: {
            fontSize: 18,
            fontWeight: '800',
            letterSpacing: -0.2,
            flexShrink: 1,
        },
        countBadge: {
            fontSize: 11,
            minWidth: 20,
            height: 20,
            lineHeight: 20,
            paddingHorizontal: 6,
        },
        controlsSection: {
            paddingHorizontal: 14,
            paddingTop: 10,
            paddingBottom: 8,
            borderBottomWidth: StyleSheet.hairlineWidth,
            gap: 8,
        },
        topMetaRow: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
        },
        noExpiryBadge: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 10,
            borderWidth: 1,
            gap: 6,
        },
        noExpiryText: {
            fontSize: 11,
            fontWeight: '700',
            flexShrink: 1,
        },
        filterToggleBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 10,
            borderWidth: 1,
            gap: 5,
        },
        searchBox: {
            flexDirection: 'row',
            alignItems: 'center',
            borderRadius: 12,
            borderWidth: 1,
            paddingHorizontal: 10,
            paddingVertical: Platform.OS === 'ios' ? 8 : 4,
            gap: 6,
        },
        searchInput: {
            flex: 1,
            fontSize: 13.5,
            paddingVertical: 4,
        },
        chipsRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingVertical: 2,
        },
        filterChip: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 14,
            borderWidth: 1,
        },
        filterChipText: {
            fontSize: 11.5,
            fontWeight: '700',
        },
        expandedFilters: {
            padding: 10,
            borderRadius: 12,
            borderWidth: 1,
        },
        filterHeaderRow: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
        },
        filterGroupLabel: {
            fontSize: 10,
            fontWeight: '800',
            letterSpacing: 0.6,
        },
        dateFieldSwitchRow: {
            flexDirection: 'row',
            gap: 6,
        },
        miniSwitchBtn: {
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderRadius: 8,
            borderWidth: 1,
        },
        customDateRow: {
            flexDirection: 'row',
            gap: 8,
            marginTop: 8,
        },
        customDateBtn: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 10,
            paddingVertical: 7,
            borderRadius: 10,
            borderWidth: 1,
        },
        resetLinkRow: {
            flexDirection: 'row',
            alignItems: 'center',
            alignSelf: 'flex-end',
            gap: 4,
            marginTop: 8,
            paddingTop: 4,
        },
        centerContainer: {
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: 32,
            gap: 12,
        },
        emptyTitle: {
            fontSize: 18,
            fontWeight: '800',
            textAlign: 'center',
        },
        emptyDesc: {
            fontSize: 13,
            textAlign: 'center',
            lineHeight: 19,
        },
        itemCard: {
            flexDirection: 'row',
            alignItems: 'center',
            ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }),
        },
        accentBar: {
            width: 4,
            alignSelf: 'stretch',
            borderTopLeftRadius: 16,
            borderBottomLeftRadius: 16,
        },
        cardContent: {
            flex: 1,
            padding: 12,
        },
        rowBetween: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
        },
        rowInline: {
            flexDirection: 'row',
            alignItems: 'center',
        },
        itemTitle: {
            fontSize: 15,
            fontWeight: '700',
            flexShrink: 1,
        },
        typeBadge: {
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: 6,
        },
        typeBadgeText: {
            fontSize: 9.5,
            fontWeight: '800',
        },
        itemSub: {
            fontSize: 11.5,
        },
        itemAmount: {
            fontSize: 16,
            fontWeight: '800',
        },
        notesPreview: {
            fontSize: 11.5,
            fontStyle: 'italic',
            marginTop: 6,
        },
        datesBox: {
            marginTop: 8,
            paddingHorizontal: 9,
            paddingVertical: 6,
            borderRadius: 9,
            borderWidth: StyleSheet.hairlineWidth,
            gap: 3,
        },
        dateMetaItem: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 5,
        },
        dateMetaText: {
            fontSize: 11,
            fontWeight: '600',
        },
        actionsRow: {
            flexDirection: 'row',
            alignItems: 'center',
            marginTop: 10,
            gap: 8,
        },
        restoreBtn: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            paddingVertical: 8,
            paddingHorizontal: 12,
            borderRadius: 10,
            borderWidth: 1,
            gap: 6,
        },
        restoreBtnText: {
            fontSize: 12.5,
            fontWeight: '700',
        },
        permDeleteBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            paddingVertical: 8,
            paddingHorizontal: 14,
            borderRadius: 10,
            borderWidth: 1,
            gap: 4,
        },
        permDeleteBtnText: {
            fontSize: 12,
            fontWeight: '700',
        },
        bulkActionBar: {
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            flexDirection: 'row',
            paddingHorizontal: 16,
            paddingTop: 12,
            borderTopWidth: 1,
            elevation: 8,
            shadowColor: '#000',
            shadowOffset: { width: 0, height: -2 },
            shadowOpacity: 0.1,
            shadowRadius: 4,
        },
    });
