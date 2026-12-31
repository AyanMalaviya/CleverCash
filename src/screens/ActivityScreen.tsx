// src/screens/ActivityScreen.tsx
import React, { useState, useCallback, useMemo, useRef, useDeferredValue } from 'react';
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
import * as ExpoRouter from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppTheme, AppColors } from '../context/ThemeContext';
import { GlassSheenOverlay, getGlassCardStyle } from '../components/ui';
import { useCurrency } from '../context/CurrencyContext';
import { useDatabase } from '../context/DatabaseContext';
import { useAsyncAction, useKeyedAsyncAction } from '../hooks/useAsyncAction';
import { showActionFeedback } from '../services/FeedbackToastService';
import { ActivityCategory, ActivityLog, Account } from '../types/database';
import {
    getActivityLogs,
    clearActivityLogs,
    markNotificationRead,
    markAllNotificationsRead,
    dismissNotification,
    resolveNotificationAction,
} from '../services/ActivityLogService';
import { handlePaymentNotificationAction } from '../services/NotificationService';
import { getAccounts } from '../database/services';
import { useLedgerRefresh } from '../events/ledgerEvents';
import { APP_ROUTES } from '../navigation/routes';
import {
    formatTxDateTime,
    getTxDateSeparatorLabel,
    getUserLocalTimeDetails,
    getCachedTimezone,
    loadStoredTimezone,
} from '../utils/dateUtils';
import { parseTxDate } from '../utils/balanceTimeline';

type PrimarySectionTab = 'ACTIVITY' | 'NOTIFICATIONS';
type ActivityFilterTab = 'ALL' | 'BALANCE' | 'ACCOUNT' | 'SCHEDULE_SECURITY';
type NotifFilterTab = 'ALL' | 'UNREAD' | 'PAYMENTS' | 'ALERTS';

const ACTIVITY_ONLY_CATEGORIES: ActivityCategory[] = ['ACCOUNT', 'BALANCE', 'SCHEDULE', 'SECURITY', 'SYSTEM'];

interface CategoryVisual {
    icon: keyof typeof MaterialCommunityIcons.glyphMap;
    color: string;
    bg: string;
}

const safeParseMetadata = (raw?: string | null): Record<string, any> | null => {
    if (!raw || typeof raw !== 'string') return null;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
};

