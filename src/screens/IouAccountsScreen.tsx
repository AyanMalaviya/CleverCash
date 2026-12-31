// src/screens/IouAccountsScreen.tsx
import React, { useState, useEffect, useCallback, useMemo, useRef, useDeferredValue } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    RefreshControl,
    TextInput,
    Share,
    Alert,
    ActivityIndicator,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Button } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { APP_ROUTES, toRouteParams } from '../navigation/routes';

import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useDatabase } from '../context/DatabaseContext';
import { useAsyncAction } from '../hooks/useAsyncAction';

import { Account } from '../types/database';
import { getAccounts } from '../database/services';
import { getUserUpiId } from '../services/AuthService';
import { AppIcon3D } from '../components/AppIcon3D';
import { UpiQrDisplayModal } from '../components/UpiQrDisplayModal';
import { ExportStatementModal } from '../components/ExportStatementModal';
import { GlassSheenOverlay, RelatedScreenLink, getGlassCardStyle } from '../components/ui';

type IouFilter = 'ALL' | 'LENT' | 'BORROWED' | 'SETTLED';
type SortOption = 'AMOUNT_DESC' | 'NAME_ASC' | 'RECENT';

interface IouPersonCardProps {
    account: Account;
    styles: ReturnType<typeof createStyles>;
    colors: AppColors;
    isDark: boolean;
    formatAmount: (amount: number) => string;
    isBusy: boolean;
    onOpenLedger: (account: Account) => void;
    onSettle: (account: Account) => void;
    onLendMore: (account: Account) => void;
    onBorrowMore: (account: Account) => void;
    onShareReminder: (account: Account) => void;
}

