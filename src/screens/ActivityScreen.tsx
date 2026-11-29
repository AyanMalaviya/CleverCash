// src/screens/ActivityScreen.tsx
import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
    View,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    RefreshControl,
    TextInput,
    Modal,
    Pressable,
    Alert,
    useWindowDimensions,
} from 'react-native';
import { Text, Card, Divider, ActivityIndicator, Button, IconButton } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useDatabase } from '../context/DatabaseContext';
import { ActivityCategory, ActivityLog, Account } from '../types/database';
import { getActivityLogs, clearActivityLogs } from '../services/ActivityLogService';
import { getAccounts } from '../database/services';
import { useLedgerRefresh } from '../events/ledgerEvents';
import {
    formatTxDateTime,
    getTxDateSeparatorLabel,
    getUserLocalTimeDetails,
    getCachedTimezone,
    loadStoredTimezone,
} from '../utils/dateUtils';
import { parseTxDate } from '../utils/balanceTimeline';

type ActivityFilterTab = 'ALL' | 'BALANCE' | 'ACCOUNT' | 'NOTIFICATION' | 'SCHEDULE_SECURITY';

interface CategoryVisual {
    icon: keyof typeof MaterialCommunityIcons.glyphMap;
    color: string;
    bg: string;
}

export default function ActivityScreen() {
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();
    const { isDbReady } = useDatabase();
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [logs, setLogs] = useState<ActivityLog[]>([]);
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    const [categoryTab, setCategoryTab] = useState<ActivityFilterTab>('ALL');
    const [accountFilterId, setAccountFilterId] = useState<number | 'ALL'>('ALL');
    const [searchQuery, setSearchQuery] = useState('');
    const [searchKey, setSearchKey] = useState(0);
    const [visibleLimit, setVisibleLimit] = useState(60);

    const [selectedLog, setSelectedLog] = useState<ActivityLog | null>(null);

    const isMounted = useRef(true);
    const hasLoadedRef = useRef(false);

    const loadActivity = useCallback(async (showSpinner = false) => {
        if (!isDbReady) return;
        if (showSpinner) setIsLoading(true);
        try {
            await loadStoredTimezone();
            const [fetchedLogs, fetchedAccounts] = await Promise.all([
                getActivityLogs({ limit: 500 }),
                getAccounts(),
            ]);
            if (isMounted.current) {
                setLogs(fetchedLogs);
                setAccounts(fetchedAccounts);
            }
        } catch (err) {
            console.error('Failed to load activity logs:', err);
        } finally {
            if (isMounted.current) {
                setIsLoading(false);
                setRefreshing(false);
            }
        }
    }, [isDbReady]);

    useFocusEffect(
        useCallback(() => {
            isMounted.current = true;
            const firstLoad = !hasLoadedRef.current;
            hasLoadedRef.current = true;
            loadActivity(firstLoad);
            return () => {
                isMounted.current = false;
            };
        }, [loadActivity])
    );

    useLedgerRefresh('activity', () => {
        if (isMounted.current) {
            loadActivity(false);
        }
    });

    const onRefresh = useCallback(() => {
        setRefreshing(true);
        loadActivity(false);
    }, [loadActivity]);

    const filteredLogs = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        const words = q ? q.split(/\s+/).filter(Boolean) : [];

        return logs.filter((item) => {
            if (categoryTab === 'BALANCE' && item.category !== 'BALANCE') return false;
            if (categoryTab === 'ACCOUNT' && item.category !== 'ACCOUNT') return false;
            if (categoryTab === 'NOTIFICATION' && item.category !== 'NOTIFICATION') return false;
            if (
                categoryTab === 'SCHEDULE_SECURITY' &&
                item.category !== 'SCHEDULE' &&
                item.category !== 'SECURITY' &&
                item.category !== 'SYSTEM'
            ) {
                return false;
            }

            if (accountFilterId !== 'ALL' && item.account_id !== accountFilterId) {
                return false;
            }

            if (words.length > 0) {
                const corpus = `${item.title} ${item.details || ''} ${item.account_name || ''} ${item.action} ${item.source || ''}`.toLowerCase();
                if (!words.every((w) => corpus.includes(w))) return false;
            }

            return true;
        });
    }, [logs, categoryTab, accountFilterId, searchQuery]);

    const visibleLogs = useMemo(() => filteredLogs.slice(0, visibleLimit), [filteredLogs, visibleLimit]);

    const formatAuditValue = useCallback(
        (val?: string | null): string | null => {
            if (val === undefined || val === null || val === '') return null;
            const trimmed = val.trim();
            if (/^-?\d+(\.\d+)?$/.test(trimmed)) {
                return formatAmount(Number(trimmed));
            }
            return trimmed;
        },
        [formatAmount]
    );

    const getVisualForLog = useCallback(
        (item: ActivityLog): CategoryVisual => {
            const act = item.action.toUpperCase();
            if (item.category === 'NOTIFICATION') {
                const isOff = act.endsWith('_OFF') || act.includes('DISMISSED');
                return {
                    icon: isOff ? 'bell-off-outline' : 'bell-ring-outline',
                    color: isOff ? (isDark ? '#f87171' : '#dc2626') : colors.success,
                    bg: isOff
                        ? (isDark ? 'rgba(239,68,68,0.16)' : '#fef2f2')
                        : (isDark ? 'rgba(16,185,129,0.16)' : '#ecfdf5'),
                };
            }
            if (item.category === 'ACCOUNT') {
                if (act.includes('DELETED')) {
                    return {
                        icon: 'bank-remove',
                        color: colors.error,
                        bg: isDark ? 'rgba(239,68,68,0.16)' : '#fef2f2',
                    };
                }
                if (act.includes('ADDED')) {
                    return {
                        icon: 'bank-plus',
                        color: colors.success,
                        bg: isDark ? 'rgba(16,185,129,0.16)' : '#ecfdf5',
                    };
                }
                return {
                    icon: 'bank-outline',
                    color: colors.primary,
                    bg: isDark ? 'rgba(99,102,241,0.16)' : '#eef2ff',
                };
            }
            if (item.category === 'BALANCE') {
                if (act.includes('DELETED')) {
                    return {
                        icon: 'trash-can-outline',
                        color: colors.error,
                        bg: isDark ? 'rgba(239,68,68,0.16)' : '#fef2f2',
                    };
                }
                if (act.includes('RESTORED')) {
                    return {
                        icon: 'backup-restore',
                        color: colors.success,
                        bg: isDark ? 'rgba(16,185,129,0.16)' : '#ecfdf5',
                    };
                }
                if (act.includes('CALIBRATED') || act.includes('ADJUSTMENT') || act.includes('RECONCILED') || act.includes('SYNCED')) {
                    return {
                        icon: 'scale-balance',
                        color: isDark ? '#fbbf24' : '#d97706',
                        bg: isDark ? 'rgba(245,158,11,0.16)' : '#fffbeb',
                    };
                }
                return {
                    icon: 'wallet-outline',
                    color: colors.primary,
                    bg: isDark ? 'rgba(99,102,241,0.16)' : '#eef2ff',
                };
            }
            if (item.category === 'SCHEDULE') {
                return {
                    icon: act.includes('PAUSED') ? 'calendar-remove-outline' : 'calendar-check-outline',
                    color: isDark ? '#60a5fa' : '#2563eb',
                    bg: isDark ? 'rgba(59,130,246,0.16)' : '#eff6ff',
                };
            }
            if (item.category === 'SECURITY') {
                return {
                    icon: act.endsWith('_OFF') ? 'shield-off-outline' : 'shield-lock-outline',
                    color: act.endsWith('_OFF') ? colors.error : colors.success,
                    bg: act.endsWith('_OFF')
                        ? (isDark ? 'rgba(239,68,68,0.16)' : '#fef2f2')
                        : (isDark ? 'rgba(16,185,129,0.16)' : '#ecfdf5'),
                };
            }
            return {
                icon: 'cloud-sync-outline',
                color: colors.textSecondary,
                bg: colors.surfaceVariant,
            };
        },
        [colors, isDark]
    );

    const handleClearPrompt = useCallback(() => {
        if (logs.length === 0) {
            Alert.alert('Activity Already Clear', 'There are no activity entries to remove.');
            return;
        }

        const isFiltered = categoryTab !== 'ALL' || accountFilterId !== 'ALL';
        const filterCategories: ActivityCategory[] | undefined =
            categoryTab === 'BALANCE'
                ? ['BALANCE']
                : categoryTab === 'ACCOUNT'
                ? ['ACCOUNT']
                : categoryTab === 'NOTIFICATION'
                ? ['NOTIFICATION']
                : categoryTab === 'SCHEDULE_SECURITY'
                ? ['SCHEDULE', 'SECURITY', 'SYSTEM']
                : undefined;

        const buttons: { text: string; style?: 'cancel' | 'destructive' | 'default'; onPress?: () => void }[] = [
            { text: 'Cancel', style: 'cancel' },
        ];

        if (isFiltered && filteredLogs.length > 0 && filteredLogs.length < logs.length) {
            buttons.push({
                text: `Clear Filtered (${filteredLogs.length})`,
                onPress: async () => {
                    const deleted = await clearActivityLogs({
                        categories: filterCategories,
                        accountId: accountFilterId === 'ALL' ? undefined : accountFilterId,
                    });
                    await loadActivity(false);
                    Alert.alert('Filtered Activity Cleared', `Removed ${deleted} matching ${deleted === 1 ? 'entry' : 'entries'}.`);
                },
            });
        } else {
            buttons.push({
                text: 'Keep Last 7 Days',
                onPress: async () => {
                    const deleted = await clearActivityLogs(7);
                    await loadActivity(false);
                    Alert.alert('Activity Cleaned', `Removed ${deleted} log ${deleted === 1 ? 'entry' : 'entries'} older than 7 days.`);
                },
            });
        }

        buttons.push({
            text: `Clear All (${logs.length})`,
            style: 'destructive',
            onPress: async () => {
                await clearActivityLogs();
                await loadActivity(false);
            },
        });

        Alert.alert(
            'Clear Activity Log',
            'Clearing activity only removes audit log entries. Your accounts, transactions, and balances will NOT change.',
            buttons
        );
    }, [logs.length, filteredLogs.length, categoryTab, accountFilterId, loadActivity]);

    const filterTabs: { id: ActivityFilterTab; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }[] = [
        { id: 'ALL', label: 'All', icon: 'format-list-bulleted' },
        { id: 'BALANCE', label: 'Balances', icon: 'scale-balance' },
        { id: 'ACCOUNT', label: 'Accounts', icon: 'bank-outline' },
        { id: 'NOTIFICATION', label: 'Notifications', icon: 'bell-outline' },
        { id: 'SCHEDULE_SECURITY', label: 'Schedules & Security', icon: 'shield-outline' },
    ];

    const tz = getCachedTimezone();

    return (
        <View style={styles.container}>
            <ScrollView
                showsVerticalScrollIndicator={false}
                refreshControl={
                    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />
                }
                contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(insets.bottom, 16) + 20 }]}
                keyboardShouldPersistTaps="handled"
            >
                {/* Search Bar + Compact Clear */}
                <View style={styles.searchRow}>
                    <View style={styles.searchBox}>
                        <MaterialCommunityIcons name="magnify" size={15} color={colors.textMuted} />
                        <TextInput
                            key={searchKey}
                            style={styles.searchInput}
                            placeholder="Search activity..."
                            placeholderTextColor={colors.textMuted}
                            defaultValue={searchQuery}
                            onChangeText={(txt) => {
                                setSearchQuery(txt);
                                setVisibleLimit(60);
                            }}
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
                                <MaterialCommunityIcons name="close-circle" size={15} color={colors.textMuted} />
                            </TouchableOpacity>
                        )}
                    </View>

                    <TouchableOpacity
                        style={[
                            styles.clearBtn,
                            {
                                backgroundColor: logs.length > 0
                                    ? (isDark ? 'rgba(239,68,68,0.14)' : '#fef2f2')
                                    : colors.surfaceVariant,
                                borderColor: logs.length > 0
                                    ? (isDark ? 'rgba(239,68,68,0.35)' : '#fecaca')
                                    : colors.border,
                                opacity: logs.length > 0 ? 1 : 0.6,
                            },
                        ]}
                        onPress={handleClearPrompt}
                        activeOpacity={0.75}
                    >
                        <MaterialCommunityIcons
                            name="broom"
                            size={13}
                            color={logs.length > 0 ? colors.error : colors.textSecondary}
                        />
                        <Text
                            style={[
                                styles.clearBtnText,
                                { color: logs.length > 0 ? colors.error : colors.textSecondary },
                            ]}
                        >
                            Clear
                        </Text>
                    </TouchableOpacity>
                </View>

                {/* Category Filter Tabs */}
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.filterPillsRow}
                >
                    {filterTabs.map((tab) => {
                        const active = categoryTab === tab.id;
                        return (
                            <TouchableOpacity
                                key={tab.id}
                                onPress={() => {
                                    setCategoryTab(tab.id);
                                    setVisibleLimit(60);
                                }}
                                style={[
                                    styles.filterPill,
                                    active && { backgroundColor: colors.primary, borderColor: colors.primary },
                                ]}
                                activeOpacity={0.75}
                            >
                                <MaterialCommunityIcons
                                    name={tab.icon}
                                    size={12}
                                    color={active ? '#ffffff' : colors.textSecondary}
                                />
                                <Text
                                    style={[
                                        styles.filterPillText,
                                        active && { color: '#ffffff', fontWeight: '700' },
                                    ]}
                                >
                                    {tab.label}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>

                {/* Account Filter Chips */}
                {accounts.length > 0 && (
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.accountFilterRow}
                    >
                        <TouchableOpacity
                            onPress={() => setAccountFilterId('ALL')}
                            style={[
                                styles.accFilterChip,
                                accountFilterId === 'ALL' && styles.accFilterChipActive,
                            ]}
                        >
                            <Text
                                style={[
                                    styles.accFilterText,
                                    accountFilterId === 'ALL' && styles.accFilterTextActive,
                                ]}
                            >
                                All Accounts
                            </Text>
                        </TouchableOpacity>
                        {accounts.map((acc) => {
                            const selected = accountFilterId === acc.id;
                            return (
                                <TouchableOpacity
                                    key={acc.id}
                                    onPress={() => {
                                        setAccountFilterId(selected ? 'ALL' : acc.id);
                                        setVisibleLimit(60);
                                    }}
                                    style={[styles.accFilterChip, selected && styles.accFilterChipActive]}
                                >
                                    <Text style={[styles.accFilterText, selected && styles.accFilterTextActive]}>
                                        {acc.name}
                                    </Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                )}

                {/* Activity Feed List (Compact: Only Icon, Title & Time) */}
                {isLoading ? (
                    <View style={{ paddingVertical: 36, alignItems: 'center' }}>
                        <ActivityIndicator size="small" color={colors.primary} />
                        <Text style={{ marginTop: 8, color: colors.textSecondary, fontSize: 11.5 }}>
                            Loading activity...
                        </Text>
                    </View>
                ) : visibleLogs.length === 0 ? (
                    <Card style={styles.emptyCard}>
                        <Card.Content style={{ alignItems: 'center', paddingVertical: 20 }}>
                            <MaterialCommunityIcons name="history" size={28} color={colors.textMuted} />
                            <Text style={styles.emptyTitle}>No Activity Found</Text>
                            {(categoryTab !== 'ALL' || accountFilterId !== 'ALL' || searchQuery.length > 0) && (
                                <Button
                                    mode="outlined"
                                    compact
                                    style={{ marginTop: 10, borderRadius: 8 }}
                                    labelStyle={{ fontSize: 11 }}
                                    onPress={() => {
                                        setCategoryTab('ALL');
                                        setAccountFilterId('ALL');
                                        setSearchQuery('');
                                        setSearchKey((k) => k + 1);
                                    }}
                                >
                                    Reset Filters
                                </Button>
                            )}
                        </Card.Content>
                    </Card>
                ) : (
                    <Card style={styles.listCard}>
                        <Card.Content style={{ padding: 0 }}>
                            {visibleLogs.map((item, idx) => {
                                const visual = getVisualForLog(item);
                                const curDateObj = parseTxDate(item.created_at);
                                const curKey = `${curDateObj.getFullYear()}-${curDateObj.getMonth()}-${curDateObj.getDate()}`;
                                const prevObj = idx > 0 ? parseTxDate(visibleLogs[idx - 1].created_at) : null;
                                const prevKey = prevObj
                                    ? `${prevObj.getFullYear()}-${prevObj.getMonth()}-${prevObj.getDate()}`
                                    : null;
                                const showDateHeader = idx === 0 || curKey !== prevKey;
                                const timeText = getUserLocalTimeDetails(tz, curDateObj).localTime12h;

                                return (
                                    <View key={item.id}>
                                        {showDateHeader && (
                                            <View
                                                style={[
                                                    styles.dateHeader,
                                                    idx === 0 && { borderTopWidth: 0 },
                                                ]}
                                            >
                                                <Text style={styles.dateHeaderText}>
                                                    {getTxDateSeparatorLabel(item.created_at)}
                                                </Text>
                                            </View>
                                        )}
                                        <TouchableOpacity
                                            activeOpacity={0.7}
                                            onPress={() => setSelectedLog(item)}
                                            style={styles.logRow}
                                        >
                                            <View style={[styles.logIconCircle, { backgroundColor: visual.bg }]}>
                                                <MaterialCommunityIcons name={visual.icon} size={13} color={visual.color} />
                                            </View>

                                            <Text style={styles.logTitle} numberOfLines={2}>
                                                {item.title}
                                            </Text>

                                            <Text style={styles.timestampText}>
                                                {timeText}
                                            </Text>
                                        </TouchableOpacity>
                                        {idx < visibleLogs.length - 1 && (
                                            <Divider style={{ marginLeft: 42, backgroundColor: colors.divider }} />
                                        )}
                                    </View>
                                );
                            })}

                            {filteredLogs.length > visibleLimit && (
                                <TouchableOpacity
                                    style={styles.showMoreBtn}
                                    onPress={() => setVisibleLimit((prev) => prev + 60)}
                                    activeOpacity={0.75}
                                >
                                    <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 11.5 }}>
                                        Show More ({filteredLogs.length - visibleLimit} remaining)
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </Card.Content>
                    </Card>
                )}
            </ScrollView>

            {/* Detail Sheet Modal (tap any row to inspect full details if needed) */}
            <Modal
                visible={selectedLog !== null}
                transparent
                animationType="fade"
                onRequestClose={() => setSelectedLog(null)}
            >
                <Pressable style={styles.modalBackdrop} onPress={() => setSelectedLog(null)} />
                <View style={[styles.detailCard, { maxHeight: windowHeight * 0.78 }]}>
                    {selectedLog && (
                        <>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                                {(() => {
                                    const vis = getVisualForLog(selectedLog);
                                    return (
                                        <View style={[styles.detailIconCircle, { backgroundColor: vis.bg }]}>
                                            <MaterialCommunityIcons name={vis.icon} size={16} color={vis.color} />
                                        </View>
                                    );
                                })()}
                                <View style={{ flex: 1 }}>
                                    <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }}>
                                        {selectedLog.title}
                                    </Text>
                                    <Text style={{ fontSize: 10.5, color: colors.textSecondary, marginTop: 1 }}>
                                        {formatTxDateTime(selectedLog.created_at)}
                                    </Text>
                                </View>
                                <IconButton icon="close" size={18} onPress={() => setSelectedLog(null)} style={{ margin: 0 }} />
                            </View>

                            <Divider style={{ backgroundColor: colors.divider, marginBottom: 8 }} />

                            <ScrollView showsVerticalScrollIndicator={false}>
                                {selectedLog.details && (
                                    <Text style={{ fontSize: 11.5, color: colors.text, lineHeight: 16, marginBottom: 8 }}>
                                        {selectedLog.details}
                                    </Text>
                                )}
                                <View style={styles.detailMetaBox}>
                                    <DetailItem label="Category" value={selectedLog.category} colors={colors} />
                                    {selectedLog.account_name && (
                                        <DetailItem label="Account" value={selectedLog.account_name} colors={colors} />
                                    )}
                                    {formatAuditValue(selectedLog.previous_value) && (
                                        <DetailItem
                                            label="Previous Value"
                                            value={formatAuditValue(selectedLog.previous_value)!}
                                            colors={colors}
                                        />
                                    )}
                                    {formatAuditValue(selectedLog.new_value) && (
                                        <DetailItem
                                            label="New Value"
                                            value={formatAuditValue(selectedLog.new_value)!}
                                            colors={colors}
                                        />
                                    )}
                                    {selectedLog.delta !== null && selectedLog.delta !== undefined && Math.abs(selectedLog.delta) > 0.001 && (
                                        <DetailItem
                                            label="Change (Delta)"
                                            value={`${selectedLog.delta >= 0 ? '+' : '-'}${formatAmount(Math.abs(selectedLog.delta))}`}
                                            valueColor={selectedLog.delta >= 0 ? colors.success : colors.error}
                                            colors={colors}
                                        />
                                    )}
                                    {selectedLog.source && (
                                        <DetailItem label="Source" value={selectedLog.source} colors={colors} />
                                    )}
                                </View>
                            </ScrollView>

                            <Button
                                mode="contained"
                                compact
                                buttonColor={colors.primary}
                                textColor={colors.onPrimary}
                                labelStyle={{ fontSize: 12 }}
                                style={{ marginTop: 10, borderRadius: 8 }}
                                onPress={() => setSelectedLog(null)}
                            >
                                Close
                            </Button>
                        </>
                    )}
                </View>
            </Modal>
        </View>
    );
}

function DetailItem({
    label,
    value,
    valueColor,
    colors,
}: {
    label: string;
    value: string;
    valueColor?: string;
    colors: AppColors;
}) {
    return (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 3.5, gap: 10 }}>
            <Text style={{ fontSize: 10.5, color: colors.textSecondary }}>{label}</Text>
            <Text style={{ fontSize: 11, fontWeight: '700', color: valueColor || colors.text, flexShrink: 1, textAlign: 'right' }}>
                {value}
            </Text>
        </View>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
    StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.background },
        scrollContent: { padding: 10 },

        searchRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
        searchBox: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 10,
            paddingHorizontal: 10,
            height: 36,
        },
        searchInput: { flex: 1, fontSize: 12, color: colors.text, paddingVertical: 0 },
        clearBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 9,
            height: 36,
            borderRadius: 10,
            borderWidth: 1,
        },
        clearBtnText: { fontSize: 11, fontWeight: '700' },

        filterPillsRow: { gap: 6, paddingBottom: 7 },
        filterPill: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 9,
            paddingVertical: 4.5,
            borderRadius: 14,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
        },
        filterPillText: { fontSize: 10.5, color: colors.textSecondary, fontWeight: '600' },

        accountFilterRow: { gap: 5, paddingBottom: 8 },
        accFilterChip: {
            paddingHorizontal: 8,
            paddingVertical: 3.5,
            borderRadius: 8,
            backgroundColor: colors.surfaceVariant,
            borderWidth: 1,
            borderColor: colors.border,
        },
        accFilterChipActive: {
            backgroundColor: isDark ? 'rgba(99,102,241,0.22)' : '#eef2ff',
            borderColor: colors.primary,
        },
        accFilterText: { fontSize: 10.5, color: colors.textSecondary, fontWeight: '600' },
        accFilterTextActive: { color: colors.primary, fontWeight: '700' },

        emptyCard: {
            backgroundColor: colors.card,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.border,
            marginTop: 4,
        },
        emptyTitle: { fontSize: 12.5, fontWeight: '700', color: colors.textSecondary, marginTop: 6 },

        listCard: {
            backgroundColor: colors.card,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.border,
            overflow: 'hidden',
        },
        dateHeader: {
            paddingHorizontal: 10,
            paddingVertical: 4,
            backgroundColor: colors.surfaceVariant,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderColor: colors.border,
        },
        dateHeaderText: { fontSize: 9.5, fontWeight: '800', color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 },
        logRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 7, gap: 8 },
        logIconCircle: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
        logTitle: { flex: 1, fontSize: 11.5, fontWeight: '600', color: colors.text, lineHeight: 15 },
        timestampText: { fontSize: 10, color: colors.textMuted, flexShrink: 0 },
        showMoreBtn: { paddingVertical: 9, alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },

        modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
        detailCard: {
            position: 'absolute',
            left: 18,
            right: 18,
            top: '24%',
            backgroundColor: colors.card,
            borderRadius: 16,
            padding: 14,
            borderWidth: 1,
            borderColor: colors.border,
            elevation: 8,
        },
        detailIconCircle: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
        detailMetaBox: {
            backgroundColor: colors.surfaceVariant,
            borderRadius: 10,
            padding: 10,
            borderWidth: 1,
            borderColor: colors.border,
        },
    });
