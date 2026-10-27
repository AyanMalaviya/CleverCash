// src/screens/RecycleBinScreen.tsx
import React, { useState, useCallback } from 'react';
import {
    View,
    StyleSheet,
    FlatList,
    Alert,
    TouchableOpacity,
    RefreshControl,
    Platform,
    StatusBar,
} from 'react-native';
import {
    Text,
    Surface,
    IconButton,
    Button,
    ActivityIndicator,
    Badge,
} from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import {
    getRecycleBinItems,
    restoreRecycleBinItem,
    permanentlyDeleteRecycleBinItem,
    emptyRecycleBin,
} from '../database/services';
import { RecycleBinItem } from '../types/database';

function getDaysRemaining(deletedAt: string): { days: number; text: string; color: string; isUrgent: boolean } {
    const deletedTime = new Date(deletedAt).getTime();
    if (isNaN(deletedTime)) return { days: 7, text: '7 days left', color: '#22c55e', isUrgent: false };

    const elapsedMs = Date.now() - deletedTime;
    const elapsedDays = Math.floor(elapsedMs / (1000 * 60 * 60 * 24));
    const remainingDays = Math.max(0, 7 - elapsedDays);

    if (remainingDays === 0) {
        return { days: 0, text: 'Expires today', color: '#ef4444', isUrgent: true };
    }
    if (remainingDays === 1) {
        return { days: 1, text: '1 day left', color: '#f97316', isUrgent: true };
    }
    if (remainingDays <= 3) {
        return { days: remainingDays, text: `${remainingDays} days left`, color: '#f59e0b', isUrgent: false };
    }
    return { days: remainingDays, text: `${remainingDays} days left`, color: '#22c55e', isUrgent: false };
}

function formatDeletedTime(deletedAt: string): string {
    const date = new Date(deletedAt);
    if (isNaN(date.getTime())) return '';
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();

    const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (isToday) return `Deleted today at ${timeStr}`;

    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) {
        return `Deleted yesterday at ${timeStr}`;
    }

    return `Deleted on ${date.toLocaleDateString([], { day: '2-digit', month: 'short' })} at ${timeStr}`;
}