const IouPersonCard = React.memo(function IouPersonCard({
    account,
    styles,
    colors,
    isDark,
    formatAmount,
    isBusy,
    onOpenLedger,
    onSettle,
    onLendMore,
    onBorrowMore,
    onShareReminder,
}: IouPersonCardProps) {
    const theyOweYou = account.balance > 0;
    const youOweThem = account.balance < 0;
    const isSettled = account.balance === 0;

    return (
        <View style={styles.accountCard}>
            <GlassSheenOverlay borderRadius={18} variant="subtle" />
            <TouchableOpacity
                style={styles.cardHeaderArea}
                activeOpacity={0.7}
                onPress={() => onOpenLedger(account)}
            >
                <View style={styles.avatarRow}>
                    <View style={[styles.avatarCircle, { backgroundColor: isDark ? colors.surfaceVariant : '#f0f4ff' }]}>
                        <AppIcon3D name="iou" size="xsmall" />
                    </View>
                    <View style={{ flex: 1, marginLeft: 12 }}>
                        <Text style={styles.personName} numberOfLines={1}>{account.name}</Text>
                        <View style={styles.statusBadgeRow}>
                            {theyOweYou && (
                                <View style={[styles.statusTag, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#d1fae5' }]}>
                                    <Text style={[styles.statusTagText, { color: colors.success }]}>
                                        OWES YOU • {formatAmount(account.balance)}
                                    </Text>
                                </View>
                            )}
                            {youOweThem && (
                                <View style={[styles.statusTag, { backgroundColor: isDark ? 'rgba(244, 63, 94, 0.2)' : '#ffe4e6' }]}>
                                    <Text style={[styles.statusTagText, { color: colors.error }]}>
                                        YOU OWE • {formatAmount(Math.abs(account.balance))}
                                    </Text>
                                </View>
                            )}
                            {isSettled && (
                                <View style={[styles.statusTag, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9' }]}>
                                    <Text style={[styles.statusTagText, { color: colors.textSecondary }]}>
                                        SETTLED • {formatAmount(0)}
                                    </Text>
                                </View>
                            )}
                        </View>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>Ledger</Text>
                        <MaterialCommunityIcons name="chevron-right" size={20} color={colors.primary} />
                    </View>
                </View>

                <View style={styles.personTwoColumns}>
                    <View style={[styles.personColBox, { borderRightWidth: 1, borderRightColor: colors.border }]}>
                        <Text style={[styles.personColLabel, { color: colors.success }]}>LENT (You Gave)</Text>
                        <Text style={[styles.personColAmount, { color: colors.success }]}>
                            {theyOweYou ? formatAmount(account.balance) : '—'}
                        </Text>
                    </View>
                    <View style={styles.personColBox}>
                        <Text style={[styles.personColLabel, { color: colors.error }]}>BORROWED (You Took)</Text>
                        <Text style={[styles.personColAmount, { color: colors.error }]}>
                            {youOweThem ? formatAmount(Math.abs(account.balance)) : '—'}
                        </Text>
                    </View>
                </View>
            </TouchableOpacity>

            <View style={styles.cardActionsRow}>
                <TouchableOpacity
                    style={[styles.actionBtn, { backgroundColor: colors.primary }, isBusy && { opacity: 0.7 }]}
                    onPress={() => onSettle(account)}
                    activeOpacity={isBusy ? 1 : 0.8}
                    accessibilityState={{ busy: isBusy }}
                >
                    <MaterialCommunityIcons name="swap-horizontal" size={15} color={colors.onPrimary} />
                    <Text style={[styles.actionBtnText, { color: colors.onPrimary }]}>Settle</Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={[styles.actionBtn, styles.actionBtnOutlined, { borderColor: colors.success }]}
                    onPress={() => onLendMore(account)}
                    activeOpacity={0.7}
                >
                    <MaterialCommunityIcons name="arrow-top-right" size={15} color={colors.success} />
                    <Text style={[styles.actionBtnText, { color: colors.success }]}>+ Lend</Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={[styles.actionBtn, styles.actionBtnOutlined, { borderColor: colors.error }]}
                    onPress={() => onBorrowMore(account)}
                    activeOpacity={0.7}
                >
                    <MaterialCommunityIcons name="arrow-bottom-left" size={15} color={colors.error} />
                    <Text style={[styles.actionBtnText, { color: colors.error }]}>- Borrow</Text>
                </TouchableOpacity>

                <TouchableOpacity
                    style={[styles.actionBtn, styles.actionBtnOutlined, { borderColor: '#25D366' }, isBusy && { opacity: 0.7 }]}
                    onPress={() => onShareReminder(account)}
                    activeOpacity={isBusy ? 1 : 0.7}
                    accessibilityState={{ busy: isBusy }}
                >
                    <MaterialCommunityIcons name="whatsapp" size={15} color="#25D366" />
                    <Text style={[styles.actionBtnText, { color: '#25D366' }]}>Remind</Text>
                </TouchableOpacity>
            </View>

            <TouchableOpacity
                style={styles.viewFullLedgerRow}
                onPress={() => onOpenLedger(account)}
                activeOpacity={0.7}
            >
                <MaterialCommunityIcons name="book-open-page-variant-outline" size={13} color={colors.primary} />
                <Text style={[styles.viewFullLedgerText, { color: colors.primary }]}>View Full 2-Column Ledger & History</Text>
                <MaterialCommunityIcons name="arrow-right" size={13} color={colors.primary} />
            </TouchableOpacity>
        </View>
    );
});

export default function IouAccountsScreen() {
    const router = useRouter();
    const localParams = useLocalSearchParams<{ selectedAccountId?: string }>();
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { formatAmount } = useCurrency();
    const insets = useSafeAreaInsets();
    const { isDbReady } = useDatabase();

    const [accounts, setAccounts] = useState<Account[]>([]);
    const [realAccounts, setRealAccounts] = useState<Account[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const { isRunning: isWorkingAction, run: runLockedAction } = useAsyncAction('Please wait, action in progress...');

    // Filters and search
    const [activeFilter, setActiveFilter] = useState<IouFilter>('ALL');
    const [searchQuery, setSearchQuery] = useState('');
    const deferredSearchQuery = useDeferredValue(searchQuery);
    const [searchKey, setSearchKey] = useState(0);
    const [sortBy, setSortBy] = useState<SortOption>('AMOUNT_DESC');

    // QR Code Modal State
    const [qrModalData, setQrModalData] = useState<{ visible: boolean; payeeName: string; amount: number; upiId: string }>({
        visible: false,
        payeeName: '',
        amount: 0,
        upiId: '',
    });

    // Export Statement Modal State
    const [exportModalData, setExportModalData] = useState<{ visible: boolean; partyAccount: Account | null }>({
        visible: false,
        partyAccount: null,
    });

    const isMounted = useRef(true);
    const hasInitialLoadedRef = useRef(false);
    const loadSeqRef = useRef(0);
    const handledSelectedAccountIdRef = useRef<number | null>(null);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    // ── Load All Accounts and Categories ─────────────────────────────────
    const loadData = useCallback(async (showFullLoader = false) => {
        if (!isDbReady) return;
        const seq = ++loadSeqRef.current;
        if (showFullLoader && isMounted.current) {
            setIsLoading(true);
        }
        try {
            const allAccs = await getAccounts();
            if (!isMounted.current || seq !== loadSeqRef.current) return;

            hasInitialLoadedRef.current = true;
            const real = allAccs.filter(a => a.type === 'BANK' || a.type === 'CASH' || a.type === 'CREDIT');
            const iouOnly = allAccs.filter(a => a.type === 'IOU');

            setRealAccounts(real);
            setAccounts(iouOnly);
        } catch (error) {
            console.error('Failed to load IOU accounts:', error);
        } finally {
            if (isMounted.current && seq === loadSeqRef.current) {
                setIsLoading(false);
                setRefreshing(false);
            }
        }
    }, [isDbReady]);

    const onRefresh = useCallback(() => {
        if (!isDbReady) {
            setRefreshing(false);
            return;
        }
        setRefreshing(true);
        loadData(false);
    }, [isDbReady, loadData]);

    const selectedAccountId = localParams.selectedAccountId;

    useFocusEffect(
        useCallback(() => {
            const isInitial = !hasInitialLoadedRef.current;
            loadData(isInitial);

            if (selectedAccountId) {
                const targetId = Number(selectedAccountId);
                if (handledSelectedAccountIdRef.current !== targetId) {
                    handledSelectedAccountIdRef.current = targetId;
                    router.push({
                        pathname: APP_ROUTES.PERSON_LEDGER,
                        params: { accountId: String(targetId) },
                    });
                }
            }
        }, [loadData, selectedAccountId, router])
    );

    // ── Metrics & Calculations ──────────────────────────────────────────
    const metrics = useMemo(() => {
        let totalLent = 0;       // Money they owe you (positive balance)
        let totalBorrowed = 0;   // Money you owe them (negative balance)
        let countLent = 0;
        let countBorrowed = 0;
        let countSettled = 0;

        accounts.forEach(a => {
            if (a.balance > 0) {
                totalLent += a.balance;
                countLent += 1;
            } else if (a.balance < 0) {
                totalBorrowed += Math.abs(a.balance);
                countBorrowed += 1;
            } else {
                countSettled += 1;
            }
        });

        const net = totalLent - totalBorrowed;
        return { totalLent, totalBorrowed, countLent, countBorrowed, countSettled, net };
    }, [accounts]);

    // ── Filtered & Sorted IOU Accounts ───────────────────────────────────
    const filteredAccounts = useMemo(() => {
        const q = deferredSearchQuery.toLowerCase().trim();
        let result = accounts.filter(acc => {
            // Search query filter
            if (q.length > 0) {
                if (!acc.name.toLowerCase().includes(q)) return false;
            }

            // Tab filter
            if (activeFilter === 'LENT') return acc.balance > 0;
            if (activeFilter === 'BORROWED') return acc.balance < 0;
            if (activeFilter === 'SETTLED') return acc.balance === 0;
            return true;
        });

        // Sort by chosen criteria
        result.sort((a, b) => {
            if (sortBy === 'AMOUNT_DESC') {
                return Math.abs(b.balance) - Math.abs(a.balance);
            } else if (sortBy === 'NAME_ASC') {
                return a.name.localeCompare(b.name);
            }
            return b.id - a.id;
        });

        return result;
    }, [accounts, deferredSearchQuery, activeFilter, sortBy]);

    // ── Quick Settlement Handler ─────────────────────────────────────────
    const handleSettle = useCallback((account: Account) => {
        const primaryAccount = realAccounts.find(a => a.type === 'BANK') || realAccounts.find(a => a.type === 'CASH') || realAccounts[0];
        if (!primaryAccount) {
            Alert.alert('Account Required', 'Please create a Bank or Cash account first to record settlements.');
            return;
        }

        const theyOweYou = account.balance > 0;
        const youOweThem = account.balance < 0;
        const absBalance = Math.abs(account.balance);

        if (account.balance === 0) {
            Alert.alert('All Clear! 🎉', `${account.name} is already completely settled with ₹0 pending balance.`);
            return;
        }

        const options: { text: string; style?: 'cancel' | 'default' | 'destructive'; onPress?: () => void }[] = [
            { text: 'Cancel', style: 'cancel' },
        ];

        // Settle Full option
        options.push({
            text: `Settle Full (${formatAmount(absBalance)})`,
            onPress: () => {
                router.push({
                    pathname: APP_ROUTES.ADD_TRANSFER,
                    params: toRouteParams({
                        fromAccountId: theyOweYou ? account.id : primaryAccount.id,
                        toAccountId: theyOweYou ? primaryAccount.id : account.id,
                        isFromIouMode: theyOweYou,
                        isToIouMode: youOweThem,
                        amount: absBalance.toString(),
                        title: `Settlement: ${account.name}`,
                        notes: `Full settlement of ${account.name}'s balance`,
                        settleFull: true,
                    }),
                });
            },
        });

        // Settle Partial option
        options.push({
            text: 'Settle Partial...',
            onPress: () => {
                router.push({
                    pathname: APP_ROUTES.ADD_TRANSFER,
                    params: toRouteParams({
                        fromAccountId: theyOweYou ? account.id : primaryAccount.id,
                        toAccountId: theyOweYou ? primaryAccount.id : account.id,
                        isFromIouMode: theyOweYou,
                        isToIouMode: youOweThem,
                        title: `Partial Settlement: ${account.name}`,
                    }),
                });
            },
        });

        // If they owe you, give option to show UPI QR
        if (theyOweYou) {
            options.push({
                text: 'Show My UPI QR Code',
                onPress: () => {
                    runLockedAction(async () => {
                        try {
                            const upi = await getUserUpiId();
                            if (!isMounted.current) return;
                            if (!upi) {
                                Alert.alert('UPI ID Missing', 'Add your UPI ID in Settings to display your instant payment QR code.');
                                return;
                            }
                            setQrModalData({
                                visible: true,
                                payeeName: account.name,
                                amount: absBalance,
                                upiId: upi,
                            });
                        } catch {
                            if (isMounted.current) {
                                Alert.alert('Error', 'Unable to load your UPI ID right now.');
                            }
                        }
                    }, { busyMessage: 'Loading UPI QR code...' });
                },
            });
        }

        Alert.alert(
            theyOweYou ? `Receive Payment from ${account.name}` : `Pay Debt to ${account.name}`,
            theyOweYou
                ? `${account.name} owes you ${formatAmount(absBalance)}. How would you like to settle?`
                : `You owe ${account.name} ${formatAmount(absBalance)}. Choose settlement method:`,
            options
        );
    }, [realAccounts, formatAmount, router, runLockedAction]);

    // ── Quick Lend More (+ Transfer) ─────────────────────────────────────
    const handleLendMore = useCallback((account: Account) => {
        const primaryAccount = realAccounts.find(a => a.type === 'BANK') || realAccounts.find(a => a.type === 'CASH') || realAccounts[0];
        router.push({
            pathname: APP_ROUTES.ADD_TRANSFER,
            params: toRouteParams({
                fromAccountId: primaryAccount?.id,
                toAccountId: account.id,
                isToIouMode: true,
                title: `Lent to ${account.name}`,
            }),
        });
    }, [realAccounts, router]);

    // ── Quick Borrow More (Record borrowing from person) ──────────────────
    const handleBorrowMore = useCallback((account: Account) => {
        const primaryAccount = realAccounts.find(a => a.type === 'BANK') || realAccounts.find(a => a.type === 'CASH') || realAccounts[0];

        Alert.alert(
            `Borrow from ${account.name}`,
            'How did this borrowing happen?',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'They Paid For My Expense',
                    onPress: () => {
                        router.push({
                            pathname: APP_ROUTES.ADD_TRANSACTION,
                            params: toRouteParams({
                                iouAccountId: account.id,
                                prefilledType: 'INCOME',
                                title: `${account.name} paid for me`,
                            }),
                        });
                    },
                },
                {
                    text: 'Received Cash / Transfer',
                    onPress: () => {
                        router.push({
                            pathname: APP_ROUTES.ADD_TRANSFER,
                            params: toRouteParams({
                                fromAccountId: account.id,
                                toAccountId: primaryAccount?.id,
                                isFromIouMode: true,
                                title: `Borrowed from ${account.name}`,
                            }),
                        });
                    },
                },
            ]
        );
    }, [realAccounts, router]);

    // ── Friendly WhatsApp / Share Reminder ───────────────────────────────
    const handleShareReminder = useCallback(async (account: Account) => {
        await runLockedAction(
            async () => {
                try {
                    const theyOweYou = account.balance > 0;
                    const youOweThem = account.balance < 0;
                    const absBalance = Math.abs(account.balance);
                    const userUpi = await getUserUpiId();
                    if (!isMounted.current) return;

                    let message = `🤝 *CleverCash IOU Ledger with ${account.name}*\n\n`;

                    if (theyOweYou) {
                        message += `Hey ${account.name}! Just a friendly balance update from my expense tracker:\n`;
                        message += `• Pending Amount: *${formatAmount(absBalance)}* (Owed to me)\n`;
                        if (userUpi) {
                            message += `• UPI ID for settlement: *${userUpi}*\n`;
                        }
                    } else if (youOweThem) {
                        message += `Hey ${account.name}! Keeping our accounts clear:\n`;
                        message += `• Current Balance: I owe you *${formatAmount(absBalance)}*.\n`;
                        message += `Let me know your UPI ID so I can settle it anytime! 👍\n`;
                    } else {
                        message += `Hey ${account.name}! All our peer expenses and debts are completely settled (₹0 balance). 🎉\n`;
                    }

                    message += `\n_Tracked securely with CleverCash_`;

                    await Share.share({
                        title: `CleverCash IOU: ${account.name}`,
                        message,
                    });
                } catch (error) {
                    console.warn('Share error:', error);
                }
            },
            { busyMessage: 'Opening share sheet...' }
        );
    }, [formatAmount, runLockedAction]);

    const handleOpenLedger = useCallback(
        (account: Account) => {
            router.push({
                pathname: APP_ROUTES.PERSON_LEDGER,
                params: { accountId: String(account.id), accountName: account.name },
            });
        },
        [router]
    );

    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    return (
        <View style={styles.container}>
            {/* ── Top App Bar ────────────────────────────────────────────── */}
            <View style={[styles.headerBar, { paddingTop: insets.top + 8 }]}>
                <TouchableOpacity
                    style={styles.backBtn}
                    onPress={() => router.back()}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                    <MaterialCommunityIcons name="arrow-left" size={24} color={colors.text} />
                </TouchableOpacity>
                <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={styles.headerTitle}>People & Ledgers</Text>
                    <Text style={styles.headerSubtitle}>
                        {accounts.length} {accounts.length === 1 ? 'Person' : 'People'} • Debts & Khata
                    </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <TouchableOpacity
                        style={{
                            padding: 7,
                            borderRadius: 12,
                            backgroundColor: isDark ? colors.surfaceVariant : '#eff6ff',
                            borderWidth: 1,
                            borderColor: isDark ? colors.border : '#bfdbfe',
                        }}
                        onPress={() => setExportModalData({ visible: true, partyAccount: null })}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                        <MaterialCommunityIcons name="file-export-outline" size={19} color={colors.primary} />
                    </TouchableOpacity>
                    <Button
                        mode="contained"
                        buttonColor={colors.primary}
                        textColor={colors.onPrimary}
                        compact
                        icon="plus"
                        style={{ borderRadius: 12 }}
                        onPress={() => router.push({ pathname: APP_ROUTES.ADD_ACCOUNT, params: { initialType: 'IOU' } })}
                    >
                        Add Person
                    </Button>
                </View>
            </View>

            {isLoading && accounts.length === 0 ? (
                <View style={[styles.loadingContainer, { flex: 1, justifyContent: 'center' }]}>
                    <ActivityIndicator size="large" color={colors.primary} />
                    <Text style={{ marginTop: 12, color: colors.textSecondary, fontSize: 13 }}>Loading peer debts...</Text>
                </View>
            ) : (
            <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
                showsVerticalScrollIndicator={false}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />}
            >
                {/* ── 2-Column Summary Cards (Lend vs Borrow) ───────────── */}
                <View style={styles.summarySection}>
                    <View style={styles.columnsRow}>
                        {/* Column 1: LENT (Owed to You) */}
                        <View style={[styles.columnCard, styles.lentColumnCard]}>
                            <GlassSheenOverlay borderRadius={16} variant="subtle" />
                            <View style={styles.columnHeaderRow}>
                                <View style={[styles.columnIconCircle, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#d1fae5' }]}>
                                    <MaterialCommunityIcons name="arrow-top-right" size={16} color={colors.success} />
                                </View>
                                <Text style={[styles.columnLabel, { color: colors.success }]}>LENT</Text>
                            </View>
                            <Text style={[styles.columnAmount, { color: colors.success }]} numberOfLines={1} adjustsFontSizeToFit>
                                {formatAmount(metrics.totalLent)}
                            </Text>
                            <Text style={styles.columnSub}>
                                Owed to You • {metrics.countLent} {metrics.countLent === 1 ? 'person' : 'people'}
                            </Text>
                        </View>

                        {/* Column 2: BORROWED (You Owe) */}
                        <View style={[styles.columnCard, styles.borrowedColumnCard]}>
                            <GlassSheenOverlay borderRadius={16} variant="subtle" />
                            <View style={styles.columnHeaderRow}>
                                <View style={[styles.columnIconCircle, { backgroundColor: isDark ? 'rgba(244, 63, 94, 0.2)' : '#ffe4e6' }]}>
                                    <MaterialCommunityIcons name="arrow-bottom-left" size={16} color={colors.error} />
                                </View>
                                <Text style={[styles.columnLabel, { color: colors.error }]}>BORROWED</Text>
                            </View>
                            <Text style={[styles.columnAmount, { color: colors.error }]} numberOfLines={1} adjustsFontSizeToFit>
                                {formatAmount(metrics.totalBorrowed)}
                            </Text>
                            <Text style={styles.columnSub}>
                                You Owe • {metrics.countBorrowed} {metrics.countBorrowed === 1 ? 'person' : 'people'}
                            </Text>
                        </View>
                    </View>

                    {/* Net Position Banner */}
                    <View style={[
                        styles.netBanner,
                        metrics.net > 0 && { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.15)' : '#ecfdf5', borderColor: colors.success },
                        metrics.net < 0 && { backgroundColor: isDark ? 'rgba(244, 63, 94, 0.15)' : '#fff1f2', borderColor: colors.error },
                        metrics.net === 0 && { backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc', borderColor: colors.border },
                    ]}>
                        <MaterialCommunityIcons
                            name={metrics.net > 0 ? "scale-balance" : metrics.net < 0 ? "alert-circle-outline" : "check-circle-outline"}
                            size={18}
                            color={metrics.net > 0 ? colors.success : metrics.net < 0 ? colors.error : colors.textSecondary}
                        />
                        <Text style={[
                            styles.netBannerText,
                            { color: metrics.net > 0 ? colors.success : metrics.net < 0 ? colors.error : colors.textSecondary }
                        ]}>
                            {metrics.net > 0
                                ? `Net Position: You are owed ${formatAmount(metrics.net)} overall`
                                : metrics.net < 0
                                ? `Net Position: You owe ${formatAmount(Math.abs(metrics.net))} overall`
                                : `All clear! You are 100% settled up with all friends.`
                            }
                        </Text>
                    </View>
                </View>

                {/* ── Search & Filter Controls ─────────────────────────── */}
                <View style={styles.controlsSection}>
                    {/* Search Bar & Sort Toggle */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                        <View style={[styles.searchBox, { flex: 1, marginBottom: 0 }]}>
                            <MaterialCommunityIcons name="magnify" size={20} color={colors.textSecondary} />
                            <TextInput
                                key={`iou-search-${searchKey}`}
                                style={[styles.searchInput, { color: colors.text }]}
                                placeholder="Search friend by name..."
                                placeholderTextColor={colors.textMuted}
                                defaultValue={searchQuery}
                                onChangeText={setSearchQuery}
                                autoCorrect={false}
                                spellCheck={false}
                                clearButtonMode="while-editing"
                            />
                            {searchQuery.length > 0 && (
                                <TouchableOpacity onPress={() => { setSearchQuery(''); setSearchKey(k => k + 1); }}>
                                    <MaterialCommunityIcons name="close-circle" size={18} color={colors.textMuted} />
                                </TouchableOpacity>
                            )}
                        </View>
                        <TouchableOpacity
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                backgroundColor: colors.surface,
                                borderWidth: 1,
                                borderColor: colors.border,
                                borderRadius: 12,
                                paddingHorizontal: 10,
                                height: 42,
                                gap: 4,
                            }}
                            onPress={() => {
                                setSortBy(curr => curr === 'AMOUNT_DESC' ? 'NAME_ASC' : curr === 'NAME_ASC' ? 'RECENT' : 'AMOUNT_DESC');
                            }}
                        >
                            <MaterialCommunityIcons name="sort" size={18} color={colors.primary} />
                            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>
                                {sortBy === 'AMOUNT_DESC' ? 'Highest' : sortBy === 'NAME_ASC' ? 'A-Z' : 'Recent'}
                            </Text>
                        </TouchableOpacity>
                    </View>

                    {/* Filter Tabs */}
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterTabsRow}>
                        <TouchableOpacity
                            style={[styles.filterChip, activeFilter === 'ALL' && styles.filterChipActive]}
                            onPress={() => setActiveFilter('ALL')}
                        >
                            <MaterialCommunityIcons
                                name="format-list-bulleted"
                                size={13}
                                color={activeFilter === 'ALL' ? '#ffffff' : colors.textSecondary}
                            />
                            <Text style={[styles.filterChipText, activeFilter === 'ALL' && styles.filterChipTextActive]}>
                                All ({accounts.length})
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[styles.filterChip, activeFilter === 'LENT' && [styles.filterChipActive, { backgroundColor: colors.success, borderColor: colors.success }]]}
                            onPress={() => setActiveFilter('LENT')}
                        >
                            <MaterialCommunityIcons
                                name="arrow-bottom-left"
                                size={13}
                                color={activeFilter === 'LENT' ? '#ffffff' : colors.success}
                            />
                            <Text style={[styles.filterChipText, activeFilter === 'LENT' && styles.filterChipTextActive]}>
                                Lent ({metrics.countLent})
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[styles.filterChip, activeFilter === 'BORROWED' && [styles.filterChipActive, { backgroundColor: colors.error, borderColor: colors.error }]]}
                            onPress={() => setActiveFilter('BORROWED')}
                        >
                            <MaterialCommunityIcons
                                name="arrow-top-right"
                                size={13}
                                color={activeFilter === 'BORROWED' ? '#ffffff' : colors.error}
                            />
                            <Text style={[styles.filterChipText, activeFilter === 'BORROWED' && styles.filterChipTextActive]}>
                                Borrowed ({metrics.countBorrowed})
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[styles.filterChip, activeFilter === 'SETTLED' && styles.filterChipActive]}
                            onPress={() => setActiveFilter('SETTLED')}
                        >
                            <MaterialCommunityIcons
                                name="check-circle-outline"
                                size={13}
                                color={activeFilter === 'SETTLED' ? '#ffffff' : colors.textSecondary}
                            />
                            <Text style={[styles.filterChipText, activeFilter === 'SETTLED' && styles.filterChipTextActive]}>
                                Settled ({metrics.countSettled})
                            </Text>
                        </TouchableOpacity>
                    </ScrollView>
                </View>

                {/* ── Accounts List ────────────────────────────────────── */}
                {isLoading ? (
                    <View style={styles.loadingContainer}>
                        <ActivityIndicator size="large" color={colors.primary} />
                        <Text style={{ marginTop: 12, color: colors.textSecondary, fontSize: 13 }}>Loading peer debts...</Text>
                    </View>
                ) : filteredAccounts.length === 0 ? (
                    <View style={styles.emptyContainer}>
                        <AppIcon3D name="iou" size="large" />
                        <Text style={styles.emptyTitle}>
                            {searchQuery ? 'No matching people found' : 'No IOU Accounts Yet'}
                        </Text>
                        <Text style={styles.emptySubtitle}>
                            {searchQuery
                                ? 'Try searching with a different name or clear your filters.'
                                : 'Track money you lend to friends or borrow from them in a dedicated 2-column ledger.'
                            }
                        </Text>
                        {!searchQuery && (
                            <Button
                                mode="contained"
                                buttonColor={colors.primary}
                                textColor={colors.onPrimary}
                                icon="plus"
                                style={{ marginTop: 16, borderRadius: 12 }}
                                onPress={() => router.push({ pathname: APP_ROUTES.ADD_ACCOUNT, params: { initialType: 'IOU' } })}
                            >
                                Add Your First Person
                            </Button>
                        )}
                    </View>
                ) : (
                    <View style={{ paddingHorizontal: 16, gap: 14 }}>
                        {filteredAccounts.map((account) => (
                            <IouPersonCard
                                key={account.id}
                                account={account}
                                styles={styles}
                                colors={colors}
                                isDark={isDark}
                                formatAmount={formatAmount}
                                isBusy={isWorkingAction}
                                onOpenLedger={handleOpenLedger}
                                onSettle={handleSettle}
                                onLendMore={handleLendMore}
                                onBorrowMore={handleBorrowMore}
                                onShareReminder={handleShareReminder}
                            />
                        ))}
                    </View>
                )}

                <RelatedScreenLink
                    testID="iou-accounts-groups-link"
                    icon="account-group-outline"
                    prompt="Splitting group trips or bills?"
                    actionLabel="Clever Split"
                    onPress={() => router.push(APP_ROUTES.GROUPS)}
                    style={{ marginHorizontal: 16, marginTop: 14 }}
                />
            </ScrollView>
            )}

            {/* ── UPI QR Display Modal for Instant Settlement ── */}
            <UpiQrDisplayModal
                visible={qrModalData.visible}
                onClose={() => setQrModalData(prev => ({ ...prev, visible: false }))}
                upiId={qrModalData.upiId}
                payeeName={qrModalData.payeeName}
                amount={qrModalData.amount}
            />

            {/* ── Statement Export Modal (PDF / XLSX) ── */}
            <ExportStatementModal
                visible={exportModalData.visible}
                onClose={() => setExportModalData({ visible: false, partyAccount: null })}
                initialType="PARTY_IOU"
                initialPartyAccount={exportModalData.partyAccount}
            />
        </View>
    );
}

