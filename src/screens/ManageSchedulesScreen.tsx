// src/screens/ManageSchedulesScreen.tsx
import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
    View,
    StyleSheet,
    Alert,
    FlatList,
    Animated,
    TouchableOpacity,
    Pressable,
} from 'react-native';
import {
    Text,
    FAB,
    ActivityIndicator,
    Divider,
    Surface,
    Portal,
    Modal,
    Button,
    IconButton,
    Badge,
} from 'react-native-paper';
import { useFocusEffect, useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { APP_ROUTES } from '../navigation/routes';
import {
    getScheduledPayments,
    deleteScheduledPayment,
    updateScheduledPayment,
    delayScheduledPayment,
    getAccounts,
} from '../database/services';
import { ScheduledPayment, Account } from '../types/database';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { SnoozePaymentModal, SnoozeTargetPayment } from '../components/SnoozePaymentModal';
import {
    cancelNotificationsForSchedule,
    syncScheduledPaymentNotifications,
} from '../services/NotificationService';
import { logActivity } from '../services/ActivityLogService';

// ─── Types ────────────────────────────────────────────────────────────────────

type TabType = 'upcoming' | 'completed';

// ─── Frequency badge helpers ───────────────────────────────────────────────────

const FREQ_LABELS: Record<string, { label: string; icon: string; color: string }> = {
    DAILY:   { label: 'Daily',   icon: 'calendar-today',     color: '#6366f1' },
    WEEKLY:  { label: 'Weekly',  icon: 'calendar-week',      color: '#0ea5e9' },
    MONTHLY: { label: 'Monthly', icon: 'calendar-month',     color: '#8b5cf6' },
    YEARLY:  { label: 'Yearly',  icon: 'calendar-star',      color: '#f59e0b' },
    ONCE:    { label: 'One-time', icon: 'calendar-check',    color: '#64748b' },
};

function getDueDateStatus(nextDueDate: string, isSnoozed?: boolean): { label: string; color: string; icon: string } {
    const now = new Date();
    const due = new Date(nextDueDate);
    const diffMs = due.getTime() - now.getTime();
    const diffMinutes = Math.round(diffMs / (1000 * 60));
    const diffHours = Math.round(diffMs / (1000 * 60 * 60));
    const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

    if (diffMs < 0) {
        return { label: 'Overdue', color: '#ef4444', icon: 'alert-circle' };
    }
    if (isSnoozed) {
        if (diffMinutes < 60) {
            return { label: `Snoozed (in ${Math.max(1, diffMinutes)}m)`, color: '#8b5cf6', icon: 'alarm-snooze' };
        }
        if (diffHours < 24) {
            return { label: `Snoozed (in ${diffHours}h)`, color: '#8b5cf6', icon: 'alarm-snooze' };
        }
        return { label: `Snoozed (${diffDays}d)`, color: '#8b5cf6', icon: 'alarm-snooze' };
    }

    if (diffMinutes <= 0) return { label: 'Due Now', color: '#f97316', icon: 'clock-alert' };
    if (diffMinutes < 60) return { label: `In ${diffMinutes}m`, color: '#f97316', icon: 'clock-alert' };
    if (diffHours < 24) return { label: `Today (${diffHours}h)`, color: '#f97316', icon: 'clock-outline' };
    if (diffDays <= 3) return { label: `In ${diffDays}d`, color: '#f59e0b', icon: 'clock-outline' };
    return { label: `In ${diffDays}d`, color: '#22c55e', icon: 'check-circle-outline' };
}

function formatNotifyTime(dateStr: string): string {
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return dateStr;

    const now = new Date();
    const diffMs = date.getTime() - now.getTime();
    const diffMinutes = Math.round(diffMs / (1000 * 60));
    const diffHours = Math.round(diffMs / (1000 * 60 * 60));

    const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const isToday = date.toDateString() === now.toDateString();

    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const isTomorrow = date.toDateString() === tomorrow.toDateString();

    let relative = '';
    if (diffMs > 0) {
        if (diffMinutes < 60) {
            relative = ` (in ${Math.max(1, diffMinutes)}m)`;
        } else if (diffHours < 24) {
            relative = ` (in ${diffHours}h)`;
        } else {
            const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
            relative = ` (in ${days}d)`;
        }
    } else {
        relative = ' (now)';
    }

    if (isToday) {
        return `Today at ${timeStr}${relative}`;
    }
    if (isTomorrow) {
        return `Tomorrow at ${timeStr}${relative}`;
    }

    const dateFormatted = date.toLocaleDateString([], { day: '2-digit', month: 'short' });
    return `${dateFormatted} at ${timeStr}${relative}`;
}

function checkIfSnoozed(pendingDueDate?: string | null): boolean {
    if (!pendingDueDate) return false;
    const dueTime = new Date(pendingDueDate).getTime();
    return !isNaN(dueTime) && dueTime > Date.now();
}

// ─── Swipeable row ────────────────────────────────────────────────────────────

const ACTION_WIDTH = 140;

interface SwipeRowProps {
    children: React.ReactNode;
    onEdit: () => void;
    onDelete: () => void;
    colors: AppColors;
}

function SwipeRow({ children, onEdit, onDelete, colors }: SwipeRowProps) {
    const translateX = useMemo(() => new Animated.Value(0), []);
    const isOpen = useRef(false);

    const open = () => {
        Animated.spring(translateX, { toValue: -ACTION_WIDTH, useNativeDriver: true, speed: 20, bounciness: 4 }).start();
        isOpen.current = true;
    };
    const close = () => {
        Animated.spring(translateX, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 4 }).start();
        isOpen.current = false;
    };

    const handlePress = () => {
        if (isOpen.current) { close(); } else { open(); }
    };

    return (
        <View style={{ overflow: 'hidden' }}>
            {/* Action buttons revealed behind */}
            <View style={[styles.swipeActions, { width: ACTION_WIDTH }]}>
                <TouchableOpacity style={[styles.swipeBtn, { backgroundColor: colors.primary }]} onPress={() => { close(); onEdit(); }}>
                    <MaterialCommunityIcons name="pencil-outline" size={20} color="#fff" />
                    <Text style={styles.swipeBtnText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.swipeBtn, { backgroundColor: '#ef4444' }]} onPress={() => { close(); onDelete(); }}>
                    <MaterialCommunityIcons name="trash-can-outline" size={20} color="#fff" />
                    <Text style={styles.swipeBtnText}>Delete</Text>
                </TouchableOpacity>
            </View>

            {/* Main content, slides left on tap */}
            <Animated.View style={{ transform: [{ translateX }] }}>
                <Pressable
                    onPress={handlePress}
                    onLongPress={handlePress}
                    android_ripple={{ color: colors.primary + '20' }}
                >
                    {children}
                </Pressable>
            </Animated.View>
        </View>
    );
}