export default function RecycleBinScreen({ navigation }: any) {
    const insets = useSafeAreaInsets();
    const { colors, isDark } = useAppTheme();
    const { formatAmount } = useCurrency();

    const [items, setItems] = useState<RecycleBinItem[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [actionInProgress, setActionInProgress] = useState<number | 'all' | null>(null);

    const loadData = useCallback(async () => {
        try {
            const data = await getRecycleBinItems();
            setItems(data);
        } catch (error) {
            console.warn('[RecycleBinScreen] Load error:', error);
        } finally {
            setIsLoading(false);
            setIsRefreshing(false);
        }
    }, []);

    useFocusEffect(
        useCallback(() => {
            loadData();
        }, [loadData])
    );

    const handleRefresh = useCallback(() => {
        setIsRefreshing(true);
        loadData();
    }, [loadData]);

    const handleRestore = useCallback((item: RecycleBinItem) => {
        Alert.alert(
            'Restore Transaction',
            `Restore "${item.title}" (${formatAmount(item.amount)}) back to your ledger?\n\nYour account balance will be updated automatically.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Restore',
                    onPress: async () => {
                        setActionInProgress(item.id);
                        try {
                            await restoreRecycleBinItem(item.id);
                            await loadData();
                            Alert.alert('Restored ✅', `"${item.title}" was restored to your ledger.`);
                        } catch (e: any) {
                            Alert.alert('Restore Failed', e.message || 'Could not restore this item.');
                        } finally {
                            setActionInProgress(null);
                        }
                    },
                },
            ]
        );
    }, [formatAmount, loadData]);

    const handlePermanentDelete = useCallback((item: RecycleBinItem) => {
        Alert.alert(
            'Delete Permanently',
            `Permanently erase "${item.title}" from the Recycle Bin?\n\nThis cannot be undone.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete Permanently',
                    style: 'destructive',
                    onPress: async () => {
                        setActionInProgress(item.id);
                        try {
                            await permanentlyDeleteRecycleBinItem(item.id);
                            await loadData();
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Failed to delete permanently.');
                        } finally {
                            setActionInProgress(null);
                        }
                    },
                },
            ]
        );
    }, [loadData]);

    const handleEmptyBin = useCallback(() => {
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
                        setActionInProgress('all');
                        try {
                            await emptyRecycleBin();
                            await loadData();
                            Alert.alert('Recycle Bin Cleared', 'All binned items have been permanently deleted.');
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Failed to empty recycle bin.');
                        } finally {
                            setActionInProgress(null);
                        }
                    },
                },
            ]
        );
    }, [items.length, loadData]);

    const topInset = Platform.OS === 'android' ? Math.max(insets.top, StatusBar.currentHeight || 0) : insets.top;

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            {/* ── Header ── */}
            <View style={[styles.header, { paddingTop: Math.max(topInset, 12), backgroundColor: colors.card, borderBottomColor: colors.border }]}>
                <IconButton
                    icon="arrow-left"
                    size={22}
                    iconColor={colors.text}
                    onPress={() => navigation.goBack()}
                />
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MaterialCommunityIcons name="delete-restore" size={22} color={colors.primary} />
                    <Text style={[styles.headerTitle, { color: colors.text }]}>Recycle Bin</Text>
                    {items.length > 0 && (
                        <Badge style={[styles.countBadge, { backgroundColor: colors.primary }]}>{items.length}</Badge>
                    )}
                </View>
                {items.length > 0 && (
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

            {/* ── 7-Day Policy Banner ── */}
            <View style={[styles.banner, { backgroundColor: isDark ? '#1e1b4b' : '#eff6ff', borderColor: isDark ? '#312e81' : '#bfdbfe' }]}>
                <MaterialCommunityIcons name="clock-outline" size={18} color={isDark ? '#a5b4fc' : '#2563eb'} style={{ marginTop: 2 }} />
                <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={[styles.bannerTitle, { color: isDark ? '#e0e7ff' : '#1e40af' }]}>
                        7-Day Retention Safety Net
                    </Text>
                    <Text style={[styles.bannerText, { color: isDark ? '#c7d2fe' : '#3b82f6' }]}>
                        Deleted transactions are preserved here for 7 days before permanent cleanup. Restore anytime with ledger balance re-applied, or delete permanently on point.
                    </Text>
                </View>
            </View>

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
                        When you delete transactions or transfers, they will be safely kept here for 7 days before permanent removal.
                    </Text>
                </View>
            ) : (
                <FlatList
                    data={items}
                    keyExtractor={(item) => String(item.id)}
                    contentContainerStyle={{
                        paddingHorizontal: 14,
                        paddingTop: 12,
                        paddingBottom: Math.max(insets.bottom, 16) + 32,
                        gap: 10,
                    }}
                    refreshControl={
                        <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} colors={[colors.primary]} />
                    }
                    renderItem={({ item }) => {
                        const daysInfo = getDaysRemaining(item.deleted_at);
                        const isProcessing = actionInProgress === item.id || actionInProgress === 'all';
                        const isIncome = item.type === 'INCOME';
                        const isTransfer = item.type === 'TRANSFER';
                        const accentColor = isIncome ? '#22c55e' : isTransfer ? '#0ea5e9' : '#ef4444';

                        return (
                            <Surface
                                style={[
                                    styles.itemCard,
                                    {
                                        backgroundColor: colors.card,
                                        borderColor: isDark ? colors.border : '#e2e8f0',
                                        opacity: isProcessing ? 0.6 : 1,
                                    },
                                ]}
                                elevation={1}
                            >
                                {/* Left accent indicator */}
                                <View style={[styles.accentBar, { backgroundColor: accentColor }]} />

                                <View style={styles.cardContent}>
                                    {/* Row 1: Title + Amount */}
                                    <View style={styles.rowBetween}>
                                        <View style={{ flex: 1, marginRight: 10 }}>
                                            <Text style={[styles.itemTitle, { color: colors.text }]} numberOfLines={1}>
                                                {item.title}
                                            </Text>
                                            <View style={[styles.rowInline, { gap: 6, marginTop: 3 }]}>
                                                {item.account_name && (
                                                    <View style={styles.rowInline}>
                                                        <MaterialCommunityIcons name="bank-outline" size={11} color={colors.textSecondary} />
                                                        <Text style={[styles.itemSub, { color: colors.textSecondary }]}> {item.account_name}</Text>
                                                    </View>
                                                )}
                                                {item.category_name && (
                                                    <View style={styles.rowInline}>
                                                        <Text style={[styles.itemSub, { color: colors.textMuted }]}>•</Text>
                                                        <Text style={[styles.itemSub, { color: colors.textSecondary }]}> {item.category_name}</Text>
                                                    </View>
                                                )}
                                            </View>
                                        </View>
                                        <Text style={[styles.itemAmount, { color: accentColor }]}>
                                            {isIncome ? '+' : '-'}{formatAmount(item.amount)}
                                        </Text>
                                    </View>

                                    {/* Row 2: Deleted timestamp & expiry countdown */}
                                    <View style={[styles.rowBetween, { marginTop: 10, alignItems: 'center' }]}>
                                        <Text style={[styles.deletedTimeText, { color: colors.textMuted }]}>
                                            {formatDeletedTime(item.deleted_at)}
                                        </Text>
                                        <View
                                            style={[
                                                styles.expiryChip,
                                                {
                                                    backgroundColor: daysInfo.color + '22',
                                                    borderColor: daysInfo.color + '55',
                                                },
                                            ]}
                                        >
                                            <MaterialCommunityIcons
                                                name={daysInfo.isUrgent ? 'alert-circle-outline' : 'clock-outline'}
                                                size={11}
                                                color={daysInfo.color}
                                            />
                                            <Text style={[styles.expiryChipText, { color: daysInfo.color }]}>
                                                {daysInfo.text}
                                            </Text>
                                        </View>
                                    </View>

                                    {/* Row 3: Action Buttons */}
                                    <View style={styles.actionsRow}>
                                        <TouchableOpacity
                                            style={[
                                                styles.restoreBtn,
                                                { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff', borderColor: colors.primary + '55' },
                                            ]}
                                            onPress={() => handleRestore(item)}
                                            disabled={isProcessing}
                                            activeOpacity={0.7}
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
                                            disabled={isProcessing}
                                            activeOpacity={0.7}
                                        >
                                            <MaterialCommunityIcons name="delete-forever-outline" size={16} color={colors.error} />
                                            <Text style={[styles.permDeleteBtnText, { color: colors.error }]}>
                                                Delete
                                            </Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            </Surface>
                        );
                    }}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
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
    },
    countBadge: {
        fontSize: 11,
        minWidth: 20,
        height: 20,
        lineHeight: 20,
    },
    banner: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        marginHorizontal: 14,
        marginTop: 12,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    bannerTitle: {
        fontSize: 13,
        fontWeight: '700',
        marginBottom: 2,
    },
    bannerText: {
        fontSize: 11.5,
        lineHeight: 16,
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
        borderRadius: 14,
        flexDirection: 'row',
        alignItems: 'center',
        overflow: 'hidden',
        borderWidth: 1,
    },
    accentBar: {
        width: 4,
        alignSelf: 'stretch',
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
    },
    itemSub: {
        fontSize: 11.5,
    },
    itemAmount: {
        fontSize: 16,
        fontWeight: '800',
    },
    deletedTimeText: {
        fontSize: 11,
    },
    expiryChip: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 7,
        paddingVertical: 3,
        borderRadius: 12,
        borderWidth: 1,
        gap: 4,
    },
    expiryChipText: {
        fontSize: 10,
        fontWeight: '700',
    },
    actionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 12,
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
});