export default function ActivityScreen({ route }: any = {}) {
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { formatAmount } = useCurrency();
    const { isDbReady } = useDatabase();
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const router = ExpoRouter.useRouter();
    const localParams = (ExpoRouter as any).useLocalSearchParams?.() as { initialTab?: string; _t?: string } | undefined;
    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    const requestedTab = localParams?.initialTab || route?.params?.initialTab;
    const requestedParamKey = `${requestedTab || ''}_${localParams?._t || ''}`;
    const [manualTabSelection, setManualTabSelection] = useState<{ tab: PrimarySectionTab; key: string } | null>(null);
    const defaultPrimaryTab: PrimarySectionTab = requestedTab === 'NOTIFICATIONS' ? 'NOTIFICATIONS' : 'ACTIVITY';
    const primaryTab: PrimarySectionTab =
        manualTabSelection && manualTabSelection.key === requestedParamKey
            ? manualTabSelection.tab
            : defaultPrimaryTab;
    const setPrimaryTab = useCallback(
        (tab: PrimarySectionTab) => setManualTabSelection({ tab, key: requestedParamKey }),
        [requestedParamKey]
    );

    const [logs, setLogs] = useState<ActivityLog[]>([]);
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    const [categoryTab, setCategoryTab] = useState<ActivityFilterTab>('ALL');
    const [notifFilterTab, setNotifFilterTab] = useState<NotifFilterTab>('ALL');
    const [accountFilterId, setAccountFilterId] = useState<number | 'ALL'>('ALL');
    const [searchQuery, setSearchQuery] = useState('');
    const deferredSearchQuery = useDeferredValue(searchQuery);
    const [searchKey, setSearchKey] = useState(0);
    const [visibleLimit, setVisibleLimit] = useState(60);
    const [visibleNotifLimit, setVisibleNotifLimit] = useState(50);
    const { isKeyBusy: isNotifBusy, runForKey: runNotifForKey } = useKeyedAsyncAction<number>('Notification action in progress...');
    const { isRunning: isClearingOrMarkingAll, run: runInboxAction } = useAsyncAction('Updating inbox, please wait...');

    const [selectedLog, setSelectedLog] = useState<ActivityLog | null>(null);

    const isMounted = useRef(true);
    const hasLoadedRef = useRef(false);
    const loadSeqRef = useRef(0);

    const loadActivity = useCallback(async (showSpinner = false) => {
        if (!isDbReady) return;
        const seq = ++loadSeqRef.current;
        if (showSpinner && isMounted.current) setIsLoading(true);
        try {
            await loadStoredTimezone();
            const [fetchedLogs, fetchedAccounts] = await Promise.all([
                getActivityLogs({ limit: 500 }),
                getAccounts(),
            ]);
            if (isMounted.current && seq === loadSeqRef.current) {
                hasLoadedRef.current = true;
                setLogs(fetchedLogs);
                setAccounts(fetchedAccounts);
            }
        } catch (err) {
            console.error('Failed to load activity logs:', err);
        } finally {
            if (isMounted.current && seq === loadSeqRef.current) {
                setIsLoading(false);
                setRefreshing(false);
            }
        }
    }, [isDbReady]);

    ExpoRouter.useFocusEffect(
        useCallback(() => {
            isMounted.current = true;
            const firstLoad = !hasLoadedRef.current;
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
        if (!isDbReady) {
            setRefreshing(false);
            return;
        }
        setRefreshing(true);
        loadActivity(false);
    }, [isDbReady, loadActivity]);

    const notificationLogs = useMemo(
        () => logs.filter((item) => item.category === 'NOTIFICATION'),
        [logs]
    );

    const unreadNotifications = useMemo(
        () => notificationLogs.filter((item) => item.is_read === 0),
        [notificationLogs]
    );

    const unreadCount = unreadNotifications.length;

    const activityLogsOnly = useMemo(
        () => logs.filter((item) => item.category !== 'NOTIFICATION'),
        [logs]
    );

    const filteredLogs = useMemo(() => {
        const q = deferredSearchQuery.trim().toLowerCase();
        const words = q ? q.split(/\s+/).filter(Boolean) : [];

        return activityLogsOnly.filter((item) => {
            if (categoryTab === 'BALANCE' && item.category !== 'BALANCE') return false;
            if (categoryTab === 'ACCOUNT' && item.category !== 'ACCOUNT') return false;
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
    }, [activityLogsOnly, categoryTab, accountFilterId, deferredSearchQuery]);

    const filteredNotifications = useMemo(() => {
        const q = deferredSearchQuery.trim().toLowerCase();
        const words = q ? q.split(/\s+/).filter(Boolean) : [];

        return notificationLogs.filter((item) => {
            const act = item.action.toUpperCase();
            if (notifFilterTab === 'UNREAD' && item.is_read !== 0) return false;
            if (
                notifFilterTab === 'PAYMENTS' &&
                !act.includes('PAYMENT') &&
                !act.includes('SALARY')
            ) {
                return false;
            }
            if (
                notifFilterTab === 'ALERTS' &&
                !act.includes('BUDGET') &&
                !act.includes('SETTLEMENT') &&
                !act.includes('GROUP') &&
                !act.includes('TEST')
            ) {
                return false;
            }
            if (words.length > 0) {
                const corpus = `${item.title} ${item.details || ''} ${item.account_name || ''} ${item.action} ${item.source || ''}`.toLowerCase();
                if (!words.every((w) => corpus.includes(w))) return false;
            }
            return true;
        });
    }, [notificationLogs, notifFilterTab, deferredSearchQuery]);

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
                if (act.includes('BUDGET_EXCEEDED')) {
                    return {
                        icon: 'alert-octagon-outline',
                        color: colors.error,
                        bg: isDark ? 'rgba(239,68,68,0.18)' : '#fef2f2',
                    };
                }
                if (act.includes('BUDGET_WARNING')) {
                    return {
                        icon: 'alert-outline',
                        color: isDark ? '#fbbf24' : '#d97706',
                        bg: isDark ? 'rgba(245,158,11,0.18)' : '#fffbeb',
                    };
                }
                if (act.includes('PAYMENT_DUE')) {
                    return {
                        icon: 'calendar-alert',
                        color: colors.primary,
                        bg: isDark ? 'rgba(99,102,241,0.18)' : '#eef2ff',
                    };
                }
                if (act.includes('SALARY')) {
                    return {
                        icon: 'cash-plus',
                        color: colors.success,
                        bg: isDark ? 'rgba(16,185,129,0.18)' : '#ecfdf5',
                    };
                }
                if (act.includes('SETTLEMENT') || act.includes('GROUP')) {
                    return {
                        icon: 'handshake-outline',
                        color: isDark ? '#38bdf8' : '#0284c7',
                        bg: isDark ? 'rgba(56,189,248,0.18)' : '#f0f9ff',
                    };
                }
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
        if (isClearingOrMarkingAll) {
            showActionFeedback('Clearing inbox, please wait...');
            return;
        }
        if (primaryTab === 'NOTIFICATIONS') {
            if (notificationLogs.length === 0) {
                Alert.alert('Notifications Already Clear', 'There are no notifications to clear.');
                return;
            }
            const readCount = notificationLogs.length - unreadCount;
            const buttons: { text: string; style?: 'cancel' | 'destructive' | 'default'; onPress?: () => void }[] = [
                { text: 'Cancel', style: 'cancel' },
            ];
            if (readCount > 0 && unreadCount > 0) {
                buttons.push({
                    text: `Clear Read (${readCount})`,
                    onPress: () => {
                        runInboxAction(
                            async () => {
                                await clearActivityLogs({ categories: ['NOTIFICATION'], onlyRead: true });
                                await loadActivity(false);
                            },
                            { busyMessage: 'Clearing notifications...' }
                        );
                    },
                });
            }
            buttons.push({
                text: `Clear All (${notificationLogs.length})`,
                style: 'destructive',
                onPress: () => {
                    runInboxAction(
                        async () => {
                            await clearActivityLogs({ categories: ['NOTIFICATION'] });
                            await loadActivity(false);
                        },
                        { busyMessage: 'Clearing notifications...' }
                    );
                },
            });
            Alert.alert(
                'Clear Notifications',
                'Clearing notifications removes them from your inbox. Your accounts, transactions, and scheduled bills are untouched.',
                buttons
            );
            return;
        }

        if (activityLogsOnly.length === 0) {
            Alert.alert('Activity Already Clear', 'There are no activity entries to remove.');
            return;
        }

        const isFiltered = categoryTab !== 'ALL' || accountFilterId !== 'ALL';
        const filterCategories: ActivityCategory[] | undefined =
            categoryTab === 'BALANCE'
                ? ['BALANCE']
                : categoryTab === 'ACCOUNT'
                ? ['ACCOUNT']
                : categoryTab === 'SCHEDULE_SECURITY'
                ? ['SCHEDULE', 'SECURITY', 'SYSTEM']
                : undefined;

        const buttons: { text: string; style?: 'cancel' | 'destructive' | 'default'; onPress?: () => void }[] = [
            { text: 'Cancel', style: 'cancel' },
        ];

        if (isFiltered && filteredLogs.length > 0 && filteredLogs.length < activityLogsOnly.length) {
            buttons.push({
                text: `Clear Filtered (${filteredLogs.length})`,
                onPress: () => {
                    runInboxAction(
                        async () => {
                            const deleted = await clearActivityLogs({
                                categories: filterCategories,
                                accountId: accountFilterId === 'ALL' ? undefined : accountFilterId,
                            });
                            await loadActivity(false);
                            if (isMounted.current) {
                                Alert.alert('Filtered Activity Cleared', `Removed ${deleted} matching ${deleted === 1 ? 'entry' : 'entries'}.`);
                            }
                        },
                        { busyMessage: 'Clearing filtered activity...' }
                    );
                },
            });
        } else {
            buttons.push({
                text: 'Keep Last 7 Days',
                onPress: () => {
                    runInboxAction(
                        async () => {
                            const deleted = await clearActivityLogs(
                                notificationLogs.length > 0
                                    ? { olderThanDays: 7, categories: ACTIVITY_ONLY_CATEGORIES }
                                    : 7
                            );
                            await loadActivity(false);
                            if (isMounted.current) {
                                Alert.alert('Activity Cleaned', `Removed ${deleted} log ${deleted === 1 ? 'entry' : 'entries'} older than 7 days.`);
                            }
                        },
                        { busyMessage: 'Cleaning old logs...' }
                    );
                },
            });
        }

        buttons.push({
            text: `Clear All (${activityLogsOnly.length})`,
            style: 'destructive',
            onPress: () => {
                runInboxAction(
                    async () => {
                        if (notificationLogs.length > 0) {
                            await clearActivityLogs({ categories: ACTIVITY_ONLY_CATEGORIES });
                        } else {
                            await clearActivityLogs();
                        }
                        await loadActivity(false);
                    },
                    { busyMessage: 'Clearing activity log...' }
                );
            },
        });

        Alert.alert(
            'Clear Activity Log',
            'Clearing activity only removes audit log entries. Your accounts, transactions, and balances will NOT change.',
            buttons
        );
    }, [
        isClearingOrMarkingAll,
        primaryTab,
        notificationLogs.length,
        unreadCount,
        activityLogsOnly.length,
        filteredLogs.length,
        categoryTab,
        accountFilterId,
        loadActivity,
        runInboxAction,
    ]);

    const handleMarkAllRead = useCallback(async () => {
        await runInboxAction(
            async () => {
                await markAllNotificationsRead();
                await loadActivity(false);
            },
            { busyMessage: 'Marking all as read...' }
        );
    }, [loadActivity, runInboxAction]);

    const handleMarkSingleRead = useCallback(async (id: number) => {
        await runNotifForKey(
            id,
            async () => {
                await markNotificationRead(id);
                await loadActivity(false);
            },
            { busyMessage: 'Updating notification...' }
        );
    }, [loadActivity, runNotifForKey]);

    const handleDismissSingle = useCallback(async (id: number) => {
        await runNotifForKey(
            id,
            async () => {
                await dismissNotification(id);
                await loadActivity(false);
            },
            { busyMessage: 'Removing notification...' }
        );
    }, [loadActivity, runNotifForKey]);

    const handleNotificationAction = useCallback(
        async (
            item: ActivityLog,
            actionKey: 'PAY_NOW' | 'SNOOZE_1H' | 'SKIP_PAYMENT' | 'VIEW_SCHEDULES' | 'LOG_SALARY' | 'VIEW_BUDGETS' | 'OPEN_GROUP' | 'NOTIF_SETTINGS'
        ) => {
            await runNotifForKey(
                item.id,
                async () => {
                    const meta = safeParseMetadata(item.metadata);
                    try {
                        if (actionKey === 'PAY_NOW' || actionKey === 'SNOOZE_1H' || actionKey === 'SKIP_PAYMENT') {
                            const paymentPayload = {
                                type: 'SCHEDULED_PAYMENT' as const,
                                title: String(meta?.title || item.title.replace(/^Payment Due:\s*/i, '')),
                                amount: Number(meta?.amount ?? Math.abs(item.delta || 0)),
                                scheduleId: meta?.scheduleId ? Number(meta.scheduleId) : undefined,
                                pendingId: meta?.pendingId ? Number(meta.pendingId) : undefined,
                                accountId: meta?.accountId
                                    ? Number(meta.accountId)
                                    : item.account_id
                                    ? Number(item.account_id)
                                    : undefined,
                                categoryId: meta?.categoryId ?? null,
                                dueDate: typeof meta?.dueDate === 'string' ? meta.dueDate : undefined,
                                paymentType: (meta?.paymentType || (item.delta && item.delta > 0 ? 'INCOME' : 'EXPENSE')) as
                                    | 'INCOME'
                                    | 'EXPENSE',
                            };
                            const actionId =
                                actionKey === 'PAY_NOW'
                                    ? 'ACCEPT'
                                    : actionKey === 'SKIP_PAYMENT'
                                    ? 'REJECT'
                                    : 'DELAY_1H';
                            const res = await handlePaymentNotificationAction(actionId, paymentPayload);
                            if (res.success) {
                                const resolvedStatus =
                                    actionKey === 'PAY_NOW'
                                        ? 'PAID'
                                        : actionKey === 'SKIP_PAYMENT'
                                        ? 'SKIPPED'
                                        : 'SNOOZED_1H';
                                await resolveNotificationAction(item.id, resolvedStatus, true);
                                await loadActivity(false);
                                if (isMounted.current) {
                                    const title =
                                        actionKey === 'PAY_NOW'
                                            ? 'Payment Logged'
                                            : actionKey === 'SKIP_PAYMENT'
                                            ? 'Payment Skipped'
                                            : 'Reminder Snoozed';
                                    Alert.alert(title, res.message || 'Done.');
                                }
                            } else if (res.message && isMounted.current) {
                                Alert.alert('Notice', res.message);
                            }
                            return;
                        }

                        if (item.is_read === 0) {
                            await markNotificationRead(item.id);
                        }

                        if (actionKey === 'VIEW_SCHEDULES') {
                            router.push(APP_ROUTES.MANAGE_SCHEDULES);
                        } else if (actionKey === 'LOG_SALARY') {
                            const salaryTitle = String(meta?.prefilledTitle || 'Salary');
                            router.push({
                                pathname: APP_ROUTES.ADD_TRANSACTION,
                                params: {
                                    prefilledType: 'INCOME',
                                    prefilledTitle: salaryTitle,
                                    title: salaryTitle,
                                    type: 'INCOME',
                                },
                            });
                        } else if (actionKey === 'VIEW_BUDGETS') {
                            router.push(APP_ROUTES.MANAGE_BUDGETS);
                        } else if (actionKey === 'OPEN_GROUP') {
                            router.push({
                                pathname: APP_ROUTES.GROUPS,
                                params: {
                                    openGroupId: String(meta?.groupId ?? ''),
                                    openTab: 'balances',
                                },
                            });
                        } else if (actionKey === 'NOTIF_SETTINGS') {
                            router.push(APP_ROUTES.NOTIFICATION_SETTINGS);
                        }
                        await loadActivity(false);
                    } catch (err: any) {
                        if (isMounted.current) {
                            Alert.alert('Action Failed', err?.message || 'Unable to complete action right now.');
                        }
                    }
                },
                { busyMessage: 'Action already in progress...' }
            );
        },
        [loadActivity, router, runNotifForKey]
    );

    const getNotificationActions = useCallback(
        (item: ActivityLog): {
            key: 'PAY_NOW' | 'SNOOZE_1H' | 'SKIP_PAYMENT' | 'VIEW_SCHEDULES' | 'LOG_SALARY' | 'VIEW_BUDGETS' | 'OPEN_GROUP' | 'NOTIF_SETTINGS';
            label: string;
            icon: keyof typeof MaterialCommunityIcons.glyphMap;
            primary?: boolean;
        }[] => {
            const act = item.action.toUpperCase();
            const meta = safeParseMetadata(item.metadata);
            const resolved = meta?.resolvedAction;

            if (act === 'PAYMENT_DUE' || meta?.type === 'SCHEDULED_PAYMENT') {
                if (resolved === 'PAID' || resolved === 'SKIPPED') {
                    return [
                        { key: 'VIEW_SCHEDULES', label: 'View Schedules', icon: 'calendar-check-outline', primary: true },
                    ];
                }
                return [
                    { key: 'PAY_NOW', label: 'Pay Now', icon: 'check-circle-outline', primary: true },
                    { key: 'SNOOZE_1H', label: 'Snooze 1h', icon: 'clock-outline' },
                    { key: 'SKIP_PAYMENT', label: 'Skip', icon: 'close-circle-outline' },
                ];
            }
            if (act.includes('SALARY_REMINDER_DUE') || meta?.type === 'SALARY_REMINDER') {
                return [
                    { key: 'LOG_SALARY', label: 'Log Salary', icon: 'cash-plus', primary: true },
                    { key: 'NOTIF_SETTINGS', label: 'Payday Settings', icon: 'cog-outline' },
                ];
            }
            if (act.includes('BUDGET_WARNING') || act.includes('BUDGET_EXCEEDED') || meta?.type === 'BUDGET_ALERT') {
                return [
                    { key: 'VIEW_BUDGETS', label: 'View Budgets', icon: 'chart-pie', primary: true },
                ];
            }
            if (act.includes('SETTLEMENT') || act.includes('GROUP') || meta?.type === 'OPEN_GROUP_SETTLEMENT') {
                return [
                    { key: 'OPEN_GROUP', label: 'Open Group', icon: 'account-group-outline', primary: true },
                ];
            }
            return [
                { key: 'NOTIF_SETTINGS', label: 'Notification Settings', icon: 'bell-cog-outline' },
            ];
        },
        []
    );

    const filterTabs: { id: ActivityFilterTab; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }[] = [
        { id: 'ALL', label: 'All', icon: 'format-list-bulleted' },
        { id: 'BALANCE', label: 'Balances', icon: 'scale-balance' },
        { id: 'ACCOUNT', label: 'Accounts', icon: 'bank-outline' },
        { id: 'SCHEDULE_SECURITY', label: 'Schedules & Security', icon: 'shield-outline' },
    ];

    const notifTabs: { id: NotifFilterTab; label: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }[] = [
        { id: 'ALL', label: 'All Alerts', icon: 'bell-outline' },
        { id: 'UNREAD', label: `Unread (${unreadCount})`, icon: 'circle-medium' },
        { id: 'PAYMENTS', label: 'Bills & Payday', icon: 'calendar-clock-outline' },
        { id: 'ALERTS', label: 'Budgets & Groups', icon: 'alert-circle-outline' },
    ];

    const tz = getCachedTimezone();
    const canClearCurrentTab = primaryTab === 'NOTIFICATIONS' ? notificationLogs.length > 0 : activityLogsOnly.length > 0;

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
                {/* Primary Top 2-Tab Switcher: Activity | Notifications (with unread red dot) */}
                <View style={styles.primaryTabBar}>
                    <TouchableOpacity
                        testID="activity-tab-btn"
                        activeOpacity={0.8}
                        onPress={() => {
                            setPrimaryTab('ACTIVITY');
                            setVisibleLimit(60);
                        }}
                        style={[
                            styles.primaryTabPill,
                            primaryTab === 'ACTIVITY' && {
                                backgroundColor: colors.primary,
                                borderColor: colors.primary,
                            },
                        ]}
                    >
                        <MaterialCommunityIcons
                            name="history"
                            size={15}
                            color={primaryTab === 'ACTIVITY' ? '#ffffff' : colors.textSecondary}
                        />
                        <Text
                            style={[
                                styles.primaryTabText,
                                primaryTab === 'ACTIVITY' && { color: '#ffffff', fontWeight: '800' },
                            ]}
                        >
                            Activity
                        </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        testID="notifications-tab-btn"
                        activeOpacity={0.8}
                        onPress={() => setPrimaryTab('NOTIFICATIONS')}
                        style={[
                            styles.primaryTabPill,
                            primaryTab === 'NOTIFICATIONS' && {
                                backgroundColor: colors.primary,
                                borderColor: colors.primary,
                            },
                        ]}
                    >
                        <MaterialCommunityIcons
                            name={unreadCount > 0 ? 'bell-ring-outline' : 'bell-outline'}
                            size={15}
                            color={primaryTab === 'NOTIFICATIONS' ? '#ffffff' : colors.textSecondary}
                        />
                        <Text
                            style={[
                                styles.primaryTabText,
                                primaryTab === 'NOTIFICATIONS' && { color: '#ffffff', fontWeight: '800' },
                            ]}
                        >
                            Notifications
                        </Text>
                        {unreadCount > 0 && (
                            <View testID="notifications-red-dot" style={styles.tabUnreadBadge}>
                                <View style={styles.tabRedDot} />
                                <Text style={styles.tabUnreadCountText}>
                                    {unreadCount > 99 ? '99+' : unreadCount}
                                </Text>
                            </View>
                        )}
                    </TouchableOpacity>
                </View>

                {/* Search Bar + Compact Clear */}
                <View style={styles.searchRow}>
                    <View style={styles.searchBox}>
                        <MaterialCommunityIcons name="magnify" size={15} color={colors.textMuted} />
                        <TextInput
                            key={searchKey}
                            style={styles.searchInput}
                            placeholder={primaryTab === 'NOTIFICATIONS' ? 'Search notifications...' : 'Search activity...'}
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
                        testID={primaryTab === 'NOTIFICATIONS' ? 'notif-clear-all' : 'activity-clear-btn'}
                        style={[
                            styles.clearBtn,
                            {
                                backgroundColor: canClearCurrentTab
                                    ? (isDark ? 'rgba(239,68,68,0.14)' : '#fef2f2')
                                    : colors.surfaceVariant,
                                borderColor: canClearCurrentTab
                                    ? (isDark ? 'rgba(239,68,68,0.35)' : '#fecaca')
                                    : colors.border,
                                opacity: canClearCurrentTab && !isClearingOrMarkingAll ? 1 : 0.6,
                            },
                        ]}
                        onPress={handleClearPrompt}
                        activeOpacity={isClearingOrMarkingAll ? 1 : 0.75}
                        accessibilityState={{ busy: isClearingOrMarkingAll }}
                    >
                        {isClearingOrMarkingAll ? (
                            <ActivityIndicator size={12} color={colors.error} />
                        ) : (
                            <MaterialCommunityIcons
                                name="broom"
                                size={13}
                                color={canClearCurrentTab ? colors.error : colors.textSecondary}
                            />
                        )}
                        <Text
                            style={[
                                styles.clearBtnText,
                                { color: canClearCurrentTab ? colors.error : colors.textSecondary },
                            ]}
                        >
                            {isClearingOrMarkingAll ? 'Clearing...' : 'Clear'}
                        </Text>
                    </TouchableOpacity>
                </View>

                {primaryTab === 'NOTIFICATIONS' ? (
                    <>
                        {/* Notification Sub-Filter Pills + Mark All Read Bar */}
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.filterPillsRow}
                        >
                            {notifTabs.map((tab) => {
                                const active = notifFilterTab === tab.id;
                                return (
                                    <TouchableOpacity
                                        key={tab.id}
                                        onPress={() => setNotifFilterTab(tab.id)}
                                        style={[
                                            styles.filterPill,
                                            active && { backgroundColor: colors.primary, borderColor: colors.primary },
                                        ]}
                                        activeOpacity={0.75}
                                    >
                                        <MaterialCommunityIcons
                                            name={tab.icon}
                                            size={12}
                                            color={active ? '#ffffff' : (tab.id === 'UNREAD' && unreadCount > 0 ? '#ef4444' : colors.textSecondary)}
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

                        <View style={styles.notifSummaryBar}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                <View
                                    style={[
                                        styles.statusDotSmall,
                                        { backgroundColor: unreadCount > 0 ? '#ef4444' : colors.success },
                                    ]}
                                />
                                <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.textSecondary }}>
                                    {unreadCount > 0
                                        ? `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}`
                                        : 'All caught up'}
                                </Text>
                            </View>

                            {unreadCount > 0 && (
                                <TouchableOpacity
                                    testID="notif-mark-all-read"
                                    style={[styles.markAllReadBtn, isClearingOrMarkingAll && { opacity: 0.65 }]}
                                    onPress={handleMarkAllRead}
                                    activeOpacity={isClearingOrMarkingAll ? 1 : 0.75}
                                    accessibilityState={{ busy: isClearingOrMarkingAll }}
                                >
                                    {isClearingOrMarkingAll ? (
                                        <ActivityIndicator size={12} color={colors.primary} />
                                    ) : (
                                        <MaterialCommunityIcons name="check-all" size={14} color={colors.primary} />
                                    )}
                                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>
                                        {isClearingOrMarkingAll ? 'Updating...' : 'Mark All Read'}
                                    </Text>
                                </TouchableOpacity>
                            )}
                        </View>

                        {isLoading ? (
                            <View style={{ paddingVertical: 36, alignItems: 'center' }}>
                                <ActivityIndicator size="small" color={colors.primary} />
                                <Text style={{ marginTop: 8, color: colors.textSecondary, fontSize: 11.5 }}>
                                    Loading notifications...
                                </Text>
                            </View>
                        ) : filteredNotifications.length === 0 ? (
                            <View style={styles.emptyCard}>
                                <GlassSheenOverlay borderRadius={14} variant="subtle" />
                                <Card.Content style={{ alignItems: 'center', paddingVertical: 24 }}>
                                    <MaterialCommunityIcons name="bell-sleep-outline" size={30} color={colors.textMuted} />
                                    <Text style={styles.emptyTitle}>No Notifications</Text>
                                    <Text style={{ fontSize: 11, color: colors.textMuted, textAlign: 'center', marginTop: 4 }}>
                                        Payment reminders, payday alerts, budget warnings, and group settlements will appear here.
                                    </Text>
                                    {(notifFilterTab !== 'ALL' || searchQuery.length > 0) ? (
                                        <Button
                                            mode="outlined"
                                            compact
                                            style={{ marginTop: 10, borderRadius: 8 }}
                                            labelStyle={{ fontSize: 11 }}
                                            onPress={() => {
                                                setNotifFilterTab('ALL');
                                                setSearchQuery('');
                                                setSearchKey((k) => k + 1);
                                            }}
                                        >
                                            Show All Notifications
                                        </Button>
                                    ) : (
                                        <Button
                                            mode="contained-tonal"
                                            icon="bell-cog-outline"
                                            compact
                                            style={{ marginTop: 12, borderRadius: 8 }}
                                            labelStyle={{ fontSize: 11 }}
                                            onPress={() => router.push(APP_ROUTES.NOTIFICATION_SETTINGS)}
                                        >
                                            Notification Settings
                                        </Button>
                                    )}
                                </Card.Content>
                            </View>
                        ) : (
                            <View style={{ gap: 10 }}>
                                {filteredNotifications.slice(0, visibleNotifLimit).map((item) => {
                                    const visual = getVisualForLog(item);
                                    const isUnread = item.is_read === 0;
                                    const meta = safeParseMetadata(item.metadata);
                                    const actions = getNotificationActions(item);
                                    const timeText = getUserLocalTimeDetails(tz, parseTxDate(item.created_at)).localTime12h;
                                    const dateLabel = getTxDateSeparatorLabel(item.created_at);
                                    const isBusy = isNotifBusy(item.id);

                                    return (
                                        <View
                                            key={item.id}
                                            style={[
                                                styles.notifCard,
                                                isUnread && {
                                                    borderColor: isDark ? 'rgba(239, 68, 68, 0.45)' : '#fca5a5',
                                                    backgroundColor: isDark ? '#21151d' : '#fff8f8',
                                                },
                                            ]}
                                        >
                                            <GlassSheenOverlay borderRadius={14} variant="subtle" />
                                            <Card.Content style={{ padding: 12 }}>
                                                <TouchableOpacity
                                                    activeOpacity={0.75}
                                                    onPress={() => {
                                                        if (isUnread) {
                                                            handleMarkSingleRead(item.id);
                                                        }
                                                        setSelectedLog(item);
                                                    }}
                                                    style={styles.notifHeaderRow}
                                                >
                                                    <View style={[styles.notifIconCircle, { backgroundColor: visual.bg }]}>
                                                        <MaterialCommunityIcons name={visual.icon} size={18} color={visual.color} />
                                                    </View>

                                                    <View style={{ flex: 1 }}>
                                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                            {isUnread && (
                                                                <View
                                                                    testID={`notif-unread-dot-${item.id}`}
                                                                    style={styles.cardUnreadDot}
                                                                />
                                                            )}
                                                            <Text
                                                                style={[
                                                                    styles.notifTitle,
                                                                    isUnread && { fontWeight: '800' },
                                                                ]}
                                                                numberOfLines={2}
                                                            >
                                                                {item.title}
                                                            </Text>
                                                        </View>
                                                        <Text style={styles.notifMetaText}>
                                                            {dateLabel} • {timeText}
                                                            {item.source ? ` • ${item.source}` : ''}
                                                        </Text>
                                                    </View>

                                                    <TouchableOpacity
                                                        testID={`notif-clear-${item.id}`}
                                                        onPress={() => handleDismissSingle(item.id)}
                                                        style={[styles.singleClearIconBtn, isBusy && { opacity: 0.5 }]}
                                                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                                    >
                                                        {isBusy ? (
                                                            <ActivityIndicator size={12} color={colors.textMuted} />
                                                        ) : (
                                                            <MaterialCommunityIcons name="close" size={16} color={colors.textMuted} />
                                                        )}
                                                    </TouchableOpacity>
                                                </TouchableOpacity>

                                                {item.details ? (
                                                    <Text style={styles.notifDetailsText}>{item.details}</Text>
                                                ) : null}

                                                {meta?.resolvedAction ? (
                                                    <View style={styles.resolvedBadge}>
                                                        <MaterialCommunityIcons name="check-decagram-outline" size={13} color={colors.success} />
                                                        <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.success }}>
                                                            {meta.resolvedAction === 'PAID'
                                                                ? 'Marked as Paid'
                                                                : meta.resolvedAction === 'SKIPPED'
                                                                ? 'Skipped'
                                                                : meta.resolvedAction === 'SNOOZED_1H'
                                                                ? 'Snoozed for 1 hour'
                                                                : String(meta.resolvedAction)}
                                                        </Text>
                                                    </View>
                                                ) : null}

                                                <View style={styles.notifActionsRow}>
                                                    {actions.map((act) => (
                                                        <TouchableOpacity
                                                            key={act.key}
                                                            testID={act.primary ? `notif-action-primary-${item.id}` : `notif-action-${act.key}-${item.id}`}
                                                            activeOpacity={isBusy ? 1 : 0.75}
                                                            accessibilityState={{ busy: isBusy }}
                                                            onPress={() => handleNotificationAction(item, act.key)}
                                                            style={[
                                                                styles.notifActionBtn,
                                                                act.primary
                                                                    ? { backgroundColor: colors.primary, borderColor: colors.primary }
                                                                    : { backgroundColor: colors.surfaceVariant, borderColor: colors.border },
                                                                isBusy && { opacity: 0.6 },
                                                            ]}
                                                        >
                                                            {isBusy && act.primary ? (
                                                                <ActivityIndicator size={12} color="#ffffff" />
                                                            ) : (
                                                                <MaterialCommunityIcons
                                                                    name={act.icon}
                                                                    size={13}
                                                                    color={act.primary ? '#ffffff' : colors.text}
                                                                />
                                                            )}
                                                            <Text
                                                                style={[
                                                                    styles.notifActionBtnText,
                                                                    { color: act.primary ? '#ffffff' : colors.text },
                                                                ]}
                                                            >
                                                                {act.label}
                                                            </Text>
                                                        </TouchableOpacity>
                                                    ))}

                                                    {isUnread && (
                                                        <TouchableOpacity
                                                            testID={`notif-mark-read-${item.id}`}
                                                            activeOpacity={isBusy ? 1 : 0.75}
                                                            accessibilityState={{ busy: isBusy }}
                                                            onPress={() => handleMarkSingleRead(item.id)}
                                                            style={[
                                                                styles.notifActionBtn,
                                                                { backgroundColor: colors.surfaceVariant, borderColor: colors.border },
                                                                isBusy && { opacity: 0.6 },
                                                            ]}
                                                        >
                                                            <MaterialCommunityIcons name="check" size={13} color={colors.success} />
                                                            <Text style={[styles.notifActionBtnText, { color: colors.success }]}>
                                                                Mark Read
                                                            </Text>
                                                        </TouchableOpacity>
                                                    )}

                                                    <TouchableOpacity
                                                        testID={`notif-clear-btn-${item.id}`}
                                                        activeOpacity={isBusy ? 1 : 0.75}
                                                        accessibilityState={{ busy: isBusy }}
                                                        onPress={() => handleDismissSingle(item.id)}
                                                        style={[
                                                            styles.notifActionBtn,
                                                            {
                                                                backgroundColor: isDark ? 'rgba(239,68,68,0.12)' : '#fef2f2',
                                                                borderColor: isDark ? 'rgba(239,68,68,0.3)' : '#fecaca',
                                                            },
                                                            isBusy && { opacity: 0.6 },
                                                        ]}
                                                    >
                                                        <MaterialCommunityIcons name="trash-can-outline" size={13} color={colors.error} />
                                                        <Text style={[styles.notifActionBtnText, { color: colors.error }]}>
                                                            Clear
                                                        </Text>
                                                    </TouchableOpacity>
                                                </View>
                                            </Card.Content>
                                        </View>
                                    );
                                })}
                                {filteredNotifications.length > visibleNotifLimit && (
                                    <TouchableOpacity
                                        style={styles.showMoreBtn}
                                        onPress={() => setVisibleNotifLimit((prev) => prev + 50)}
                                        activeOpacity={0.75}
                                    >
                                        <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 11.5 }}>
                                            Show More ({filteredNotifications.length - visibleNotifLimit} remaining)
                                        </Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        )}
                    </>
                ) : (
                    <>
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
                            <View style={styles.emptyCard}>
                                <GlassSheenOverlay borderRadius={14} variant="subtle" />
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
                            </View>
                        ) : (
                            <View style={styles.listCard}>
                                <GlassSheenOverlay borderRadius={14} variant="subtle" />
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
                            </View>
                        )}
                    </>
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
                    <GlassSheenOverlay borderRadius={18} />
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

                            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                                {selectedLog.category === 'NOTIFICATION' && (
                                    <Button
                                        mode="outlined"
                                        compact
                                        icon="trash-can-outline"
                                        textColor={colors.error}
                                        labelStyle={{ fontSize: 12 }}
                                        style={{ flex: 1, borderRadius: 8, borderColor: colors.error }}
                                        onPress={async () => {
                                            const targetId = selectedLog.id;
                                            setSelectedLog(null);
                                            await handleDismissSingle(targetId);
                                        }}
                                    >
                                        Clear
                                    </Button>
                                )}
                                <Button
                                    mode="contained"
                                    compact
                                    buttonColor={colors.primary}
                                    textColor={colors.onPrimary}
                                    labelStyle={{ fontSize: 12 }}
                                    style={{ flex: 1, borderRadius: 8 }}
                                    onPress={() => setSelectedLog(null)}
                                >
                                    Close
                                </Button>
                            </View>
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

const createStyles = (colors: AppColors, isDark: boolean, frostedGlass = true) =>
    StyleSheet.create({
        container: { flex: 1, backgroundColor: colors.background },
        scrollContent: { padding: 10 },

        primaryTabBar: {
            flexDirection: 'row',
            gap: 8,
            marginBottom: 10,
        },
        primaryTabPill: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingVertical: 9,
            paddingHorizontal: 12,
            borderRadius: 12,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
        },
        primaryTabText: {
            fontSize: 13,
            fontWeight: '700',
            color: colors.textSecondary,
        },
        tabUnreadBadge: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            backgroundColor: '#ef4444',
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: 999,
        },
        tabRedDot: {
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: '#ffffff',
        },
        tabUnreadCountText: {
            fontSize: 10,
            fontWeight: '800',
            color: '#ffffff',
        },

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

        notifSummaryBar: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
            paddingHorizontal: 2,
        },
        statusDotSmall: {
            width: 8,
            height: 8,
            borderRadius: 4,
        },
        markAllReadBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 10,
            paddingVertical: 5,
            borderRadius: 8,
            backgroundColor: isDark ? 'rgba(99,102,241,0.16)' : '#eef2ff',
        },
        notifCard: {
            ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 14, elevated: 'medium' }),
        },
        notifHeaderRow: {
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 10,
        },
        notifIconCircle: {
            width: 34,
            height: 34,
            borderRadius: 10,
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
        },
        cardUnreadDot: {
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: '#ef4444',
            flexShrink: 0,
        },
        notifTitle: {
            flex: 1,
            fontSize: 13,
            fontWeight: '600',
            color: colors.text,
            lineHeight: 17,
        },
        notifMetaText: {
            fontSize: 10.5,
            color: colors.textSecondary,
            marginTop: 2,
        },
        singleClearIconBtn: {
            padding: 4,
            borderRadius: 8,
        },
        notifDetailsText: {
            fontSize: 12,
            color: colors.textSecondary,
            lineHeight: 17,
            marginTop: 8,
        },
        resolvedBadge: {
            flexDirection: 'row',
            alignItems: 'center',
            alignSelf: 'flex-start',
            gap: 4,
            marginTop: 8,
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 6,
            backgroundColor: isDark ? 'rgba(16,185,129,0.15)' : '#ecfdf5',
        },
        notifActionsRow: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 8,
            marginTop: 10,
        },
        notifActionBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 5,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 8,
            borderWidth: 1,
        },
        notifActionBtnText: {
            fontSize: 11,
            fontWeight: '700',
        },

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
            marginTop: 4,
            ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 14, elevated: 'low' }),
        },
        emptyTitle: { fontSize: 12.5, fontWeight: '700', color: colors.textSecondary, marginTop: 6 },

        listCard: {
            ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 14, elevated: 'medium' }),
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
            padding: 14,
            ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 18, elevated: 'high' }),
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