// ─── Schedule Card (Upcoming) ──────────────────────────────────────────────────

interface ScheduleCardProps {
    item: ScheduledPayment;
    accounts: Account[];
    colors: AppColors;
    isDark: boolean;
    formatAmount: (n: number) => string;
    onEdit: () => void;
    onDelete: () => void;
    onTogglePause: () => void;
    onDelay: () => void;
}

function ScheduleCard({ item, accounts, colors, isDark, formatAmount, onEdit, onDelete, onTogglePause, onDelay }: ScheduleCardProps) {
    const effectiveDueDate = item.pending_due_date || item.next_due_date;
    const isSnoozed = checkIfSnoozed(item.pending_due_date);
    const dueStat = getDueDateStatus(effectiveDueDate, isSnoozed);
    const freq = FREQ_LABELS[item.frequency] ?? { label: item.frequency, icon: 'calendar', color: colors.primary };
    const account = accounts.find(a => a.id === item.account_id);
    const isPaused = item.is_active === 0;

    return (
        <SwipeRow onEdit={onEdit} onDelete={onDelete} colors={colors}>
            <Surface style={[styles.card, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderWidth: isDark ? 1 : 0, opacity: isPaused ? 0.65 : 1 }]} elevation={1}>
                {/* Left accent bar */}
                <View style={[styles.accentBar, { backgroundColor: item.type === 'INCOME' ? '#22c55e' : '#ef4444' }]} />

                <View style={styles.cardBody}>
                    {/* Row 1: Title + Amount */}
                    <View style={styles.rowBetween}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                            <Text style={[styles.cardTitle, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
                            {account && (
                                <View style={styles.rowInline}>
                                    <MaterialCommunityIcons
                                        name={account.type === 'BANK' ? 'bank-outline' : 'cash'}
                                        size={12}
                                        color={colors.textSecondary}
                                    />
                                    <Text style={[styles.cardSub, { color: colors.textSecondary }]}> {account.name}</Text>
                                </View>
                            )}
                        </View>
                        <Text style={[styles.cardAmount, { color: item.type === 'INCOME' ? '#22c55e' : '#ef4444' }]}>
                            {item.type === 'EXPENSE' ? '-' : '+'}{formatAmount(item.amount)}
                        </Text>
                    </View>

                    {/* Row 2: chips */}
                    <View style={[styles.rowInline, { marginTop: 10, gap: 6, flexWrap: 'wrap' }]}>
                        {/* Frequency chip */}
                        <View style={[styles.miniChip, { backgroundColor: freq.color + '22', borderColor: freq.color + '55' }]}>
                            <MaterialCommunityIcons name={freq.icon as any} size={11} color={freq.color} />
                            <Text style={[styles.miniChipText, { color: freq.color }]}>{freq.label}</Text>
                        </View>

                        {/* Due status */}
                        {!isPaused && (
                            <View style={[styles.miniChip, { backgroundColor: dueStat.color + '22', borderColor: dueStat.color + '55' }]}>
                                <MaterialCommunityIcons name={dueStat.icon as any} size={11} color={dueStat.color} />
                                <Text style={[styles.miniChipText, { color: dueStat.color }]}>{dueStat.label}</Text>
                            </View>
                        )}

                        {/* Paused badge */}
                        {isPaused && (
                            <View style={[styles.miniChip, { backgroundColor: '#64748b22', borderColor: '#64748b55' }]}>
                                <MaterialCommunityIcons name="pause-circle-outline" size={11} color="#64748b" />
                                <Text style={[styles.miniChipText, { color: '#64748b' }]}>Paused</Text>
                            </View>
                        )}

                        {/* Type chip */}
                        <View style={[styles.miniChip, { backgroundColor: (item.type === 'INCOME' ? '#22c55e' : '#ef4444') + '22', borderColor: (item.type === 'INCOME' ? '#22c55e' : '#ef4444') + '55' }]}>
                            <Text style={[styles.miniChipText, { color: item.type === 'INCOME' ? '#22c55e' : '#ef4444' }]}>
                                {item.type === 'INCOME' ? 'Income' : 'Expense'}
                            </Text>
                        </View>
                    </View>

                    {/* Row 3: next due & notification time */}
                    {!isPaused && (
                        <View style={{ marginTop: 8, gap: 2 }}>
                            <View style={[styles.rowInline, { gap: 4 }]}>
                                <MaterialCommunityIcons
                                    name="bell-ring-outline"
                                    size={13}
                                    color={isSnoozed ? '#8b5cf6' : colors.primary}
                                />
                                <Text style={[styles.cardDue, { color: colors.text, fontWeight: '700', marginTop: 0 }]}>
                                    {isSnoozed ? 'Delayed Notification: ' : 'Notifies: '}
                                    <Text style={{ fontWeight: '500', color: isSnoozed ? '#8b5cf6' : colors.textSecondary }}>
                                        {formatNotifyTime(effectiveDueDate)}
                                    </Text>
                                </Text>
                            </View>
                            {isSnoozed && (
                                <Text style={[styles.cardSub, { color: colors.textMuted, fontSize: 11, marginLeft: 17 }]}>
                                    Originally scheduled for {new Date(item.next_due_date).toLocaleDateString([], { day: '2-digit', month: 'short' })}
                                </Text>
                            )}
                        </View>
                    )}
                </View>

                {/* Actions column: Delay & Pause */}
                <View style={styles.cardActionsCol}>
                    <TouchableOpacity
                        style={styles.actionIconBtn}
                        onPress={onDelay}
                        accessibilityLabel="Delay or reschedule payment"
                    >
                        <MaterialCommunityIcons
                            name="clock-time-four-outline"
                            size={20}
                            color={isSnoozed ? '#8b5cf6' : colors.primary}
                        />
                    </TouchableOpacity>
                    <TouchableOpacity
                        style={styles.actionIconBtn}
                        onPress={onTogglePause}
                        accessibilityLabel={isPaused ? "Resume schedule" : "Pause schedule"}
                    >
                        <MaterialCommunityIcons
                            name={isPaused ? 'play-circle-outline' : 'pause-circle-outline'}
                            size={20}
                            color={colors.textSecondary}
                        />
                    </TouchableOpacity>
                </View>
            </Surface>
        </SwipeRow>
    );
}

// ─── Completed Payment Card ────────────────────────────────────────────────────

interface CompletedCardProps {
    item: ScheduledPayment;
    accounts: Account[];
    colors: AppColors;
    isDark: boolean;
    formatAmount: (n: number) => string;
    onDelete: () => void;
    onDelay?: () => void;
}

function CompletedCard({ item, accounts, colors, isDark, formatAmount, onDelete, onDelay }: CompletedCardProps) {
    const account = accounts.find(a => a.id === item.account_id);
    const freq = FREQ_LABELS[item.frequency] ?? { label: item.frequency, icon: 'calendar', color: '#64748b' };

    return (
        <Surface style={[styles.card, styles.completedCard, { backgroundColor: colors.card, borderColor: colors.cardBorder, borderWidth: isDark ? 1 : 0 }]} elevation={0}>
            <View style={[styles.accentBar, { backgroundColor: '#64748b' }]} />
            <View style={styles.cardBody}>
                <View style={styles.rowBetween}>
                    <View style={{ flex: 1, marginRight: 8 }}>
                        <Text style={[styles.cardTitle, { color: colors.textSecondary }]} numberOfLines={1}>{item.title}</Text>
                        {account && (
                            <Text style={[styles.cardSub, { color: colors.textMuted }]}>{account.name}</Text>
                        )}
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                        <Text style={[styles.cardAmount, { color: colors.textSecondary, fontSize: 14 }]}>
                            {item.type === 'EXPENSE' ? '-' : '+'}{formatAmount(item.amount)}
                        </Text>
                        <View style={[styles.miniChip, { backgroundColor: '#64748b22', borderColor: '#64748b44', marginTop: 4 }]}>
                            <MaterialCommunityIcons name="check-circle-outline" size={10} color="#64748b" />
                            <Text style={[styles.miniChipText, { color: '#64748b' }]}>Completed</Text>
                        </View>
                    </View>
                </View>
                <View style={[styles.rowInline, { marginTop: 6, gap: 6 }]}>
                    <View style={[styles.miniChip, { backgroundColor: freq.color + '22', borderColor: freq.color + '44' }]}>
                        <Text style={[styles.miniChipText, { color: freq.color }]}>{freq.label}</Text>
                    </View>
                    <Text style={[styles.cardSub, { color: colors.textMuted }]}>
                        Last: {new Date(item.next_due_date).toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })}
                    </Text>
                </View>
            </View>
            <View style={styles.cardActionsCol}>
                {onDelay && (
                    <TouchableOpacity
                        style={styles.actionIconBtn}
                        onPress={onDelay}
                        accessibilityLabel="Reschedule payment"
                    >
                        <MaterialCommunityIcons
                            name="clock-time-four-outline"
                            size={20}
                            color={colors.primary}
                        />
                    </TouchableOpacity>
                )}
                <TouchableOpacity onPress={onDelete} style={styles.actionIconBtn} accessibilityLabel="Delete schedule">
                    <MaterialCommunityIcons name="trash-can-outline" size={20} color={colors.error} />
                </TouchableOpacity>
            </View>
        </Surface>
    );
}