const createStyles = (colors: AppColors, isDark: boolean, frostedGlass = true) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    headerBar: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingBottom: 12,
        backgroundColor: colors.surface,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
    },
    backBtn: {
        padding: 4,
    },
    headerTitle: {
        fontSize: 18,
        fontWeight: '900',
        color: colors.text,
    },
    headerSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
        fontWeight: '600',
        marginTop: 1,
    },

    // ── Summary Cards ──
    summarySection: {
        padding: 16,
        gap: 10,
    },
    columnsRow: {
        flexDirection: 'row',
        gap: 12,
    },
    columnCard: {
        flex: 1,
        padding: 14,
        ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }),
        borderWidth: 1.5,
    },
    lentColumnCard: {
        backgroundColor: isDark ? '#063226' : '#ecfdf5',
        borderColor: isDark ? '#059669' : '#a7f3d0',
    },
    borrowedColumnCard: {
        backgroundColor: isDark ? '#4a0d1f' : '#fff1f2',
        borderColor: isDark ? '#e11d48' : '#fecdd3',
    },
    columnHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 8,
    },
    columnIconCircle: {
        width: 26,
        height: 26,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
    },
    columnLabel: {
        fontSize: 11,
        fontWeight: '900',
        letterSpacing: 0.5,
    },
    columnAmount: {
        fontSize: 20,
        fontWeight: '900',
        marginBottom: 2,
    },
    columnSub: {
        fontSize: 10,
        fontWeight: '600',
        color: colors.textSecondary,
    },
    netBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
    },
    netBannerText: {
        fontSize: 12,
        fontWeight: '800',
        flex: 1,
    },

    // ── Controls ──
    controlsSection: {
        paddingHorizontal: 16,
        marginBottom: 14,
        gap: 10,
    },
    searchBox: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.surface,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        paddingHorizontal: 12,
        height: 42,
        gap: 8,
    },
    searchInput: {
        flex: 1,
        fontSize: 13,
        fontWeight: '600',
        paddingVertical: 0,
    },
    filterTabsRow: {
        flexDirection: 'row',
        gap: 8,
    },
    filterChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 14,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
    },
    filterChipActive: {
        backgroundColor: colors.primary,
        borderColor: colors.primary,
    },
    filterChipText: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.textSecondary,
    },
    filterChipTextActive: {
        color: '#ffffff',
        fontWeight: '900',
    },

    // ── Account Card ──
    accountCard: {
        padding: 14,
        ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 18, elevated: 'medium' }),
    },
    cardHeaderArea: {
        gap: 12,
    },
    avatarRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    avatarCircle: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
    },
    personName: {
        fontSize: 16,
        fontWeight: '800',
        color: colors.text,
    },
    statusBadgeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 3,
    },
    statusTag: {
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 8,
    },
    statusTagText: {
        fontSize: 10,
        fontWeight: '900',
        letterSpacing: 0.3,
    },

    // 2-Column Ledger Overview per Person
    personTwoColumns: {
        flexDirection: 'row',
        backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
        borderRadius: 12,
        borderWidth: 1,
        borderColor: colors.border,
        overflow: 'hidden',
    },
    personColBox: {
        flex: 1,
        paddingVertical: 8,
        paddingHorizontal: 10,
        alignItems: 'center',
    },
    personColLabel: {
        fontSize: 9.5,
        fontWeight: '800',
        letterSpacing: 0.5,
        textTransform: 'uppercase',
        marginBottom: 2,
    },
    personColAmount: {
        fontSize: 14,
        fontWeight: '900',
    },

    // Action Buttons
    cardActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 12,
    },
    actionBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        paddingVertical: 8,
        borderRadius: 10,
    },
    actionBtnOutlined: {
        backgroundColor: 'transparent',
        borderWidth: 1,
    },
    actionBtnText: {
        fontSize: 11,
        fontWeight: '800',
    },

    // ── Expanded Transaction History Table ──
    expandedSection: {
        marginTop: 4,
    },
    divider: {
        backgroundColor: colors.border,
    },
    txHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
    },
    txTableHeaderTitle: {
        fontSize: 10.5,
        fontWeight: '900',
        letterSpacing: 0.5,
        color: colors.textSecondary,
    },
    ledgerTableHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
        paddingHorizontal: 8,
        paddingVertical: 6,
        borderRadius: 8,
        marginBottom: 6,
    },
    ledgerColHeader: {
        fontSize: 9.5,
        fontWeight: '900',
        letterSpacing: 0.5,
        color: colors.textSecondary,
    },
    colLentHeader: {
        flex: 1,
        textAlign: 'right',
        color: colors.success,
    },
    colBorrowedHeader: {
        flex: 1,
        textAlign: 'right',
        color: colors.error,
    },
    txRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 8,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: colors.border,
    },
    txTitle: {
        fontSize: 12.5,
        fontWeight: '700',
        color: colors.text,
    },
    txDate: {
        fontSize: 10,
        color: colors.textSecondary,
        fontWeight: '500',
    },
    txCatName: {
        fontSize: 10,
        fontWeight: '600',
    },
    settlePill: {
        backgroundColor: isDark ? '#312e81' : '#e0e7ff',
        paddingHorizontal: 6,
        paddingVertical: 1,
        borderRadius: 6,
    },
    settlePillText: {
        fontSize: 9,
        fontWeight: '800',
        color: colors.primary,
    },
    colAmountCell: {
        flex: 1,
        alignItems: 'flex-end',
        justifyContent: 'center',
    },
    txLentAmount: {
        fontSize: 13,
        fontWeight: '900',
    },
    txBorrowedAmount: {
        fontSize: 13,
        fontWeight: '900',
    },
    txSettledAmount: {
        fontSize: 13,
        fontWeight: '900',
    },
    txDashText: {
        fontSize: 14,
        color: colors.textMuted,
        fontWeight: '600',
    },
    noTxBox: {
        paddingVertical: 16,
        alignItems: 'center',
    },
    noTxText: {
        fontSize: 12,
        color: colors.textSecondary,
    },

    // Empty & Loading
    loadingContainer: {
        paddingVertical: 60,
        alignItems: 'center',
    },
    emptyContainer: {
        paddingVertical: 60,
        paddingHorizontal: 32,
        alignItems: 'center',
    },
    emptyTitle: {
        fontSize: 16,
        fontWeight: '800',
        color: colors.text,
        marginTop: 14,
        marginBottom: 6,
    },
    emptySubtitle: {
        fontSize: 12,
        color: colors.textSecondary,
        textAlign: 'center',
        lineHeight: 18,
    },
    viewFullLedgerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 9,
        borderTopWidth: 1,
        borderTopColor: colors.border,
        marginTop: 4,
        gap: 4,
    },
    viewFullLedgerText: {
        fontSize: 11,
        fontWeight: '800',
    },
});
