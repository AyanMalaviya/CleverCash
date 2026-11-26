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
import { formatTxDateTime, getTxDateSeparatorLabel, loadStoredTimezone } from '../utils/dateUtils';
import { parseTxDate } from '../utils/balanceTimeline';
import { AuditReconcileModal } from '../components/AuditReconcileModal';
import { AppIcon3D } from '../components/AppIcon3D';

type ActivityFilterTab = 'ALL' | 'BALANCE' | 'ACCOUNT' | 'NOTIFICATION' | 'SCHEDULE_SECURITY';

interface CategoryVisual {
    icon: keyof typeof MaterialCommunityIcons.glyphMap;
    color: string;
    bg: string;
    label: string;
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
    const [visibleLimit, setVisibleLimit] = useState(50);

    const [selectedLog, setSelectedLog] = useState<ActivityLog | null>(null);
    const [isAuditModalVisible, setIsAuditModalVisible] = useState(false);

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

    const onRefresh = useCallback(() => {
        setRefreshing(true);
        loadActivity(false);
    }, [loadActivity]);

    const stats = useMemo(() => {
        let balanceCount = 0;
        let accountCount = 0;
        let notifCount = 0;
        for (const item of logs) {
            if (item.category === 'BALANCE') balanceCount += 1;
            else if (item.category === 'ACCOUNT') accountCount += 1;
            else if (item.category === 'NOTIFICATION') notifCount += 1;
        }
        return {
            total: logs.length,
            balanceCount,
            accountCount,
            notifCount,
        };
    }, [logs]);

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
                const corpus = `${item.title} ${item.details || ''} ${item.account_name || ''} ${item.action} ${item.source || ''} ${item.previous_value || ''} ${item.new_value || ''}`.toLowerCase();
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
                    label: 'Notification',
                };
            }
            if (item.category === 'ACCOUNT') {
                if (act.includes('DELETED')) {
                    return {
                        icon: 'bank-remove',
                        color: colors.error,
                        bg: isDark ? 'rgba(239,68,68,0.16)' : '#fef2f2',
                        label: 'Account Removed',
                    };
                }
                if (act.includes('ADDED')) {
                    return {
                        icon: 'bank-plus',
                        color: colors.success,
                        bg: isDark ? 'rgba(16,185,129,0.16)' : '#ecfdf5',
                        label: 'Account Added',
                    };
                }
                return {
                    icon: 'bank-outline',
                    color: colors.primary,
                    bg: isDark ? 'rgba(99,102,241,0.16)' : '#eef2ff',
                    label: 'Account',
                };
            }
            if (item.category === 'BALANCE') {
                if (act.includes('DELETED')) {
                    return {
                        icon: 'trash-can-outline',
                        color: colors.error,
                        bg: isDark ? 'rgba(239,68,68,0.16)' : '#fef2f2',
                        label: 'Balance Change',
                    };
                }
                if (act.includes('RESTORED')) {
                    return {
                        icon: 'backup-restore',
                        color: colors.success,
                        bg: isDark ? 'rgba(16,185,129,0.16)' : '#ecfdf5',
                        label: 'Restored',
                    };
                }
                if (act.includes('RECONCILED') || act.includes('SYNCED')) {
                    return {
                        icon: 'scale-balance',
                        color: isDark ? '#fbbf24' : '#d97706',
                        bg: isDark ? 'rgba(245,158,11,0.16)' : '#fffbeb',
                        label: 'Reconciled',
                    };
                }
                return {
                    icon: 'wallet-outline',
                    color: colors.primary,
                    bg: isDark ? 'rgba(99,102,241,0.16)' : '#eef2ff',
                    label: 'Balance Update',
                };
            }
            if (item.category === 'SCHEDULE') {
                return {
                    icon: act.includes('PAUSED') ? 'calendar-remove-outline' : 'calendar-check-outline',
                    color: isDark ? '#60a5fa' : '#2563eb',
                    bg: isDark ? 'rgba(59,130,246,0.16)' : '#eff6ff',
                    label: 'Schedule',
                };
            }
            if (item.category === 'SECURITY') {
                return {
                    icon: act.endsWith('_OFF') ? 'shield-off-outline' : 'shield-lock-outline',
                    color: act.endsWith('_OFF') ? colors.error : colors.success,
                    bg: act.endsWith('_OFF')
                        ? (isDark ? 'rgba(239,68,68,0.16)' : '#fef2f2')
                        : (isDark ? 'rgba(16,185,129,0.16)' : '#ecfdf5'),
                    label: 'Security',
                };
            }
            return {
                icon: 'cloud-sync-outline',
                color: colors.textSecondary,
                bg: colors.surfaceVariant,
                label: 'System',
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
                text: `Clear Current Filter (${filteredLogs.length})`,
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
            text: `Clear All Activity (${logs.length})`,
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
        { id: 'ALL', label: `All (${stats.total})`, icon: 'format-list-bulleted' },
        { id: 'BALANCE', label: `Balances (${stats.balanceCount})`, icon: 'scale-balance' },
        { id: 'ACCOUNT', label: `Accounts (${stats.accountCount})`, icon: 'bank-outline' },
        { id: 'NOTIFICATION', label: `Notifications (${stats.notifCount})`, icon: 'bell-outline' },
        { id: 'SCHEDULE_SECURITY', label: 'Schedules & Security', icon: 'shield-outline' },
    ];

    return (
        <View style={styles.container}>
            <ScrollView
                showsVerticalScrollIndicator={false}
                refreshControl={
                    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />
                }
                contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(insets.bottom, 16) + 24 }]}
                keyboardShouldPersistTaps="handled"
            >
                {/* Header & Audit Shortcut Card */}
                <View style={styles.topHeaderRow}>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.pageSubtitle}>
                            Abstract audit log: account add/edit/delete, balance updates, deleted transactions & notification switches
                        </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                        <TouchableOpacity
                            style={[styles.headerActionChip, { backgroundColor: isDark ? 'rgba(99,102,241,0.16)' : '#eef2ff', borderColor: isDark ? 'rgba(99,102,241,0.35)' : '#c7d2fe' }]}
                            onPress={() => setIsAuditModalVisible(true)}
                            activeOpacity={0.75}
                        >
                            <MaterialCommunityIcons name="scale-balance" size={14} color={colors.primary} />
                            <Text style={[styles.headerActionChipText, { color: colors.primary }]}>Verify</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[
                                styles.headerActionChip,
                                {
                                    backgroundColor: logs.length > 0
                                        ? (isDark ? 'rgba(239,68,68,0.14)' : '#fef2f2')
                                        : colors.surfaceVariant,
                                    borderColor: logs.length > 0
                                        ? (isDark ? 'rgba(239,68,68,0.35)' : '#fecaca')
                                        : colors.border,
                                    opacity: logs.length > 0 ? 1 : 0.65,
                                },
                            ]}
                            onPress={handleClearPrompt}
                            activeOpacity={0.75}
                        >
                            <MaterialCommunityIcons
                                name="broom"
                                size={14}
                                color={logs.length > 0 ? colors.error : colors.textSecondary}
                            />
                            <Text
                                style={[
                                    styles.headerActionChipText,
                                    { color: logs.length > 0 ? colors.error : colors.textSecondary },
                                ]}
                            >
                                Clear Activity
                            </Text>
                        </TouchableOpacity>
                    </View>
                </View>

                {/* Summary Strip */}
                <View style={styles.summaryRow}>
                    <View style={styles.summaryPillCard}>
                        <Text style={styles.summaryNumber}>{stats.balanceCount}</Text>
                        <Text style={styles.summaryLabel} numberOfLines={1}>Balance Events</Text>
                    </View>
                    <View style={styles.summaryPillCard}>
                        <Text style={styles.summaryNumber}>{stats.accountCount}</Text>
                        <Text style={styles.summaryLabel} numberOfLines={1}>Account Changes</Text>
                    </View>
                    <View style={styles.summaryPillCard}>
                        <Text style={styles.summaryNumber}>{stats.notifCount}</Text>
                        <Text style={styles.summaryLabel} numberOfLines={1}>Alert Toggles</Text>
                    </View>
                </View>

                {/* Search Input */}
                <View style={styles.searchBox}>
                    <MaterialCommunityIcons name="magnify" size={18} color={colors.textMuted} />
                    <TextInput
                        key={searchKey}
                        style={styles.searchInput}
                        placeholder="Search account, balance update, or alert..."
                        placeholderTextColor={colors.textMuted}
                        defaultValue={searchQuery}
                        onChangeText={(txt) => {
                            setSearchQuery(txt);
                            setVisibleLimit(50);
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
                            <MaterialCommunityIcons name="close-circle" size={18} color={colors.textMuted} />
                        </TouchableOpacity>
                    )}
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
                                    setVisibleLimit(50);
                                }}
                                style={[
                                    styles.filterPill,
                                    active && { backgroundColor: colors.primary, borderColor: colors.primary },
                                ]}
                                activeOpacity={0.75}
                            >
                                <MaterialCommunityIcons
                                    name={tab.icon}
                                    size={14}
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

                {/* Optional Account Quick Filter Pills */}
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
                                        setVisibleLimit(50);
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

                {/* Activity Feed List */}
                {isLoading ? (
                    <View style={{ paddingVertical: 48, alignItems: 'center' }}>
                        <ActivityIndicator size="large" color={colors.primary} />
                        <Text style={{ marginTop: 12, color: colors.textSecondary, fontSize: 13 }}>
                            Loading activity history...
                        </Text>
                    </View>
                ) : visibleLogs.length === 0 ? (
                    <Card style={styles.emptyCard}>
                        <Card.Content style={{ alignItems: 'center', paddingVertical: 28 }}>
                            <AppIcon3D name="history" size="large" />
                            <Text style={styles.emptyTitle}>No Activity Recorded Yet</Text>
                            <Text style={styles.emptyDesc}>
                                Changes to account balances, added or deleted accounts, Verify Balances actions, deleted transactions, and notification on/off switches will appear here automatically.
                            </Text>
                            {(categoryTab !== 'ALL' || accountFilterId !== 'ALL' || searchQuery.length > 0) && (
                                <Button
                                    mode="outlined"
                                    style={{ marginTop: 14, borderRadius: 10 }}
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

                                const prevFmt = formatAuditValue(item.previous_value);
                                const newFmt = formatAuditValue(item.new_value);
                                const hasDelta = item.delta !== null && item.delta !== undefined && Math.abs(item.delta) > 0.001;
                                const isNumericChange = Boolean(
                                    (item.previous_value && /^-?\d+(\.\d+)?$/.test(item.previous_value.trim())) ||
                                    (item.new_value && /^-?\d+(\.\d+)?$/.test(item.new_value.trim()))
                                );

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
                                                <MaterialCommunityIcons name={visual.icon} size={20} color={visual.color} />
                                            </View>

                                            <View style={styles.logBody}>
                                                <View style={styles.logTopLine}>
                                                    <Text style={styles.logTitle} numberOfLines={1}>
                                                        {item.title}
                                                    </Text>
                                                    {hasDelta && (
                                                        <View
                                                            style={[
                                                                styles.deltaBadge,
                                                                {
                                                                    backgroundColor: (item.delta || 0) >= 0
                                                                        ? (isDark ? 'rgba(16,185,129,0.16)' : '#ecfdf5')
                                                                        : (isDark ? 'rgba(239,68,68,0.16)' : '#fef2f2'),
                                                                },
                                                            ]}
                                                        >
                                                            <Text
                                                                style={[
                                                                    styles.deltaBadgeText,
                                                                    { color: (item.delta || 0) >= 0 ? colors.success : colors.error },
                                                                ]}
                                                            >
                                                                {(item.delta || 0) >= 0 ? '+' : '-'}
                                                                {formatAmount(Math.abs(item.delta || 0))}
                                                            </Text>
                                                        </View>
                                                    )}
                                                </View>

                                                {item.details ? (
                                                    <Text style={styles.logDetails} numberOfLines={2}>
                                                        {item.details}
                                                    </Text>
                                                ) : null}

                                                {/* Before -> After Transition & Metadata */}
                                                <View style={styles.logMetaRow}>
                                                    {prevFmt !== null && newFmt !== null ? (
                                                        <View
                                                            style={[
                                                                styles.transitionPill,
                                                                !isNumericChange && {
                                                                    backgroundColor: newFmt === 'ON' || newFmt === 'ACTIVE'
                                                                        ? (isDark ? 'rgba(16,185,129,0.16)' : '#ecfdf5')
                                                                        : (isDark ? 'rgba(239,68,68,0.14)' : '#fef2f2'),
                                                                },
                                                            ]}
                                                        >
                                                            <Text style={styles.transitionText} numberOfLines={1}>
                                                                {prevFmt} → {newFmt}
                                                            </Text>
                                                        </View>
                                                    ) : newFmt !== null ? (
                                                        <View style={styles.transitionPill}>
                                                            <Text style={styles.transitionText} numberOfLines={1}>
                                                                {newFmt}
                                                            </Text>
                                                        </View>
                                                    ) : null}

                                                    {item.account_name ? (
                                                        <View style={styles.sourcePill}>
                                                            <Text style={styles.sourcePillText} numberOfLines={1}>
                                                                {item.account_name}
                                                            </Text>
                                                        </View>
                                                    ) : null}

                                                    <Text style={styles.timestampText}>
                                                        {formatTxDateTime(item.created_at)}
                                                    </Text>
                                                </View>
                                            </View>
                                        </TouchableOpacity>
                                        {idx < visibleLogs.length - 1 && (
                                            <Divider style={{ marginLeft: 64, backgroundColor: colors.divider }} />
                                        )}
                                    </View>
                                );
                            })}

                            {filteredLogs.length > visibleLimit && (
                                <TouchableOpacity
                                    style={styles.showMoreBtn}
                                    onPress={() => setVisibleLimit((prev) => prev + 50)}
                                    activeOpacity={0.75}
                                >
                                    <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>
                                        Show More ({filteredLogs.length - visibleLimit} remaining)
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </Card.Content>
                    </Card>
                )}
            </ScrollView>

            {/* Detail Sheet Modal */}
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
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                                {(() => {
                                    const vis = getVisualForLog(selectedLog);
                                    return (
                                        <View style={[styles.logIconCircle, { backgroundColor: vis.bg }]}>
                                            <MaterialCommunityIcons name={vis.icon} size={22} color={vis.color} />
                                        </View>
                                    );
                                })()}
                                <View style={{ flex: 1 }}>
                                    <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                                        {selectedLog.title}
                                    </Text>
                                    <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>
                                        {formatTxDateTime(selectedLog.created_at)}
                                    </Text>
                                </View>
                                <IconButton icon="close" size={20} onPress={() => setSelectedLog(null)} />
                            </View>

                            <Divider style={{ backgroundColor: colors.divider, marginBottom: 12 }} />

                            <ScrollView showsVerticalScrollIndicator={false}>
                                {selectedLog.details && (
                                    <Text style={{ fontSize: 13.5, color: colors.text, lineHeight: 19, marginBottom: 12 }}>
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
                                        <DetailItem label="Triggered From" value={selectedLog.source} colors={colors} />
                                    )}
                                </View>
                            </ScrollView>

                            <Button
                                mode="contained"
                                buttonColor={colors.primary}
                                textColor={colors.onPrimary}
                                style={{ marginTop: 14, borderRadius: 10 }}
                                onPress={() => setSelectedLog(null)}
                            >
                                Close
                            </Button>
                        </>
                    )}
                </View>
            </Modal>

            <AuditReconcileModal
                visible={isAuditModalVisible}
                onDismiss={() => setIsAuditModalVisible(false)}
                onReconciled={() => loadActivity(false)}
            />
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
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5, gap: 12 }}>
            <Text style={{ fontSize: 12, color: colors.textSecondary }}>{label}</Text>
            <Text style={{ fontSize: 13, fontWeight: '700', color: valueColor || colors.text, flexShrink: 1, textAlign: 'right' }}>
                {value}
            </Text>
        </View>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) =>
    StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.background },
        scrollContent: { padding: 14 },
        topHeaderRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 },
        pageSubtitle: { fontSize: 12.5, color: colors.textSecondary, lineHeight: 17 },
        headerActionChip: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 10,
            borderWidth: 1,
        },
        headerActionChipText: { fontSize: 12, fontWeight: '700' },

        summaryRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
        summaryPillCard: {
            flex: 1,
            backgroundColor: colors.card,
            borderRadius: 14,
            paddingVertical: 10,
            paddingHorizontal: 10,
            borderWidth: 1,
            borderColor: colors.border,
            alignItems: 'center',
        },
        summaryNumber: { fontSize: 17, fontWeight: '800', color: colors.text },
        summaryLabel: { fontSize: 10.5, color: colors.textSecondary, marginTop: 2, fontWeight: '600' },

        searchBox: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 12,
            paddingHorizontal: 12,
            height: 42,
            marginBottom: 10,
        },
        searchInput: { flex: 1, fontSize: 13.5, color: colors.text, paddingVertical: 0 },

        filterPillsRow: { gap: 8, paddingBottom: 10 },
        filterPill: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 12,
            paddingVertical: 7,
            borderRadius: 20,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
        },
        filterPillText: { fontSize: 12, color: colors.textSecondary, fontWeight: '600' },

        accountFilterRow: { gap: 6, paddingBottom: 12 },
        accFilterChip: {
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 10,
            backgroundColor: colors.surfaceVariant,
            borderWidth: 1,
            borderColor: colors.border,
        },
        accFilterChipActive: {
            backgroundColor: isDark ? 'rgba(99,102,241,0.22)' : '#eef2ff',
            borderColor: colors.primary,
        },
        accFilterText: { fontSize: 11.5, color: colors.textSecondary, fontWeight: '600' },
        accFilterTextActive: { color: colors.primary, fontWeight: '700' },

        emptyCard: {
            backgroundColor: colors.card,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: colors.border,
            marginTop: 8,
        },
        emptyTitle: { fontSize: 16, fontWeight: '800', color: colors.text, marginTop: 12 },
        emptyDesc: { fontSize: 12.5, color: colors.textSecondary, textAlign: 'center', marginTop: 6, lineHeight: 18, paddingHorizontal: 12 },

        listCard: {
            backgroundColor: colors.card,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: colors.border,
            overflow: 'hidden',
        },
        dateHeader: {
            paddingHorizontal: 14,
            paddingVertical: 7,
            backgroundColor: colors.surfaceVariant,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderColor: colors.border,
        },
        dateHeaderText: { fontSize: 11, fontWeight: '800', color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.6 },
        logRow: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 14, paddingVertical: 12, gap: 12 },
        logIconCircle: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
        logBody: { flex: 1, minWidth: 0 },
        logTopLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
        logTitle: { flex: 1, fontSize: 13.5, fontWeight: '700', color: colors.text },
        deltaBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
        deltaBadgeText: { fontSize: 11.5, fontWeight: '800' },
        logDetails: { fontSize: 12, color: colors.textSecondary, marginTop: 3, lineHeight: 16.5 },
        logMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 6 },
        transitionPill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: colors.surfaceVariant },
        transitionText: { fontSize: 11, fontWeight: '700', color: colors.text },
        sourcePill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: isDark ? 'rgba(99,102,241,0.14)' : '#f5f3ff' },
        sourcePillText: { fontSize: 10.5, fontWeight: '700', color: colors.primary },
        timestampText: { fontSize: 10.5, color: colors.textMuted, marginLeft: 'auto' },
        showMoreBtn: { paddingVertical: 13, alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },

        modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
        detailCard: {
            position: 'absolute',
            left: 18,
            right: 18,
            top: '22%',
            backgroundColor: colors.card,
            borderRadius: 20,
            padding: 16,
            borderWidth: 1,
            borderColor: colors.border,
            elevation: 8,
        },
        detailMetaBox: {
            backgroundColor: colors.surfaceVariant,
            borderRadius: 12,
            padding: 12,
            borderWidth: 1,
            borderColor: colors.border,
        },
    });