// ─── Empty State ──────────────────────────────────────────────────────────────

function EmptyState({ tab, colors }: { tab: TabType; colors: AppColors }) {
    return (
        <View style={styles.emptyWrap}>
            <MaterialCommunityIcons
                name={tab === 'upcoming' ? 'calendar-clock' : 'calendar-check-outline'}
                size={64}
                color={colors.textMuted}
                style={{ opacity: 0.5 }}
            />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
                {tab === 'upcoming' ? 'No Upcoming Schedules' : 'No Completed Schedules'}
            </Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                {tab === 'upcoming'
                    ? 'Tap + to add your first recurring payment or reminder.'
                    : 'Schedules marked as inactive will appear here.'}
            </Text>
        </View>
    );
}

// ─── Main Screen ──────────────────────────────────────────────────────────────

export default function ManageSchedulesScreen() {
    const router = useRouter();
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();
    const insets = useSafeAreaInsets();

    const [activeTab, setActiveTab] = useState<TabType>('upcoming');
    const [allItems, setAllItems] = useState<ScheduledPayment[]>([]);
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isProcessing, setIsProcessing] = useState(false);
    const [helpVisible, setHelpVisible] = useState(false);
    const [delayModalVisible, setDelayModalVisible] = useState(false);
    const [delayTarget, setDelayTarget] = useState<SnoozeTargetPayment | null>(null);

    // Derived lists
    const upcomingItems = useMemo(() => allItems.filter(i => i.is_active !== 0), [allItems]);
    const completedItems = useMemo(() => allItems.filter(i => i.is_active === 0), [allItems]);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadData = async () => {
                try {
                    const [data, accs] = await Promise.all([
                        getScheduledPayments(),
                        getAccounts(),
                    ]);
                    if (isActive) {
                        setAllItems(data);
                        setAccounts(accs.filter(a => a.type !== 'IOU'));
                    }
                } finally {
                    if (isActive) setIsLoading(false);
                }
            };
            loadData();
            return () => { isActive = false; };
        }, [])
    );

    const refreshData = useCallback(async () => {
        const [data, accs] = await Promise.all([getScheduledPayments(), getAccounts()]);
        setAllItems(data);
        setAccounts(accs.filter(a => a.type !== 'IOU'));
    }, []);

    const handleDelete = useCallback((id: number, title: string) => {
        Alert.alert(
            'Delete Schedule',
            `Remove "${title}"? This permanently stops this scheduled payment.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                        setIsProcessing(true);
                        try {
                            await deleteScheduledPayment(id);
                            await cancelNotificationsForSchedule(id);
                            await refreshData();
                        } catch (error: any) {
                            Alert.alert('Error', error.message || 'Failed to delete schedule.');
                        } finally {
                            setIsProcessing(false);
                        }
                    },
                },
            ]
        );
    }, [refreshData]);

    const handleEdit = useCallback((item: ScheduledPayment) => {
        router.push({
            pathname: APP_ROUTES.ADD_SCHEDULE,
            params: { scheduleId: String(item.id) },
        });
    }, [router]);

    const handleTogglePause = useCallback((item: ScheduledPayment) => {
        const newActive = item.is_active === 1 ? 0 : 1;
        const action = newActive === 0 ? 'Pause' : 'Resume';
        Alert.alert(
            `${action} Schedule`,
            `${action} "${item.title}"?`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: action,
                    onPress: async () => {
                        setIsProcessing(true);
                        try {
                            await updateScheduledPayment(
                                item.id,
                                item.amount,
                                item.type,
                                item.account_id,
                                item.title,
                                item.frequency,
                                item.next_due_date,
                                null,
                                newActive,
                                item.category_id ?? null,
                            );
                            if (newActive === 0) {
                                await cancelNotificationsForSchedule(item.id);
                            } else {
                                await syncScheduledPaymentNotifications();
                            }
                            await logActivity({
                                category: 'SCHEDULE',
                                action: newActive === 1 ? 'SCHEDULE_RESUMED' : 'SCHEDULE_PAUSED',
                                title: `${newActive === 1 ? 'Resumed' : 'Paused'} schedule "${item.title}"`,
                                details: `${item.type} (${item.frequency}) reminder`,
                                accountId: item.account_id,
                                previousValue: item.is_active === 1 ? 'ACTIVE' : 'PAUSED',
                                newValue: newActive === 1 ? 'ACTIVE' : 'PAUSED',
                                source: 'Scheduled Payments',
                            });
                            await refreshData();
                        } catch (error: any) {
                            Alert.alert('Error', error.message || `Failed to ${action.toLowerCase()} schedule.`);
                        } finally {
                            setIsProcessing(false);
                        }
                    },
                },
            ]
        );
    }, [refreshData]);

    const handleOpenDelay = useCallback((item: ScheduledPayment) => {
        setDelayTarget({
            id: item.id,
            title: item.title,
            amount: item.amount,
            dueDate: item.pending_due_date || item.next_due_date,
            scheduleId: item.id,
            accountId: item.account_id,
            categoryId: item.category_id,
            type: item.type,
        });
        setDelayModalVisible(true);
    }, []);

    const handleConfirmDelay = useCallback(async (newDate: Date) => {
        if (!delayTarget) return;
        setIsProcessing(true);
        try {
            await delayScheduledPayment(delayTarget.id, newDate.toISOString());
            await cancelNotificationsForSchedule(delayTarget.id);
            await syncScheduledPaymentNotifications();
            await refreshData();
            Alert.alert(
                'Payment Rescheduled ⏰',
                `Next due date for "${delayTarget.title}" set to ${newDate.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`
            );
        } catch (error: any) {
            Alert.alert('Error', error.message || 'Failed to delay schedule.');
        } finally {
            setIsProcessing(false);
        }
    }, [delayTarget, refreshData]);

    if (isLoading) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }]}>
                <ActivityIndicator size="large" color={colors.primary} />
            </View>
        );
    }

    const displayList = activeTab === 'upcoming' ? upcomingItems : completedItems;

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>

            {/* ── Tabs ── */}
            <View style={[styles.tabBar, { backgroundColor: colors.card, borderBottomColor: colors.divider }]}>
                {(['upcoming', 'completed'] as TabType[]).map(tab => (
                    <Pressable
                        key={tab}
                        style={[styles.tabItem, activeTab === tab && { borderBottomColor: colors.primary, borderBottomWidth: 2 }]}
                        onPress={() => setActiveTab(tab)}
                    >
                        <Text style={[styles.tabText, { color: activeTab === tab ? colors.primary : colors.textSecondary }]}>
                            {tab === 'upcoming' ? 'Upcoming' : 'Completed'}
                        </Text>
                        {tab === 'upcoming' && upcomingItems.length > 0 && (
                            <Badge style={[styles.tabBadge, { backgroundColor: colors.primary }]}>{upcomingItems.length}</Badge>
                        )}
                        {tab === 'completed' && completedItems.length > 0 && (
                            <Badge style={[styles.tabBadge, { backgroundColor: '#64748b' }]}>{completedItems.length}</Badge>
                        )}
                    </Pressable>
                ))}
                <IconButton
                    icon="information-outline"
                    size={20}
                    iconColor={colors.textSecondary}
                    onPress={() => setHelpVisible(true)}
                    style={{ marginLeft: 'auto', marginRight: 0 }}
                />
            </View>

            {/* ── List ── */}
            <FlatList
                data={displayList}
                keyExtractor={item => String(item.id)}
                contentContainerStyle={{
                    paddingHorizontal: 16,
                    paddingTop: 12,
                    paddingBottom: Math.max(insets.bottom, 16) + 96,
                    flexGrow: 1,
                }}
                showsVerticalScrollIndicator={false}
                ListEmptyComponent={<EmptyState tab={activeTab} colors={colors} />}
                ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
                renderItem={({ item }) =>
                    activeTab === 'upcoming' ? (
                        <ScheduleCard
                            item={item}
                            accounts={accounts}
                            colors={colors}
                            isDark={isDark}
                            formatAmount={formatAmount}
                            onEdit={() => handleEdit(item)}
                            onDelete={() => handleDelete(item.id, item.title)}
                            onTogglePause={() => handleTogglePause(item)}
                            onDelay={() => handleOpenDelay(item)}
                        />
                    ) : (
                        <CompletedCard
                            item={item}
                            accounts={accounts}
                            colors={colors}
                            isDark={isDark}
                            formatAmount={formatAmount}
                            onDelete={() => handleDelete(item.id, item.title)}
                            onDelay={() => handleOpenDelay(item)}
                        />
                    )
                }
            />

            {/* ── Processing overlay ── */}
            {isProcessing && (
                <View style={styles.processingOverlay}>
                    <ActivityIndicator color={colors.primary} />
                </View>
            )}

            {/* ── FAB ── */}
            <FAB
                icon="plus"
                color={colors.fabIcon}
                style={[styles.fab, { bottom: Math.max(insets.bottom, 16) + 8, backgroundColor: colors.fabBg }]}
                onPress={() => router.push(APP_ROUTES.ADD_SCHEDULE)}
                label="New Schedule"
            />

            {/* ── Help Modal ── */}
            <Portal>
                <Modal
                    visible={helpVisible}
                    onDismiss={() => setHelpVisible(false)}
                    contentContainerStyle={[styles.helpModal, { backgroundColor: colors.card }]}
                >
                    <Text style={[styles.helpTitle, { color: colors.text }]}>How Schedules Work</Text>
                    <Divider style={{ marginVertical: 10, backgroundColor: colors.divider }} />
                    {[
                        { icon: 'calendar-clock', title: 'Upcoming', desc: 'Active recurring payments. Swipe left or tap to edit/delete. Tap the pause icon to suspend without deleting.' },
                        { icon: 'calendar-check-outline', title: 'Completed', desc: 'One-time or manually paused schedules. You can delete them from here.' },
                        { icon: 'bell-ring-outline', title: 'Notifications', desc: 'You\'ll receive a notification before each due payment.' },
                    ].map(tip => (
                        <View key={tip.icon} style={styles.helpRow}>
                            <MaterialCommunityIcons name={tip.icon as any} size={22} color={colors.primary} />
                            <View style={{ flex: 1, marginLeft: 12 }}>
                                <Text style={[styles.helpRowTitle, { color: colors.text }]}>{tip.title}</Text>
                                <Text style={[styles.helpRowDesc, { color: colors.textSecondary }]}>{tip.desc}</Text>
                            </View>
                        </View>
                    ))}
                    <Button mode="contained" onPress={() => setHelpVisible(false)} style={{ marginTop: 16 }} buttonColor={colors.primary} textColor={colors.onPrimary}>
                        Got it
                    </Button>
                </Modal>
            </Portal>

            {/* ── Snooze / Delay Modal ── */}
            <SnoozePaymentModal
                visible={delayModalVisible}
                onClose={() => setDelayModalVisible(false)}
                target={delayTarget}
                onConfirmDelay={handleConfirmDelay}
                mode="schedule"
            />
        </View>
    );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
    container: { flex: 1 },

    // Tabs
    tabBar: {
        flexDirection: 'row',
        alignItems: 'center',
        borderBottomWidth: 1,
        paddingHorizontal: 8,
    },
    tabItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        gap: 6,
    },
    tabText: { fontSize: 15, fontWeight: '600' },
    tabBadge: { fontSize: 10, minWidth: 18, height: 18, lineHeight: 18 },

    // Cards
    card: {
        borderRadius: 14,
        flexDirection: 'row',
        alignItems: 'center',
        overflow: 'hidden',
    },
    completedCard: { opacity: 0.75 },
    accentBar: { width: 4, alignSelf: 'stretch', borderTopLeftRadius: 14, borderBottomLeftRadius: 14 },
    cardBody: { flex: 1, padding: 12 },
    cardTitle: { fontSize: 15, fontWeight: '700', marginBottom: 2 },
    cardSub: { fontSize: 12 },
    cardAmount: { fontSize: 16, fontWeight: '800' },
    cardDue: { fontSize: 11, marginTop: 6 },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
    rowInline: { flexDirection: 'row', alignItems: 'center' },

    // Mini chip
    miniChip: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 7,
        paddingVertical: 3,
        borderRadius: 20,
        borderWidth: 1,
        gap: 3,
    },
    miniChipText: { fontSize: 10, fontWeight: '700', letterSpacing: 0.2 },

    // Pause button
    pauseBtn: { padding: 12, alignSelf: 'center' },
    cardActionsCol: {
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        paddingRight: 8,
        gap: 6,
        alignSelf: 'center',
    },
    actionIconBtn: {
        padding: 6,
        borderRadius: 8,
    },

    // Swipe actions
    swipeActions: {
        position: 'absolute',
        right: 0,
        top: 0,
        bottom: 0,
        flexDirection: 'row',
        borderRadius: 14,
        overflow: 'hidden',
    },
    swipeBtn: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        gap: 3,
    },
    swipeBtnText: { color: '#fff', fontSize: 11, fontWeight: '700' },

    // Empty
    emptyWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 80, gap: 12 },
    emptyTitle: { fontSize: 18, fontWeight: '700', textAlign: 'center' },
    emptySub: { fontSize: 14, textAlign: 'center', lineHeight: 20, paddingHorizontal: 32 },

    // Processing overlay
    processingOverlay: {
        ...StyleSheet.absoluteFill,
        backgroundColor: '#00000033',
        justifyContent: 'center',
        alignItems: 'center',
    },

    // FAB
    fab: { position: 'absolute', margin: 16, right: 0 },

    // Help modal
    helpModal: {
        margin: 24,
        borderRadius: 18,
        padding: 20,
    },
    helpTitle: { fontSize: 18, fontWeight: '800' },
    helpRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 14 },
    helpRowTitle: { fontSize: 14, fontWeight: '700' },
    helpRowDesc: { fontSize: 12, lineHeight: 18, marginTop: 2 },
});
