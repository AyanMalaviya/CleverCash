// src/screens/PersonLedgerScreen.tsx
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
    Modal,
    TouchableWithoutFeedback,
    Keyboard,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Button, Card, Divider } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { APP_ROUTES, toRouteParams } from '../navigation/routes';

import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useDatabase } from '../context/DatabaseContext';
import { useAsyncAction } from '../hooks/useAsyncAction';

import { Account, Transaction, Category } from '../types/database';
import { 
    getAccounts, 
    getTransactionsByAccount, 
    getCategories, 
    addDirectIncomeTransaction,
    deleteTransaction,
    clearIouTransactionsUpToSettlement,
    clearIouHistoryKeepBalance 
} from '../database/services';
import { getUserUpiId } from '../services/AuthService';
import { AppIcon3D } from '../components/AppIcon3D';
import { KeyboardModalContainer, GlassSheenOverlay, getGlassCardStyle } from '../components/ui';
import { UpiQrDisplayModal } from '../components/UpiQrDisplayModal';
import { ExportStatementModal } from '../components/ExportStatementModal';

type LedgerFilter = 'ALL' | 'LENT' | 'BORROWED' | 'POCKET_MONEY' | 'SETTLED';

export default function PersonLedgerScreen() {
    const router = useRouter();
    const localParams = useLocalSearchParams<{ accountId?: string }>();
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { formatAmount } = useCurrency();
    const insets = useSafeAreaInsets();
    const { isDbReady } = useDatabase();

    const accountId = Number(localParams.accountId);

    const [account, setAccount] = useState<Account | null>(null);
    const [realAccounts, setRealAccounts] = useState<Account[]>([]);
    const [transactions, setTransactions] = useState<Transaction[]>([]);
    const [categoriesMap, setCategoriesMap] = useState<Map<number, Category>>(new Map());
    const [isLoading, setIsLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    // Filters and search
    const [filter, setFilter] = useState<LedgerFilter>('ALL');
    const [searchQuery, setSearchQuery] = useState('');
    const deferredSearchQuery = useDeferredValue(searchQuery);
    const [searchKey, setSearchKey] = useState(0);

    // QR Code Modal State
    const [qrModalVisible, setQrModalVisible] = useState(false);
    const [userUpiId, setUserUpiId] = useState('');

    // Export Statement Modal State
    const [exportModalVisible, setExportModalVisible] = useState(false);

    // Direct Income / Receive Modal State (Generalized)
    const [pocketMoneyModalVisible, setPocketMoneyModalVisible] = useState(false);
    const [pocketAmount, setPocketAmount] = useState('');
    const [pocketTitle, setPocketTitle] = useState('');
    const [pocketTargetAccountId, setPocketTargetAccountId] = useState<number | null>(null);
    const [isSavingPocket, setIsSavingPocket] = useState(false);
    const { isRunning: isMutatingLedger, run: runLedgerMutation } = useAsyncAction('Please wait, action in progress...');

    // Transaction Action Modal State
    const [selectedTxForAction, setSelectedTxForAction] = useState<Transaction | null>(null);

    // Ledger More Menu Modal State
    const [isMenuModalVisible, setIsMenuModalVisible] = useState(false);

    const isMounted = useRef(true);
    const hasLoadedRef = useRef(false);
    const loadSeqRef = useRef(0);

    useEffect(() => {
        isMounted.current = true;
        getUserUpiId().then(u => {
            if (u && isMounted.current) setUserUpiId(u);
        }).catch(() => {});
        return () => {
            isMounted.current = false;
        };
    }, []);

    // ── Load Account & Transactions ──────────────────────────────────────
    const loadLedgerData = useCallback(async (showLoader = false) => {
        if (!isDbReady) return;
        if (!accountId || Number.isNaN(accountId)) {
            if (isMounted.current) {
                setIsLoading(false);
                setRefreshing(false);
            }
            return;
        }
        const seq = ++loadSeqRef.current;
        if (showLoader && isMounted.current) setIsLoading(true);

        try {
            const [allAccs, txs, cats] = await Promise.all([
                getAccounts(),
                getTransactionsByAccount(accountId),
                getCategories(),
            ]);

            if (!isMounted.current || seq !== loadSeqRef.current) return;

            hasLoadedRef.current = true;
            const targetAcc = allAccs.find(a => a.id === accountId) || null;
            const reals = allAccs.filter(a => a.type === 'BANK' || a.type === 'CASH' || a.type === 'CREDIT');
            const cMap = new Map<number, Category>();
            cats.forEach(c => cMap.set(c.id, c));

            setAccount(targetAcc);
            setRealAccounts(reals);
            setTransactions(txs);
            setCategoriesMap(cMap);

            if (reals.length > 0) {
                const def = reals.find(a => a.type === 'BANK') || reals[0];
                setPocketTargetAccountId(prev => prev ?? def.id);
            }
        } catch (error) {
            console.error('Failed to load person ledger:', error);
        } finally {
            if (isMounted.current && seq === loadSeqRef.current) {
                setIsLoading(false);
                setRefreshing(false);
            }
        }
    }, [isDbReady, accountId]);

    const onRefresh = useCallback(() => {
        if (!isDbReady) {
            setRefreshing(false);
            return;
        }
        setRefreshing(true);
        loadLedgerData(false);
    }, [isDbReady, loadLedgerData]);

    useFocusEffect(
        useCallback(() => {
            const first = !hasLoadedRef.current;
            loadLedgerData(first);
        }, [loadLedgerData])
    );

    // ── Metrics Calculation ──────────────────────────────────────────────
    const metrics = useMemo(() => {
        let totalLent = 0;
        let totalBorrowed = 0;
        let totalPocketMoney = 0;
        let totalSettled = 0;
        let countLent = 0;
        let countBorrowed = 0;
        let countPocketMoney = 0;
        let countSettled = 0;

        transactions.forEach(tx => {
            const isSettlementTx = (tx.type === 'TRANSFER' && tx.account_id === accountId) ||
                                  (tx.type === 'TRANSFER' && tx.to_account_id === accountId && (tx.title.toLowerCase().includes('settle') || tx.notes?.toLowerCase().includes('settle')));
            const isPureLoanTx = tx.type === 'TRANSFER' && tx.to_account_id === accountId && !isSettlementTx;

            if (isPureLoanTx) {
                totalLent += tx.amount;
                countLent += 1;
            } else if (isSettlementTx) {
                totalSettled += tx.amount;
                countSettled += 1;
            } else if (tx.type === 'EXPENSE' && tx.account_id === accountId) {
                totalBorrowed += tx.amount;
                countBorrowed += 1;
            } else if (tx.type === 'INCOME' && tx.to_account_id === accountId) {
                totalPocketMoney += tx.amount;
                countPocketMoney += 1;
            }
        });

        const pendingBalance = account?.balance || 0;
        return {
            totalLent,
            totalBorrowed,
            totalPocketMoney,
            totalSettled,
            countLent,
            countBorrowed,
            countPocketMoney,
            countSettled,
            pendingBalance,
        };
    }, [transactions, account, accountId]);

    // ── Filtered Transactions ────────────────────────────────────────────
    const filteredTransactions = useMemo(() => {
        const q = deferredSearchQuery.toLowerCase().trim();
        let list = transactions.filter(tx => {
            if (q.length > 0) {
                const titleMatch = tx.title.toLowerCase().includes(q);
                const notesMatch = tx.notes ? tx.notes.toLowerCase().includes(q) : false;
                if (!titleMatch && !notesMatch) return false;
            }

            const isSettlement = (tx.type === 'TRANSFER' && tx.account_id === accountId) ||
                                 (tx.type === 'TRANSFER' && tx.to_account_id === accountId && (tx.title.toLowerCase().includes('settle') || tx.notes?.toLowerCase().includes('settle')));
            const isTransferToIou = tx.type === 'TRANSFER' && tx.to_account_id === accountId && !isSettlement;
            const isExpenseOnIou = tx.type === 'EXPENSE' && tx.account_id === accountId;
            const isPocketMoney = tx.type === 'INCOME' && tx.to_account_id === accountId;

            if (filter === 'LENT') return isTransferToIou;
            if (filter === 'BORROWED') return isExpenseOnIou;
            if (filter === 'POCKET_MONEY') return isPocketMoney;
            if (filter === 'SETTLED') return isSettlement;
            return true;
        });

        return list.sort((a, b) => b.date.localeCompare(a.date));
    }, [transactions, deferredSearchQuery, filter, accountId]);

    // ── Action Handlers ──────────────────────────────────────────────────
    const handleSettle = useCallback(() => {
        if (!account) return;
        const primaryAccount = realAccounts.find(a => a.type === 'BANK') || realAccounts.find(a => a.type === 'CASH') || realAccounts[0];
        if (!primaryAccount) {
            Alert.alert('Account Required', 'Please create a Bank or Cash account first to record settlements.');
            return;
        }

        const theyOweYou = account.balance > 0;
        const youOweThem = account.balance < 0;
        const absBalance = Math.abs(account.balance);

        if (account.balance === 0) {
            Alert.alert('All Clear! 🎉', `${account.name} has no pending debt (₹0 balance).`);
            return;
        }

        const options: { text: string; style?: 'cancel' | 'default' | 'destructive'; onPress?: () => void }[] = [
            { text: 'Cancel', style: 'cancel' },
            {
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
            },
            {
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
            },
        ];

        if (theyOweYou) {
            options.push({
                text: 'Show My UPI QR Code',
                onPress: () => {
                    if (!userUpiId) {
                        Alert.alert('UPI ID Missing', 'Add your UPI ID in Settings to display your instant payment QR code.');
                        return;
                    }
                    setQrModalVisible(true);
                },
            });
        }

        Alert.alert(
            theyOweYou ? `Receive Payment from ${account.name}` : `Pay Debt to ${account.name}`,
            theyOweYou
                ? `${account.name} owes you ${formatAmount(absBalance)}. Choose settlement option:`
                : `You owe ${account.name} ${formatAmount(absBalance)}. Choose settlement option:`,
            options
        );
    }, [account, realAccounts, formatAmount, userUpiId, router]);

    const handleLendMore = useCallback(() => {
        if (!account) return;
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
    }, [account, realAccounts, router]);

    const handleBorrowMore = useCallback(() => {
        if (!account) return;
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
    }, [account, realAccounts, router]);

    const handleShareReminder = useCallback(async () => {
        if (!account) return;
        await runLedgerMutation(
            async () => {
                try {
                    const theyOweYou = account.balance > 0;
                    const youOweThem = account.balance < 0;
                    const absBalance = Math.abs(account.balance);

                    let message = `🤝 *CleverCash Statement with ${account.name}*\n\n`;

                    if (theyOweYou) {
                        message += `Hey ${account.name}! Here is a friendly balance update:\n`;
                        message += `• Pending Balance: *${formatAmount(absBalance)}* (Owed to me)\n`;
                        if (userUpiId) {
                            const cleanUpi = userUpiId.replace(/\s+/g, '');
                            const cleanPn = encodeURIComponent((account.name || 'Friend').replace(/[^a-zA-Z0-9 .\-_]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50) || 'Friend');
                            message += `• Pay via UPI: *${cleanUpi}*\n`;
                            message += `• Instant Payment Link: upi://pay?pa=${cleanUpi}&pn=${cleanPn}&am=${absBalance.toFixed(2)}&cu=INR&tn=Settlement\n`;
                        }
                    } else if (youOweThem) {
                        message += `Hey ${account.name}! Keeping our accounts crystal clear:\n`;
                        message += `• Current Balance: I owe you *${formatAmount(absBalance)}*.\n`;
                        message += `Please share your UPI ID so I can settle it anytime! 👍\n`;
                    } else {
                        message += `Hey ${account.name}! All our peer balances are completely settled (₹0 balance). 🎉\n`;
                    }

                    if (metrics.totalPocketMoney > 0) {
                        message += `\n• Total Pocket Money / Allowance: *${formatAmount(metrics.totalPocketMoney)}*\n`;
                    }

                    message += `\n_Tracked securely with CleverCash_`;

                    await Share.share({
                        title: `CleverCash Ledger: ${account.name}`,
                        message,
                    });
                } catch (error) {
                    console.warn('Share error:', error);
                }
            },
            { busyMessage: 'Opening share sheet...' }
        );
    }, [account, formatAmount, userUpiId, metrics, runLedgerMutation]);

    // ── Save Direct Income / Received Money (Generalized) ─────────────
    const handleSavePocketMoney = useCallback(async () => {
        if (!account || !pocketTargetAccountId) return;
        const amt = parseFloat(pocketAmount);
        if (isNaN(amt) || amt <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid amount.');
            return;
        }

        await runLedgerMutation(
            async () => {
                setIsSavingPocket(true);
                try {
                    await addDirectIncomeTransaction(
                        amt,
                        account.id,
                        pocketTargetAccountId,
                        pocketTitle.trim() || `Received from ${account.name}`,
                        null,
                        'Direct Income / Received'
                    );

                    if (!isMounted.current) return;
                    setPocketMoneyModalVisible(false);
                    setPocketAmount('');
                    setPocketTitle('');
                    await loadLedgerData(false);
                    if (isMounted.current) {
                        Alert.alert('Saved! 🎉', `${formatAmount(amt)} recorded into your account.`);
                    }
                } catch (e: any) {
                    console.error('Income save failed:', e);
                    if (isMounted.current) {
                        Alert.alert('Error', e.message || 'Could not record income.');
                    }
                } finally {
                    if (isMounted.current) setIsSavingPocket(false);
                }
            },
            { busyMessage: 'Saving entry, please wait...' }
        );
    }, [account, pocketTargetAccountId, pocketAmount, pocketTitle, runLedgerMutation, loadLedgerData, formatAmount]);

    // ── Delete Transaction with Balance Options ──────────────────────────
    const handleDeleteTransaction = useCallback((tx: Transaction) => {
        Alert.alert(
            'Delete IOU Entry',
            `Delete "${tx.title}" (${formatAmount(tx.amount)}) from this ledger?\n\nChoose how to handle account balances:`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Keep Current Balances',
                    style: 'destructive',
                    onPress: () => {
                        runLedgerMutation(
                            async () => {
                                try {
                                    await deleteTransaction(tx.id, false, false);
                                    if (!isMounted.current) return;
                                    setSelectedTxForAction(null);
                                    await loadLedgerData(false);
                                    if (isMounted.current) {
                                        Alert.alert('Deleted ✅', 'Transaction removed. Your account balances remain untouched.');
                                    }
                                } catch (e: any) {
                                    if (isMounted.current) {
                                        Alert.alert('Error', e.message || 'Could not delete transaction.');
                                    }
                                }
                            },
                            { busyMessage: 'Deleting entry...' }
                        );
                    },
                },
                {
                    text: 'Revert Balances',
                    style: 'default',
                    onPress: () => {
                        runLedgerMutation(
                            async () => {
                                try {
                                    await deleteTransaction(tx.id, false, true);
                                    if (!isMounted.current) return;
                                    setSelectedTxForAction(null);
                                    await loadLedgerData(false);
                                    if (isMounted.current) {
                                        Alert.alert('Deleted ✅', 'Transaction removed and account balances were reverted.');
                                    }
                                } catch (e: any) {
                                    if (isMounted.current) {
                                        Alert.alert('Error', e.message || 'Could not delete transaction.');
                                    }
                                }
                            },
                            { busyMessage: 'Deleting entry...' }
                        );
                    },
                },
            ]
        );
    }, [formatAmount, loadLedgerData, runLedgerMutation]);

    // ── Clean Past Settlements (Keep Balance) ─────────────────────────────
    const handleCleanPastSettlements = useCallback(async () => {
        setIsMenuModalVisible(false);
        if (!account) return;

        const latestSettlement = transactions.find(tx =>
            (tx.type === 'TRANSFER' && (tx.account_id === account.id || (tx.to_account_id === account.id && (tx.title.toLowerCase().includes('settle') || tx.notes?.toLowerCase().includes('settle'))))) ||
            tx.title.toLowerCase().includes('settle') ||
            (tx.notes?.toLowerCase().includes('settle') ?? false)
        );

        if (!latestSettlement) {
            Alert.alert(
                'No Past Settlements Found',
                `No settlement transaction was detected in ${account.name}'s ledger yet.\n\nWould you like to clear all past transactions while keeping your current balance (${formatAmount(account.balance)}) intact?`,
                [
                    { text: 'Cancel', style: 'cancel' },
                    {
                        text: 'Clear All & Keep Balance',
                        style: 'destructive',
                        onPress: () => {
                            runLedgerMutation(
                                async () => {
                                    try {
                                        const count = await clearIouHistoryKeepBalance(account.id);
                                        if (!isMounted.current) return;
                                        await loadLedgerData(false);
                                        if (isMounted.current) {
                                            Alert.alert('Cleaned ✅', `Removed ${count} transactions. Your current balance remains ${formatAmount(account.balance)}.`);
                                        }
                                    } catch (e: any) {
                                        if (isMounted.current) Alert.alert('Error', e.message || 'Failed to clear history.');
                                    }
                                },
                                { busyMessage: 'Clearing history...' }
                            );
                        },
                    },
                ]
            );
            return;
        }

        const pastCount = transactions.filter(tx => tx.date <= latestSettlement.date).length;

        Alert.alert(
            'Keep Only Active Ledger',
            `Latest settlement was on ${latestSettlement.date.substring(0, 10)}.\n\nDelete ${pastCount} past transaction(s) up to this settlement?\n\n• Your IOU balance (${formatAmount(account.balance)}) will remain 100% unchanged.\n• All Bank and Cash balances will NOT be altered.\n• Only active transactions after the settlement will show.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: `Clean ${pastCount} Past Entries`,
                    style: 'destructive',
                    onPress: () => {
                        runLedgerMutation(
                            async () => {
                                try {
                                    const res = await clearIouTransactionsUpToSettlement(account.id, latestSettlement.date);
                                    if (!isMounted.current) return;
                                    await loadLedgerData(false);
                                    if (isMounted.current) {
                                        Alert.alert('Cleaned ✅', `Cleaned ${res.count} past transaction(s). Only your current active IOU records remain.`);
                                    }
                                } catch (e: any) {
                                    if (isMounted.current) Alert.alert('Error', e.message || 'Failed to clean past settlements.');
                                }
                            },
                            { busyMessage: 'Cleaning past entries...' }
                        );
                    },
                },
            ]
        );
    }, [account, transactions, formatAmount, loadLedgerData, runLedgerMutation]);

    // ── Clear All History Keep Balance ────────────────────────────────────
    const handleClearAllHistoryKeepBalance = useCallback(() => {
        setIsMenuModalVisible(false);
        if (!account) return;
        Alert.alert(
            'Clear All Ledger History',
            `Delete all ${transactions.length} entries for ${account.name}?\n\nYour current net balance (${formatAmount(account.balance)}) and all Bank/Cash accounts will NOT change.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Clear All & Keep Balance',
                    style: 'destructive',
                    onPress: () => {
                        runLedgerMutation(
                            async () => {
                                try {
                                    const count = await clearIouHistoryKeepBalance(account.id);
                                    if (!isMounted.current) return;
                                    await loadLedgerData(false);
                                    if (isMounted.current) {
                                        Alert.alert('Cleaned ✅', `Cleared ${count} transactions. Your current balance of ${formatAmount(account.balance)} is preserved.`);
                                    }
                                } catch (e: any) {
                                    if (isMounted.current) Alert.alert('Error', e.message || 'Failed to clear history.');
                                }
                            },
                            { busyMessage: 'Clearing history...' }
                        );
                    },
                },
            ]
        );
    }, [account, transactions.length, formatAmount, loadLedgerData, runLedgerMutation]);

    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    if (isLoading && !account) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={{ marginTop: 12, color: colors.textSecondary, fontSize: 13 }}>Loading ledger...</Text>
            </View>
        );
    }

    if (!isLoading && !account) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center', padding: 24 }]}>
                <MaterialCommunityIcons name="account-off-outline" size={56} color={colors.textMuted} />
                <Text style={{ marginTop: 12, fontSize: 17, fontWeight: '800', color: colors.text }}>
                    Ledger Not Found
                </Text>
                <Text style={{ marginTop: 6, fontSize: 13, color: colors.textSecondary, textAlign: 'center' }}>
                    This peer account may have been removed or is no longer available.
                </Text>
                <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={() => router.back()} style={{ marginTop: 18, borderRadius: 12 }}>
                    Go Back
                </Button>
            </View>
        );
    }

    const theyOweYou = (account?.balance || 0) > 0;
    const youOweThem = (account?.balance || 0) < 0;
    const isSettled = (account?.balance || 0) === 0;
    const absPending = Math.abs(account?.balance || 0);

    return (
        <View style={styles.container}>
            {/* ── Top Bar ────────────────────────────────────────────────── */}
            <View style={[styles.headerBar, { paddingTop: insets.top + 8 }]}>
                <TouchableOpacity
                    style={styles.backBtn}
                    onPress={() => router.back()}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                    <MaterialCommunityIcons name="arrow-left" size={24} color={colors.text} />
                </TouchableOpacity>

                <View style={styles.headerTitleContainer}>
                    <Text style={styles.headerTitle} numberOfLines={1}>
                        {account?.name || 'Party Ledger'}
                    </Text>
                    <Text style={styles.headerSubtitle}>
                        {transactions.length} {transactions.length === 1 ? 'Entry' : 'Entries'} • 2-Column Ledger
                    </Text>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <TouchableOpacity
                        style={styles.iconBtn}
                        onPress={() => setExportModalVisible(true)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                        <MaterialCommunityIcons name="file-export-outline" size={18} color={colors.primary} />
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={styles.iconBtn}
                        onPress={handleShareReminder}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                        <MaterialCommunityIcons name="whatsapp" size={18} color="#25D366" />
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={styles.iconBtn}
                        onPress={() => setIsMenuModalVisible(true)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                        <MaterialCommunityIcons name="dots-vertical" size={20} color={colors.text} />
                    </TouchableOpacity>
                </View>
            </View>

            <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
                showsVerticalScrollIndicator={false}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />}
            >
                {/* ── Hero Profile & Balance Summary Card ──────────────────── */}
                <View style={styles.heroCard}>
                    <GlassSheenOverlay borderRadius={18} />
                    <View style={styles.avatarRow}>
                        <View style={[styles.avatarCircle, { backgroundColor: isDark ? colors.surfaceVariant : '#f0f4ff' }]}>
                            <AppIcon3D name="iou" size="medium" />
                        </View>
                        <View style={{ flex: 1, marginLeft: 14 }}>
                            <Text style={styles.heroPersonName} numberOfLines={1}>{account?.name}</Text>
                            <View style={styles.statusBadgeRow}>
                                {theyOweYou && (
                                    <View style={[styles.statusTag, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#d1fae5' }]}>
                                        <Text style={[styles.statusTagText, { color: colors.success }]}>
                                            OWES YOU • {formatAmount(absPending)}
                                        </Text>
                                    </View>
                                )}
                                {youOweThem && (
                                    <View style={[styles.statusTag, { backgroundColor: isDark ? 'rgba(244, 63, 94, 0.2)' : '#ffe4e6' }]}>
                                        <Text style={[styles.statusTagText, { color: colors.error }]}>
                                            YOU OWE • {formatAmount(absPending)}
                                        </Text>
                                    </View>
                                )}
                                {isSettled && (
                                    <View style={[styles.statusTag, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9' }]}>
                                        <Text style={[styles.statusTagText, { color: colors.textSecondary }]}>
                                            ALL SETTLED • ₹0
                                        </Text>
                                    </View>
                                )}
                            </View>
                        </View>
                    </View>

                    {/* 2-Column Overview (Lent vs Borrowed) */}
                    <View style={styles.heroColumnsRow}>
                        <View style={[styles.heroColBox, { borderRightWidth: 1, borderRightColor: colors.border }]}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 }}>
                                <MaterialCommunityIcons name="arrow-top-right" size={14} color={colors.success} />
                                <Text style={[styles.heroColLabel, { color: colors.success }]}>LENT (You Gave)</Text>
                            </View>
                            <Text style={[styles.heroColAmount, { color: colors.success }]}>
                                {formatAmount(metrics.totalLent)}
                            </Text>
                            <Text style={styles.heroColCount}>{metrics.countLent} times</Text>
                        </View>

                        <View style={styles.heroColBox}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 }}>
                                <MaterialCommunityIcons name="arrow-bottom-left" size={14} color={colors.error} />
                                <Text style={[styles.heroColLabel, { color: colors.error }]}>BORROWED (You Took)</Text>
                            </View>
                            <Text style={[styles.heroColAmount, { color: colors.error }]}>
                                {formatAmount(metrics.totalBorrowed)}
                            </Text>
                            <Text style={styles.heroColCount}>{metrics.countBorrowed} times</Text>
                        </View>
                    </View>

                    {/* Direct Income Banner if present */}
                    {metrics.totalPocketMoney > 0 && (
                        <View style={styles.pocketMoneyBanner}>
                            <MaterialCommunityIcons name="cash-plus" size={16} color="#8b5cf6" />
                            <Text style={[styles.pocketMoneyBannerText, { color: '#8b5cf6' }]}>
                                Direct Income Received: {formatAmount(metrics.totalPocketMoney)} ({metrics.countPocketMoney} times)
                            </Text>
                        </View>
                    )}
                </View>

                {/* ── Quick Action Buttons Row ────────────────────────────── */}
                <View style={styles.actionsContainer}>
                    <TouchableOpacity
                        style={[styles.actionBtn, { backgroundColor: colors.primary }]}
                        onPress={handleSettle}
                        activeOpacity={0.8}
                    >
                        <MaterialCommunityIcons name="swap-horizontal" size={16} color={colors.onPrimary} />
                        <Text style={[styles.actionBtnText, { color: colors.onPrimary }]}>Settle</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.actionBtn, styles.actionBtnOutlined, { borderColor: colors.success }]}
                        onPress={handleLendMore}
                        activeOpacity={0.7}
                    >
                        <MaterialCommunityIcons name="arrow-top-right" size={16} color={colors.success} />
                        <Text style={[styles.actionBtnText, { color: colors.success }]}>+ Lend</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.actionBtn, styles.actionBtnOutlined, { borderColor: colors.error }]}
                        onPress={handleBorrowMore}
                        activeOpacity={0.7}
                    >
                        <MaterialCommunityIcons name="arrow-bottom-left" size={16} color={colors.error} />
                        <Text style={[styles.actionBtnText, { color: colors.error }]}>- Borrow</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        style={[styles.actionBtn, styles.actionBtnOutlined, { borderColor: '#8b5cf6' }]}
                        onPress={() => {
                            setPocketTitle(`Received from ${account?.name || 'Party'}`);
                            setPocketMoneyModalVisible(true);
                        }}
                        activeOpacity={0.7}
                    >
                        <MaterialCommunityIcons name="cash-plus" size={16} color="#8b5cf6" />
                        <Text style={[styles.actionBtnText, { color: '#8b5cf6' }]}>+ Receive</Text>
                    </TouchableOpacity>
                </View>

                {/* ── Search & Filter Controls ────────────────────────────── */}
                <View style={styles.controlsSection}>
                    <View style={styles.searchBox}>
                        <MaterialCommunityIcons name="magnify" size={18} color={colors.textSecondary} />
                        <TextInput
                            key={`search-input-${searchKey}`}
                            style={[styles.searchInput, { color: colors.text }]}
                            placeholder={`Search ${account?.name}'s ledger...`}
                            placeholderTextColor={colors.textMuted}
                            defaultValue={searchQuery}
                            onChangeText={setSearchQuery}
                            autoCorrect={false}
                            spellCheck={false}
                            clearButtonMode="while-editing"
                        />
                        {searchQuery.length > 0 && (
                            <TouchableOpacity onPress={() => { setSearchQuery(''); setSearchKey(k => k + 1); }}>
                                <MaterialCommunityIcons name="close-circle" size={16} color={colors.textMuted} />
                            </TouchableOpacity>
                        )}
                    </View>

                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterTabsRow}>
                        <TouchableOpacity
                            style={[styles.filterChip, filter === 'ALL' && styles.filterChipActive]}
                            onPress={() => setFilter('ALL')}
                        >
                            <MaterialCommunityIcons
                                name="format-list-bulleted"
                                size={13}
                                color={filter === 'ALL' ? colors.onPrimary : colors.textSecondary}
                            />
                            <Text style={[styles.filterChipText, filter === 'ALL' && styles.filterChipTextActive]}>
                                All ({transactions.length})
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[styles.filterChip, filter === 'LENT' && [styles.filterChipActive, { backgroundColor: colors.success, borderColor: colors.success }]]}
                            onPress={() => setFilter('LENT')}
                        >
                            <MaterialCommunityIcons
                                name="arrow-bottom-left"
                                size={13}
                                color={filter === 'LENT' ? '#ffffff' : colors.success}
                            />
                            <Text style={[styles.filterChipText, filter === 'LENT' && styles.filterChipTextActive]}>
                                Lent ({metrics.countLent})
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            style={[styles.filterChip, filter === 'BORROWED' && [styles.filterChipActive, { backgroundColor: colors.error, borderColor: colors.error }]]}
                            onPress={() => setFilter('BORROWED')}
                        >
                            <MaterialCommunityIcons
                                name="arrow-top-right"
                                size={13}
                                color={filter === 'BORROWED' ? '#ffffff' : colors.error}
                            />
                            <Text style={[styles.filterChipText, filter === 'BORROWED' && styles.filterChipTextActive]}>
                                Borrowed ({metrics.countBorrowed})
                            </Text>
                        </TouchableOpacity>

                        {metrics.countPocketMoney > 0 && (
                            <TouchableOpacity
                                style={[styles.filterChip, filter === 'POCKET_MONEY' && [styles.filterChipActive, { backgroundColor: '#8b5cf6', borderColor: '#8b5cf6' }]]}
                                onPress={() => setFilter('POCKET_MONEY')}
                            >
                                <MaterialCommunityIcons
                                    name="cash-plus"
                                    size={13}
                                    color={filter === 'POCKET_MONEY' ? '#ffffff' : '#8b5cf6'}
                                />
                                <Text style={[styles.filterChipText, filter === 'POCKET_MONEY' && styles.filterChipTextActive]}>
                                    Income ({metrics.countPocketMoney})
                                </Text>
                            </TouchableOpacity>
                        )}

                        <TouchableOpacity
                            style={[styles.filterChip, filter === 'SETTLED' && styles.filterChipActive]}
                            onPress={() => setFilter('SETTLED')}
                        >
                            <MaterialCommunityIcons
                                name="check-circle-outline"
                                size={13}
                                color={filter === 'SETTLED' ? colors.onPrimary : colors.textSecondary}
                            />
                            <Text style={[styles.filterChipText, filter === 'SETTLED' && styles.filterChipTextActive]}>
                                Settled
                            </Text>
                        </TouchableOpacity>
                    </ScrollView>
                </View>

                {/* ── 2-Column Ledger List ─────────────────────────────────── */}
                <View style={styles.ledgerSection}>
                    <View style={styles.ledgerTableHeader}>
                        <Text style={[styles.ledgerColHeader, { flex: 2 }]}>DATE & DESCRIPTION</Text>
                        <Text style={[styles.ledgerColHeader, styles.colLentHeader]}>LENT</Text>
                        <Text style={[styles.ledgerColHeader, styles.colBorrowedHeader]}>BORROWED / RCVD</Text>
                    </View>

                    {filteredTransactions.length === 0 ? (
                        <View style={styles.emptyContainer}>
                            <MaterialCommunityIcons name="book-open-outline" size={40} color={colors.textMuted} />
                            <Text style={styles.emptyTitle}>
                                {searchQuery ? 'No matching records' : 'No Transactions Yet'}
                            </Text>
                            <Text style={styles.emptySubtitle}>
                                {searchQuery
                                    ? 'Try a different search keyword.'
                                    : `Use the action buttons above to record money lent, borrowed, or pocket money received from ${account?.name}.`
                                }
                            </Text>
                        </View>
                    ) : (
                        <Card style={styles.ledgerCard}>
                            {filteredTransactions.map((tx, idx) => {
                                const isSettlement = (tx.type === 'TRANSFER' && tx.account_id === accountId) ||
                                                     (tx.type === 'TRANSFER' && tx.to_account_id === accountId && (tx.title.toLowerCase().includes('settle') || tx.notes?.toLowerCase().includes('settle')));
                                const isTransferToIou = tx.type === 'TRANSFER' && tx.to_account_id === accountId && !isSettlement;
                                const isExpenseOnIou = tx.type === 'EXPENSE' && tx.account_id === accountId;
                                const isPocketMoney = tx.type === 'INCOME' && tx.to_account_id === accountId;

                                const txCat = tx.category_id ? categoriesMap.get(tx.category_id) : null;

                                return (
                                    <TouchableOpacity 
                                        key={tx.id} 
                                        activeOpacity={0.7}
                                        onPress={() => setSelectedTxForAction(tx)}
                                    >
                                        {idx > 0 && <Divider style={styles.rowDivider} />}
                                        <View style={styles.txRow}>
                                            {/* Details Column */}
                                            <View style={{ flex: 2, marginRight: 8 }}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                    <Text style={styles.txTitle} numberOfLines={1}>{tx.title}</Text>
                                                    {tx.is_ai_generated === 1 && (
                                                        <View style={[styles.aiLedgerBadge, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                                                            <Text style={[styles.aiLedgerBadgeText, { color: isDark ? '#c084fc' : '#7c3aed' }]}>✨ AI</Text>
                                                        </View>
                                                    )}
                                                </View>
                                                <View style={styles.txMetaRow}>
                                                    <Text style={styles.txDate}>{tx.date.substring(0, 10)}</Text>
                                                    {isSettlement && (
                                                        <View style={styles.settlePill}>
                                                            <Text style={styles.settlePillText}>Settled</Text>
                                                        </View>
                                                    )}
                                                    {isPocketMoney && (
                                                        <View style={[styles.settlePill, { backgroundColor: isDark ? 'rgba(139, 92, 246, 0.2)' : '#ede9fe' }]}>
                                                            <Text style={[styles.settlePillText, { color: '#8b5cf6' }]}>Income</Text>
                                                        </View>
                                                    )}
                                                    {txCat && (
                                                        <Text style={[styles.txCatName, { color: txCat.color || colors.textSecondary }]} numberOfLines={1}>
                                                            {txCat.name}
                                                        </Text>
                                                    )}
                                                </View>
                                                {tx.notes && (
                                                    <Text style={styles.txNotes} numberOfLines={1}>
                                                        {tx.notes}
                                                    </Text>
                                                )}
                                            </View>

                                            {/* Lent Column (You Gave) */}
                                            <View style={styles.colAmountCell}>
                                                {isTransferToIou ? (
                                                    <Text style={[styles.txLentAmount, { color: colors.success }]}>
                                                        {formatAmount(tx.amount)}
                                                    </Text>
                                                ) : (
                                                    <Text style={styles.txDashText}>—</Text>
                                                )}
                                            </View>

                                            {/* Borrowed / Received Column */}
                                            <View style={styles.colAmountCell}>
                                                {isExpenseOnIou ? (
                                                    <Text style={[styles.txBorrowedAmount, { color: colors.error }]}>
                                                        {formatAmount(tx.amount)}
                                                    </Text>
                                                ) : isPocketMoney ? (
                                                    <Text style={[styles.txPocketAmount, { color: '#8b5cf6' }]}>
                                                        +{formatAmount(tx.amount)}
                                                    </Text>
                                                ) : isSettlement ? (
                                                    <Text style={[styles.txSettledAmount, { color: colors.primary }]}>
                                                        {formatAmount(tx.amount)}
                                                    </Text>
                                                ) : (
                                                    <Text style={styles.txDashText}>—</Text>
                                                )}
                                            </View>
                                        </View>
                                    </TouchableOpacity>
                                );
                            })}
                        </Card>
                    )}
                </View>
            </ScrollView>

            {/* ── Add Pocket Money Modal ─────────────────────────────────── */}
            <Modal
                visible={pocketMoneyModalVisible}
                animationType="slide"
                transparent={true}
                onRequestClose={() => setPocketMoneyModalVisible(false)}
            >
                <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
                    <KeyboardModalContainer
                        active={pocketMoneyModalVisible}
                        style={styles.modalOverlay}
                    >
                        <View style={styles.modalCard}>
                            <ScrollView
                                showsVerticalScrollIndicator={false}
                                keyboardShouldPersistTaps="handled"
                                bounces={false}
                            >
                                <View style={styles.modalHeader}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                        <MaterialCommunityIcons name="cash-plus" size={22} color="#8b5cf6" />
                                        <Text style={styles.modalTitle}>Receive Money</Text>
                                    </View>
                                    <TouchableOpacity onPress={() => setPocketMoneyModalVisible(false)}>
                                        <MaterialCommunityIcons name="close" size={20} color={colors.textSecondary} />
                                    </TouchableOpacity>
                                </View>

                                <Text style={styles.modalSub}>
                                    Record money received from {account?.name} (e.g. gift, reimbursement, allowance, payment) into your account without adding to their IOU debt.
                                </Text>

                                <Text style={styles.inputLabel}>AMOUNT</Text>
                                <TextInput
                                    key={pocketMoneyModalVisible ? 'pocket-amt-open' : 'pocket-amt-closed'}
                                    style={[styles.textInput, { fontSize: 20, fontWeight: '700' }]}
                                    placeholder="₹ 0.00"
                                    placeholderTextColor={colors.textMuted}
                                    keyboardType="numeric"
                                    defaultValue={pocketAmount}
                                    onChangeText={setPocketAmount}
                                    autoCorrect={false}
                                    spellCheck={false}
                                    autoFocus
                                />

                                <Text style={styles.inputLabel}>NOTE / TITLE</Text>
                                <TextInput
                                    key={pocketMoneyModalVisible ? 'pocket-title-open' : 'pocket-title-closed'}
                                    style={styles.textInput}
                                    placeholder={`e.g. Payment from ${account?.name || 'Party'}`}
                                    placeholderTextColor={colors.textMuted}
                                    defaultValue={pocketTitle}
                                    onChangeText={setPocketTitle}
                                    autoCorrect={false}
                                    spellCheck={false}
                                />

                                <Text style={styles.inputLabel}>DEPOSIT INTO ACCOUNT</Text>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 16 }}>
                                    {realAccounts.map(acc => {
                                        const selected = pocketTargetAccountId === acc.id;
                                        return (
                                            <TouchableOpacity
                                                key={acc.id}
                                                style={[
                                                    styles.accSelectChip,
                                                    selected && { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.25)' : '#e0e7ff', borderColor: colors.primary }
                                                ]}
                                                onPress={() => setPocketTargetAccountId(acc.id)}
                                            >
                                                <MaterialCommunityIcons
                                                    name={acc.type === 'BANK' ? 'bank-outline' : acc.type === 'CREDIT' ? 'credit-card-outline' : acc.type === 'IOU' ? 'handshake-outline' : 'cash'}
                                                    size={15}
                                                    color={selected ? colors.primary : colors.textSecondary}
                                                />
                                                <Text style={[styles.accSelectChipText, selected && { color: colors.primary, fontWeight: '700' }]}>
                                                    {acc.name}
                                                </Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </ScrollView>

                                <View style={{ flexDirection: 'row', gap: 10 }}>
                                    <Button
                                        mode="outlined"
                                        style={{ flex: 1, borderRadius: 12 }}
                                        disabled={isSavingPocket}
                                        onPress={() => setPocketMoneyModalVisible(false)}
                                    >
                                        Cancel
                                    </Button>
                                    <Button
                                        mode="contained"
                                        buttonColor="#8b5cf6"
                                        textColor="#ffffff"
                                        loading={isSavingPocket}
                                        disabled={isSavingPocket}
                                        style={{ flex: 1, borderRadius: 12 }}
                                        onPress={handleSavePocketMoney}
                                    >
                                        {isSavingPocket ? 'Saving...' : 'Save'}
                                    </Button>
                                </View>
                            </ScrollView>
                        </View>
                    </KeyboardModalContainer>
                </TouchableWithoutFeedback>
            </Modal>

            {/* ── UPI QR Modal ────────────────────────────────────────────── */}
            <UpiQrDisplayModal
                visible={qrModalVisible}
                onClose={() => setQrModalVisible(false)}
                upiId={userUpiId}
                payeeName={account?.name || 'Friend'}
                amount={absPending}
            />

            {/* ── Export Statement Modal ──────────────────────────────────── */}
            {account && (
                <ExportStatementModal
                    visible={exportModalVisible}
                    onClose={() => setExportModalVisible(false)}
                    initialType="PARTY_IOU"
                    initialPartyAccount={account}
                />
            )}

            {/* ── Transaction Action Bottom Sheet / Modal ─────────────────── */}
            <Modal
                visible={!!selectedTxForAction}
                animationType="fade"
                transparent={true}
                onRequestClose={() => setSelectedTxForAction(null)}
            >
                <TouchableWithoutFeedback onPress={() => setSelectedTxForAction(null)}>
                    <View style={styles.modalOverlay}>
                        <TouchableWithoutFeedback onPress={(e) => e.stopPropagation()}>
                            <View style={styles.txActionCard}>
                                <View style={styles.modalHandle} />
                                {selectedTxForAction && (() => {
                                    const isTransferToIou = selectedTxForAction.type === 'TRANSFER' && selectedTxForAction.to_account_id === accountId;
                                    const isExpenseOnIou = selectedTxForAction.type === 'EXPENSE' && selectedTxForAction.account_id === accountId;
                                    const isSettlement = selectedTxForAction.type === 'TRANSFER' && selectedTxForAction.account_id === accountId;

                                    const typeLabel = isTransferToIou 
                                        ? 'Lent (You Gave)' 
                                        : isExpenseOnIou 
                                        ? 'Borrowed (You Took)' 
                                        : isSettlement 
                                        ? 'Settlement' 
                                        : 'Direct Income';

                                    const typeColor = isTransferToIou 
                                        ? colors.success 
                                        : isExpenseOnIou 
                                        ? colors.error 
                                        : isSettlement 
                                        ? colors.primary 
                                        : '#8b5cf6';

                                    return (
                                        <View>
                                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                                                <View style={{ flex: 1, marginRight: 10 }}>
                                                    <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }} numberOfLines={1}>
                                                        {selectedTxForAction.title}
                                                    </Text>
                                                    <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }}>
                                                        {selectedTxForAction.date.substring(0, 10)} • {typeLabel}
                                                    </Text>
                                                </View>
                                                <Text style={{ fontSize: 18, fontWeight: '900', color: typeColor }}>
                                                    {formatAmount(selectedTxForAction.amount)}
                                                </Text>
                                            </View>

                                            {selectedTxForAction.notes && (
                                                <View style={{ backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc', padding: 10, borderRadius: 8, marginBottom: 16 }}>
                                                    <Text style={{ fontSize: 12, color: colors.textSecondary, fontStyle: 'italic' }}>
                                                        💬 {selectedTxForAction.notes}
                                                    </Text>
                                                </View>
                                            )}

                                            <View style={{ gap: 10, marginTop: 8 }}>
                                                <TouchableOpacity
                                                    style={[styles.txActionOptionBtn, { borderColor: colors.primary }]}
                                                    onPress={() => {
                                                        const tx = selectedTxForAction;
                                                        setSelectedTxForAction(null);
                                                        if (tx.type === 'TRANSFER' && !tx.category_id && !tx.image_uri) {
                                                            router.push({
                                                                pathname: APP_ROUTES.ADD_TRANSFER,
                                                                params: { transferId: String(tx.id) },
                                                            });
                                                        } else {
                                                            router.push({
                                                                pathname: APP_ROUTES.ADD_TRANSACTION,
                                                                params: toRouteParams({
                                                                    transactionId: tx.id,
                                                                    isIou: true,
                                                                    iouAccountId: account?.id,
                                                                }),
                                                            });
                                                        }
                                                    }}
                                                    activeOpacity={0.7}
                                                >
                                                    <MaterialCommunityIcons name="pencil-outline" size={18} color={colors.primary} />
                                                    <Text style={[styles.txActionOptionText, { color: colors.primary }]}>
                                                        Edit Transaction
                                                    </Text>
                                                </TouchableOpacity>

                                                <TouchableOpacity
                                                    style={[styles.txActionOptionBtn, { borderColor: colors.error, backgroundColor: isDark ? 'rgba(239, 68, 68, 0.1)' : '#fef2f2' }, isMutatingLedger && { opacity: 0.65 }]}
                                                    onPress={() => handleDeleteTransaction(selectedTxForAction)}
                                                    activeOpacity={isMutatingLedger ? 1 : 0.7}
                                                    accessibilityState={{ busy: isMutatingLedger }}
                                                >
                                                    {isMutatingLedger ? (
                                                        <ActivityIndicator size="small" color={colors.error} />
                                                    ) : (
                                                        <MaterialCommunityIcons name="delete-outline" size={18} color={colors.error} />
                                                    )}
                                                    <Text style={[styles.txActionOptionText, { color: colors.error }]}>
                                                        {isMutatingLedger ? 'Deleting...' : 'Delete Transaction'}
                                                    </Text>
                                                </TouchableOpacity>

                                                <Button
                                                    mode="text"
                                                    textColor={colors.textSecondary}
                                                    onPress={() => setSelectedTxForAction(null)}
                                                    style={{ marginTop: 4 }}
                                                >
                                                    Close
                                                </Button>
                                            </View>
                                        </View>
                                    );
                                })()}
                            </View>
                        </TouchableWithoutFeedback>
                    </View>
                </TouchableWithoutFeedback>
            </Modal>

            {/* ── Ledger More Actions Menu Modal ──────────────────────────── */}
            <Modal
                visible={isMenuModalVisible}
                animationType="fade"
                transparent={true}
                onRequestClose={() => setIsMenuModalVisible(false)}
            >
                <TouchableWithoutFeedback onPress={() => setIsMenuModalVisible(false)}>
                    <View style={styles.modalOverlay}>
                        <TouchableWithoutFeedback onPress={(e) => e.stopPropagation()}>
                            <View style={styles.menuModalCard}>
                                <View style={styles.modalHandle} />
                                <Text style={styles.menuModalTitle}>Ledger Options</Text>

                                <TouchableOpacity
                                    style={styles.menuModalItem}
                                    onPress={handleCleanPastSettlements}
                                    activeOpacity={0.7}
                                >
                                    <View style={[styles.menuItemIconBox, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#e0e7ff' }]}>
                                        <MaterialCommunityIcons name="broom" size={20} color={colors.primary} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.menuItemTitle}>Keep Only Since Last Settlement</Text>
                                        <Text style={styles.menuItemSubtitle}>
                                            Deletes historical transactions up to last settlement without altering any account balances.
                                        </Text>
                                    </View>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={styles.menuModalItem}
                                    onPress={handleClearAllHistoryKeepBalance}
                                    activeOpacity={0.7}
                                >
                                    <View style={[styles.menuItemIconBox, { backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : '#fee2e2' }]}>
                                        <MaterialCommunityIcons name="delete-sweep-outline" size={20} color={colors.error} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.menuItemTitle, { color: colors.error }]}>Clear All History (Keep Balance)</Text>
                                        <Text style={styles.menuItemSubtitle}>
                                            Clears all transaction logs while preserving current balance ({formatAmount(account?.balance || 0)}).
                                        </Text>
                                    </View>
                                </TouchableOpacity>

                                <TouchableOpacity
                                    style={styles.menuModalItem}
                                    onPress={() => {
                                        setIsMenuModalVisible(false);
                                        setExportModalVisible(true);
                                    }}
                                    activeOpacity={0.7}
                                >
                                    <View style={[styles.menuItemIconBox, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.2)' : '#d1fae5' }]}>
                                        <MaterialCommunityIcons name="file-export-outline" size={20} color={colors.success} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={styles.menuItemTitle}>Export Statement</Text>
                                        <Text style={styles.menuItemSubtitle}>
                                            Download PDF, Excel, or CSV ledger report.
                                        </Text>
                                    </View>
                                </TouchableOpacity>

                                <Button
                                    mode="outlined"
                                    onPress={() => setIsMenuModalVisible(false)}
                                    style={{ marginTop: 12, borderRadius: 12 }}
                                    textColor={colors.textSecondary}
                                >
                                    Cancel
                                </Button>
                            </View>
                        </TouchableWithoutFeedback>
                    </View>
                </TouchableWithoutFeedback>
            </Modal>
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
    headerTitleContainer: {
        flex: 1,
        marginLeft: 12,
    },
    headerTitle: {
        fontSize: 17,
        fontWeight: '800',
        color: colors.text,
    },
    headerSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 1,
    },
    iconBtn: {
        padding: 7,
        borderRadius: 12,
        backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
        borderWidth: 1,
        borderColor: colors.border,
    },
    heroCard: {
        margin: 16,
        marginBottom: 10,
        padding: 16,
        ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 18, elevated: 'high' }),
    },
    avatarRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    avatarCircle: {
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
    },
    heroPersonName: {
        fontSize: 18,
        fontWeight: '800',
        color: colors.text,
    },
    statusBadgeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 4,
    },
    statusTag: {
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    statusTagText: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.3,
    },
    heroColumnsRow: {
        flexDirection: 'row',
        marginTop: 14,
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: colors.border,
    },
    heroColBox: {
        flex: 1,
        paddingHorizontal: 8,
    },
    heroColLabel: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.3,
    },
    heroColAmount: {
        fontSize: 16,
        fontWeight: '800',
    },
    heroColCount: {
        fontSize: 10,
        color: colors.textSecondary,
        marginTop: 2,
    },
    pocketMoneyBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 12,
        paddingTop: 10,
        borderTopWidth: 1,
        borderTopColor: colors.border,
    },
    pocketMoneyBannerText: {
        fontSize: 11,
        fontWeight: '700',
    },
    actionsContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 16,
        marginBottom: 12,
    },
    actionBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 9,
        paddingHorizontal: 6,
        borderRadius: 12,
        gap: 4,
    },
    actionBtnOutlined: {
        backgroundColor: 'transparent',
        borderWidth: 1,
    },
    actionBtnText: {
        fontSize: 11,
        fontWeight: '800',
    },
    controlsSection: {
        paddingHorizontal: 16,
        marginBottom: 12,
    },
    searchBox: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 12,
        paddingHorizontal: 12,
        height: 40,
        marginBottom: 10,
    },
    searchInput: {
        flex: 1,
        marginLeft: 8,
        fontSize: 13,
    },
    filterTabsRow: {
        gap: 6,
    },
    filterChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 20,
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
        color: colors.onPrimary,
    },
    ledgerSection: {
        paddingHorizontal: 16,
    },
    ledgerTableHeader: {
        flexDirection: 'row',
        backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 10,
        marginBottom: 6,
    },
    ledgerColHeader: {
        fontSize: 10,
        fontWeight: '800',
        color: colors.textSecondary,
        letterSpacing: 0.4,
    },
    colLentHeader: {
        flex: 1,
        textAlign: 'right',
        color: colors.success,
    },
    colBorrowedHeader: {
        flex: 1.2,
        textAlign: 'right',
        color: colors.error,
    },
    ledgerCard: {
        backgroundColor: colors.surface,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: colors.border,
        overflow: 'hidden',
    },
    txRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    rowDivider: {
        height: 1,
    },
    txTitle: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.text,
    },
    aiLedgerBadge: {
        paddingHorizontal: 5,
        paddingVertical: 1.5,
        borderRadius: 6,
        alignSelf: 'center',
    },
    aiLedgerBadgeText: {
        fontSize: 10,
        fontWeight: '800',
    },
    txMetaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 3,
    },
    txDate: {
        fontSize: 11,
        color: colors.textSecondary,
    },
    txNotes: {
        fontSize: 10.5,
        color: colors.textMuted,
        marginTop: 2,
        fontStyle: 'italic',
    },
    settlePill: {
        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#e0e7ff',
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: 6,
    },
    settlePillText: {
        fontSize: 9.5,
        fontWeight: '800',
        color: colors.primary,
    },
    txCatName: {
        fontSize: 10.5,
        fontWeight: '600',
    },
    colAmountCell: {
        flex: 1,
        alignItems: 'flex-end',
        justifyContent: 'center',
    },
    txLentAmount: {
        fontSize: 12.5,
        fontWeight: '800',
    },
    txBorrowedAmount: {
        fontSize: 12.5,
        fontWeight: '800',
    },
    txPocketAmount: {
        fontSize: 12.5,
        fontWeight: '800',
    },
    txSettledAmount: {
        fontSize: 12.5,
        fontWeight: '800',
    },
    txDashText: {
        fontSize: 13,
        color: colors.textMuted,
    },
    emptyContainer: {
        padding: 32,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: colors.surface,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.border,
        marginTop: 10,
    },
    emptyTitle: {
        fontSize: 15,
        fontWeight: '800',
        color: colors.text,
        marginTop: 10,
    },
    emptySubtitle: {
        fontSize: 12,
        color: colors.textSecondary,
        textAlign: 'center',
        marginTop: 4,
        lineHeight: 17,
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0,0,0,0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    modalCard: {
        width: '100%',
        backgroundColor: colors.surface,
        borderRadius: 18,
        padding: 20,
        borderWidth: 1,
        borderColor: colors.border,
    },
    modalHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
    },
    modalTitle: {
        fontSize: 16,
        fontWeight: '800',
        color: colors.text,
    },
    modalSub: {
        fontSize: 12,
        color: colors.textSecondary,
        marginBottom: 16,
        lineHeight: 16,
    },
    inputLabel: {
        fontSize: 10.5,
        fontWeight: '800',
        color: colors.textSecondary,
        marginBottom: 6,
        letterSpacing: 0.4,
    },
    textInput: {
        backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 10,
        color: colors.text,
        marginBottom: 14,
        fontSize: 14,
    },
    accSelectChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 10,
        backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
        borderWidth: 1,
        borderColor: colors.border,
        marginRight: 8,
    },
    accSelectChipText: {
        fontSize: 12,
        color: colors.text,
    },
    modalHandle: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: colors.border,
        alignSelf: 'center',
        marginBottom: 14,
    },
    txActionCard: {
        backgroundColor: colors.surface,
        borderRadius: 20,
        padding: 20,
        width: '90%',
        maxWidth: 400,
        maxHeight: '85%',
        elevation: 6,
        borderWidth: 1,
        borderColor: colors.border,
    },
    txActionOptionBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 11,
        borderRadius: 12,
        borderWidth: 1,
        gap: 8,
    },
    txActionOptionText: {
        fontSize: 13,
        fontWeight: '700',
    },
    menuModalCard: {
        backgroundColor: colors.surface,
        borderRadius: 20,
        padding: 20,
        width: '90%',
        maxWidth: 420,
        maxHeight: '85%',
        elevation: 6,
        borderWidth: 1,
        borderColor: colors.border,
    },
    menuModalTitle: {
        fontSize: 16,
        fontWeight: '800',
        color: colors.text,
        marginBottom: 14,
    },
    menuModalItem: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: colors.divider,
        gap: 12,
    },
    menuItemIconBox: {
        width: 36,
        height: 36,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 2,
    },
    menuItemTitle: {
        fontSize: 13,
        fontWeight: '700',
        color: colors.text,
    },
    menuItemSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 2,
        lineHeight: 15,
    },
});

