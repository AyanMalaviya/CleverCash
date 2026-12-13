// src/screens/BalanceFixScreen.tsx
import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import {
    View,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    Alert,
    Platform,
    StatusBar,
    Modal,
    Pressable,
    RefreshControl,
    TextInput,
    useWindowDimensions,
} from 'react-native';
import {
    Text,
    Button,
    TextInput as PaperInput,
    ActivityIndicator,
    IconButton,
    Divider,
} from 'react-native-paper';
import { NativeDateTimePicker } from '../components/ui/NativeDateTimePicker';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { APP_ROUTES } from '../navigation/routes';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { Account, BalanceAdjustment, Transaction } from '../types/database';
import {
    getAccounts,
    getTransactionsByAccount,
    getBalanceAdjustments,
    previewAccountPointCalibration,
    calibrateAccountBalanceAtPoint,
    updateBalanceAdjustment,
    deleteBalanceAdjustment,
    CalibrationAnchor,
    CalibrationMode,
    CalibrationPreview,
    AdjustmentPropagationMode,
} from '../database/services';
import { computeTxBalanceMap, parseTxDate, round2, txAffectsBalance } from '../utils/balanceTimeline';
import { formatTxDateTime, loadStoredTimezone } from '../utils/dateUtils';
import { AppIcon3D } from '../components/AppIcon3D';
import { GlassSheenOverlay, KeyboardModalContainer, RelatedScreenLink, getGlassCardStyle } from '../components/ui';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { showActionFeedback } from '../services/FeedbackToastService';
import {
    askBalanceFixGuide,
    BalanceFixAiStatus,
    BalanceFixWholeAppContext,
    buildBalanceFixWholeAppContext,
    getBalanceFixAiStatus,
    hasWholeAppContext,
    MAX_BALANCE_FIX_PROMPT_CHARS,
    MAX_DAILY_BALANCE_FIX_QUERIES,
} from '../services/BalanceFixAiService';
import { clearUserGeminiApiKey, saveUserGeminiApiKey } from '../services/HelpAiService';

type ScreenTab = 'TIMELINE' | 'ADJUSTMENTS';
type AnchorType = 'TX_AFTER' | 'TX_BEFORE' | 'DATE';

type CombinedTimelineItem =
    | { kind: 'TX'; ms: number; id: number; tx: Transaction }
    | { kind: 'ADJ'; ms: number; id: number; adj: BalanceAdjustment };

const MODE_OPTIONS: {
    id: CalibrationMode;
    title: string;
    subtitle: string;
}[] = [
    {
        id: 'FROM_HERE_FORWARD',
        title: 'This Point & Later (Keep Older Locked)',
        subtitle: 'Updates this point, all later transactions & live balance. Older closing balances stay fixed.',
    },
    {
        id: 'RESET_LATER_FROM_HERE',
        title: 'Recalculate All Later From This Balance',
        subtitle: 'Removes intermediate manual adjustments after this point so later & live balances flow purely from transactions.',
    },
    {
        id: 'WHOLE_TIMELINE',
        title: 'Reflect Across Entire History (Older & Later)',
        subtitle: 'Shifts every transaction closing balance (older, this, and later) and live balance by the exact difference.',
    },
    {
        id: 'UP_TO_HERE_ONLY',
        title: 'This & Older Only (Keep Current Balance Fixed)',
        subtitle: 'Updates balances up to this point without changing your live current balance or latest transactions.',
    },
];

export default function BalanceFixScreen() {
    const router = useRouter();
    const localParams = useLocalSearchParams<{ accountId?: string; initialTab?: string }>();
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { formatAmount, currencySymbol } = useCurrency();
    const { currentLanguage } = useLanguage();
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    const paramAccountId: number | undefined = localParams.accountId ? Number(localParams.accountId) : undefined;
    const paramInitialTab: ScreenTab = localParams.initialTab === 'ADJUSTMENTS' ? 'ADJUSTMENTS' : 'TIMELINE';

    const [accounts, setAccounts] = useState<Account[]>([]);
    const [selectedAccountId, setSelectedAccountId] = useState<number | null>(paramAccountId ?? null);
    const [activeTab, setActiveTab] = useState<ScreenTab>(paramInitialTab);

    const [txs, setTxs] = useState<Transaction[]>([]);
    const [adjustments, setAdjustments] = useState<BalanceAdjustment[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [saving, setSaving] = useState(false);
    const { isRunning: isMutating, run: runLocked } = useAsyncAction('Balance update in progress...');
    const isBusy = saving || isMutating;
    const isMountedRef = useRef(true);
    const selectedAccountIdRef = useRef<number | null>(paramAccountId ?? null);
    const lastParamAccountIdRef = useRef<number | undefined>(undefined);
    const loadSeqRef = useRef(0);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    // Point Calibration Modal Sheet state
    const [showPointSheet, setShowPointSheet] = useState(false);
    const [anchorType, setAnchorType] = useState<AnchorType>('TX_AFTER');
    const [selectedTxId, setSelectedTxId] = useState<number | null>(null);
    const [customDate, setCustomDate] = useState<Date>(() => new Date());
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [showTimePicker, setShowTimePicker] = useState(false);
    const [targetBalanceStr, setTargetBalanceStr] = useState('');
    const [targetInputKey, setTargetInputKey] = useState(0);
    const [noteStr, setNoteStr] = useState('');
    const [selectedMode, setSelectedMode] = useState<CalibrationMode>('FROM_HERE_FORWARD');
    const [previews, setPreviews] = useState<Partial<Record<CalibrationMode, CalibrationPreview>>>({});

    // Edit Adjustment Modal Sheet state
    const [editingAdj, setEditingAdj] = useState<BalanceAdjustment | null>(null);
    const [editAdjDeltaStr, setEditAdjDeltaStr] = useState('');
    const [editAdjDate, setEditAdjDate] = useState<Date>(() => new Date());
    const [editAdjNote, setEditAdjNote] = useState('');
    const [editAdjMode, setEditAdjMode] = useState<AdjustmentPropagationMode>('AFFECT_CURRENT_AND_LATER');
    const [showEditAdjDatePicker, setShowEditAdjDatePicker] = useState(false);
    const [showEditAdjTimePicker, setShowEditAdjTimePicker] = useState(false);

    // Read-only AI Balance Advisor Modal state
    const [showAiSheet, setShowAiSheet] = useState(false);
    const [aiStatus, setAiStatus] = useState<BalanceFixAiStatus>({
        configured: false,
        source: 'none',
        remainingToday: MAX_DAILY_BALANCE_FIX_QUERIES,
        dailyLimit: MAX_DAILY_BALANCE_FIX_QUERIES,
        usedToday: 0,
        cooldownSecondsLeft: 0,
    });
    const [aiContext, setAiContext] = useState<BalanceFixWholeAppContext | null>(null);
    const [aiContextLoading, setAiContextLoading] = useState(false);
    const [aiPrompt, setAiPrompt] = useState('');
    const [aiAnswer, setAiAnswer] = useState<string | null>(null);
    const [aiFromCache, setAiFromCache] = useState(false);
    const [aiModelUsed, setAiModelUsed] = useState<string | undefined>(undefined);
    const [aiError, setAiError] = useState<string | null>(null);
    const [aiKeyModalVisible, setAiKeyModalVisible] = useState(false);
    const [draftAiKey, setDraftAiKey] = useState('');
    const { isRunning: aiLoading, run: runAskBalanceAi } = useAsyncAction({
        busyMessage: 'Analyzing ledger context...',
    });
    const { isRunning: aiKeySaving, run: runAiKeyMutation } = useAsyncAction({
        busyMessage: 'Saving Gemini key...',
    });

    const selectedAccount = useMemo(
        () => accounts.find((a) => a.id === selectedAccountId) || accounts[0] || null,
        [accounts, selectedAccountId]
    );

    const loadScreenData = useCallback(async (targetAccId?: number | null) => {
        const seq = ++loadSeqRef.current;
        try {
            await loadStoredTimezone();
            const fetchedAccounts = await getAccounts();
            if (!isMountedRef.current || seq !== loadSeqRef.current) return;
            setAccounts(fetchedAccounts);

            const resolvedId = targetAccId ?? selectedAccountIdRef.current ?? paramAccountId ?? fetchedAccounts[0]?.id ?? null;
            const validAcc = fetchedAccounts.find((a) => a.id === resolvedId) || fetchedAccounts[0] || null;
            if (validAcc) {
                selectedAccountIdRef.current = validAcc.id;
                setSelectedAccountId(validAcc.id);
                const [fetchedTxs, fetchedAdjs] = await Promise.all([
                    getTransactionsByAccount(validAcc.id),
                    getBalanceAdjustments(validAcc.id),
                ]);
                if (!isMountedRef.current || seq !== loadSeqRef.current) return;
                setTxs(fetchedTxs);
                setAdjustments(fetchedAdjs);
            } else {
                setTxs([]);
                setAdjustments([]);
            }
        } catch (err) {
            console.warn('[BalanceFixScreen] Load error:', err);
        } finally {
            if (isMountedRef.current && seq === loadSeqRef.current) {
                setLoading(false);
                setRefreshing(false);
            }
        }
    }, [paramAccountId]);

    useFocusEffect(
        useCallback(() => {
            if (paramAccountId && lastParamAccountIdRef.current !== paramAccountId) {
                lastParamAccountIdRef.current = paramAccountId;
                selectedAccountIdRef.current = paramAccountId;
                setSelectedAccountId(paramAccountId);
                loadScreenData(paramAccountId);
            } else {
                loadScreenData();
            }
        }, [paramAccountId, loadScreenData])
    );

    const handleSelectAccount = useCallback((accId: number) => {
        if (accId === selectedAccountIdRef.current) return;
        selectedAccountIdRef.current = accId;
        setSelectedAccountId(accId);
        setLoading(true);
        loadScreenData(accId);
    }, [loadScreenData]);

    const handleRefresh = useCallback(() => {
        if (isBusy) {
            showActionFeedback('Please wait, balance update in progress...');
            return;
        }
        setRefreshing(true);
        loadScreenData(selectedAccountIdRef.current);
    }, [isBusy, loadScreenData]);

    const loadAiAdvisorState = useCallback(async (accId?: number | null) => {
        setAiContextLoading(true);
        try {
            const [status, ctx] = await Promise.all([
                getBalanceFixAiStatus(),
                buildBalanceFixWholeAppContext(accId ?? selectedAccountIdRef.current),
            ]);
            if (!isMountedRef.current) return;
            setAiStatus(status);
            setAiContext(ctx);
        } catch {
            if (isMountedRef.current) setAiContext(null);
        } finally {
            if (isMountedRef.current) setAiContextLoading(false);
        }
    }, []);

    const handleOpenAiAdvisor = useCallback(() => {
        setAiError(null);
        setShowAiSheet(true);
        void loadAiAdvisorState(selectedAccount?.id ?? selectedAccountIdRef.current);
    }, [loadAiAdvisorState, selectedAccount?.id]);

    const handleAskBalanceAi = useCallback(() => {
        if (aiStatus.remainingToday <= 0) return;
        void runAskBalanceAi(async () => {
            if (isMountedRef.current) setAiError(null);
            // Refresh latest whole-app context right before asking so model only runs on verified full context
            const latestCtx =
                aiContext ||
                (await buildBalanceFixWholeAppContext(selectedAccount?.id ?? selectedAccountIdRef.current));
            if (isMountedRef.current && latestCtx) setAiContext(latestCtx);

            const res = await askBalanceFixGuide(aiPrompt, latestCtx, currentLanguage);
            if (!isMountedRef.current) return;
            if (res.ok && res.answer) {
                setAiAnswer(res.answer);
                setAiFromCache(Boolean(res.fromCache));
                setAiModelUsed(res.modelUsed);
            } else if (res.error) {
                setAiError(res.error);
            }
            const nextStatus = await getBalanceFixAiStatus();
            if (isMountedRef.current) setAiStatus(nextStatus);
        });
    }, [aiContext, aiPrompt, aiStatus.remainingToday, currentLanguage, runAskBalanceAi, selectedAccount?.id]);

    const handleSaveAiKey = useCallback(() => {
        if (!draftAiKey.trim()) return;
        void runAiKeyMutation(async () => {
            await saveUserGeminiApiKey(draftAiKey);
            if (!isMountedRef.current) return;
            setDraftAiKey('');
            setAiKeyModalVisible(false);
            setAiError(null);
            await loadAiAdvisorState(selectedAccount?.id ?? selectedAccountIdRef.current);
        });
    }, [draftAiKey, loadAiAdvisorState, runAiKeyMutation, selectedAccount?.id]);

    const handleRemoveAiKey = useCallback(() => {
        void runAiKeyMutation(async () => {
            await clearUserGeminiApiKey();
            if (!isMountedRef.current) return;
            setDraftAiKey('');
            setAiKeyModalVisible(false);
            setAiAnswer(null);
            setAiError(null);
            await loadAiAdvisorState(selectedAccount?.id ?? selectedAccountIdRef.current);
        });
    }, [loadAiAdvisorState, runAiKeyMutation, selectedAccount?.id]);

    const aiContextValidation = useMemo(() => hasWholeAppContext(aiContext), [aiContext]);

    const accBalMap = useMemo(() => {
        if (!selectedAccount) return {};
        const accMap = new Map<number, Account>([[selectedAccount.id, selectedAccount]]);
        return computeTxBalanceMap(txs, [selectedAccount], accMap, adjustments);
    }, [selectedAccount, txs, adjustments]);

    const combinedTimeline = useMemo<CombinedTimelineItem[]>(() => {
        const list: CombinedTimelineItem[] = [
            ...txs.map((tx): CombinedTimelineItem => ({
                kind: 'TX',
                ms: parseTxDate(tx.date).getTime(),
                id: tx.id || 0,
                tx,
            })),
            ...adjustments.map((adj): CombinedTimelineItem => ({
                kind: 'ADJ',
                ms: parseTxDate(adj.date).getTime(),
                id: adj.id || 0,
                adj,
            })),
        ];
        list.sort((a, b) => {
            if (b.ms !== a.ms) return b.ms - a.ms;
            if (a.kind !== b.kind) return b.kind === 'ADJ' ? 1 : -1;
            return b.id - a.id;
        });
        return list;
    }, [txs, adjustments]);

    const getTxClosingForAccount = useCallback(
        (tx: Transaction): number => {
            const info = accBalMap[tx.id];
            if (!info || !selectedAccount) return selectedAccount?.balance ?? 0;
            if (tx.type === 'TRANSFER' && tx.to_account_id === selectedAccount.id && tx.account_id !== selectedAccount.id) {
                return info.toAccountBalance ?? info.accountBalance;
            }
            return info.accountBalance;
        },
        [accBalMap, selectedAccount]
    );

    const getTxBeforeForAccount = useCallback(
        (tx: Transaction): number => {
            const info = accBalMap[tx.id];
            if (!info || !selectedAccount) return selectedAccount?.balance ?? 0;
            if (tx.type === 'TRANSFER' && tx.to_account_id === selectedAccount.id && tx.account_id !== selectedAccount.id) {
                return info.toAccountBalanceBefore ?? info.accountBalanceBefore;
            }
            return info.accountBalanceBefore;
        },
        [accBalMap, selectedAccount]
    );

    const openPointForTx = useCallback(
        (tx: Transaction, pos: 'AFTER' | 'BEFORE' = 'AFTER') => {
            setAnchorType(pos === 'BEFORE' ? 'TX_BEFORE' : 'TX_AFTER');
            setSelectedTxId(tx.id);
            const currentVal = pos === 'BEFORE' ? getTxBeforeForAccount(tx) : getTxClosingForAccount(tx);
            setTargetBalanceStr(String(currentVal));
            setTargetInputKey((k) => k + 1);
            setNoteStr('');
            setSelectedMode('FROM_HERE_FORWARD');
            setShowPointSheet(true);
        },
        [getTxBeforeForAccount, getTxClosingForAccount]
    );

    const openPointForCustomDate = useCallback(() => {
        if (!selectedAccount) return;
        setAnchorType('DATE');
        setSelectedTxId(null);
        setCustomDate(new Date());
        setTargetBalanceStr(String(selectedAccount.balance));
        setTargetInputKey((k) => k + 1);
        setNoteStr('');
        setSelectedMode('FROM_HERE_FORWARD');
        setShowPointSheet(true);
    }, [selectedAccount]);

    const currentAnchor: CalibrationAnchor | null = useMemo(() => {
        if (anchorType === 'DATE' || !selectedTxId) {
            return { kind: 'DATE', dateIso: customDate.toISOString() };
        }
        return {
            kind: 'TX',
            txId: selectedTxId,
            position: anchorType === 'TX_BEFORE' ? 'BEFORE' : 'AFTER',
        };
    }, [anchorType, selectedTxId, customDate]);

    const selectedTxObj = useMemo(
        () => txs.find((t) => t.id === selectedTxId) || null,
        [txs, selectedTxId]
    );

    const parsedTargetBalance = useMemo(() => {
        const cleaned = targetBalanceStr.replace(/,/g, '').trim();
        const num = parseFloat(cleaned);
        return isNaN(num) ? null : round2(num);
    }, [targetBalanceStr]);

    useEffect(() => {
        if (!showPointSheet || !selectedAccount || !currentAnchor || parsedTargetBalance === null) return;
        let active = true;
        const modes: CalibrationMode[] = [
            'FROM_HERE_FORWARD',
            'RESET_LATER_FROM_HERE',
            'WHOLE_TIMELINE',
            'UP_TO_HERE_ONLY',
        ];
        const debounceTimer = setTimeout(() => {
            Promise.all(
                modes.map((m) => previewAccountPointCalibration(selectedAccount.id, parsedTargetBalance, currentAnchor, m))
            )
                .then((results) => {
                    if (!active || !isMountedRef.current) return;
                    const next: Partial<Record<CalibrationMode, CalibrationPreview>> = {};
                    modes.forEach((m, i) => {
                        if (results[i]) next[m] = results[i]!;
                    });
                    setPreviews(next);
                })
                .catch(() => {});
        }, 160);
        return () => {
            active = false;
            clearTimeout(debounceTimer);
        };
    }, [showPointSheet, selectedAccount, currentAnchor, parsedTargetBalance, txs.length, adjustments.length]);

    const hasAdjustmentsAfterAnchor = (previews.FROM_HERE_FORWARD?.adjustmentsAfterCount ?? 0) > 0;
    const effectiveMode: CalibrationMode =
        selectedMode === 'RESET_LATER_FROM_HERE' && !hasAdjustmentsAfterAnchor
            ? 'FROM_HERE_FORWARD'
            : selectedMode;
    const activePreview = previews[effectiveMode] || null;

    const handleSwitchPointAnchorType = (nextType: AnchorType) => {
        setAnchorType(nextType);
        if (!selectedAccount) return;
        if (nextType === 'DATE') {
            setTargetBalanceStr(String(selectedAccount.balance));
            setTargetInputKey((k) => k + 1);
            return;
        }
        const tx = selectedTxObj || txs[0];
        if (tx) {
            setSelectedTxId(tx.id);
            const val = nextType === 'TX_BEFORE' ? getTxBeforeForAccount(tx) : getTxClosingForAccount(tx);
            setTargetBalanceStr(String(val));
            setTargetInputKey((k) => k + 1);
        }
    };

    const handleApplyCalibration = async () => {
        if (!selectedAccount || !currentAnchor || parsedTargetBalance === null) {
            Alert.alert('Invalid Amount', 'Please enter a valid target balance.');
            return;
        }
        await runLocked(
            async () => {
                setSaving(true);
                try {
                    const res = await calibrateAccountBalanceAtPoint(
                        selectedAccount.id,
                        parsedTargetBalance,
                        currentAnchor,
                        effectiveMode,
                        noteStr
                    );
                    if (!isMountedRef.current) return;
                    setShowPointSheet(false);
                    await loadScreenData(selectedAccount.id);
                    if (isMountedRef.current) {
                        Alert.alert(
                            'Balance Fixed ✅',
                            `"${selectedAccount.name}" at this point is now ${formatAmount(res.targetBalance)}.\nCurrent balance: ${formatAmount(res.liveBalanceAfter)}`
                        );
                    }
                } catch (err: any) {
                    if (isMountedRef.current) Alert.alert('Error', err?.message || 'Failed to update balance.');
                } finally {
                    if (isMountedRef.current) setSaving(false);
                }
            },
            { busyMessage: 'Applying balance fix...' }
        );
    };

    const openEditAdjustment = (adj: BalanceAdjustment) => {
        if (isBusy) {
            showActionFeedback('Please wait, balance update in progress...');
            return;
        }
        setEditingAdj(adj);
        setEditAdjDeltaStr(String(adj.delta));
        setEditAdjDate(parseTxDate(adj.date));
        setEditAdjNote(adj.note || '');
        setEditAdjMode('AFFECT_CURRENT_AND_LATER');
    };

    const handleSaveEditedAdjustment = async () => {
        if (!editingAdj || !selectedAccount) return;
        const parsedDelta = parseFloat(editAdjDeltaStr.trim());
        if (isNaN(parsedDelta)) {
            Alert.alert('Invalid Amount', 'Enter a valid adjustment delta (positive, negative, or 0).');
            return;
        }
        await runLocked(
            async () => {
                setSaving(true);
                try {
                    await updateBalanceAdjustment(
                        editingAdj.id,
                        {
                            delta: round2(parsedDelta),
                            date: editAdjDate.toISOString(),
                            note: editAdjNote,
                        },
                        editAdjMode
                    );
                    if (!isMountedRef.current) return;
                    setEditingAdj(null);
                    await loadScreenData(selectedAccount.id);
                } catch (err: any) {
                    if (isMountedRef.current) Alert.alert('Error', err?.message || 'Failed to update adjustment.');
                } finally {
                    if (isMountedRef.current) setSaving(false);
                }
            },
            { busyMessage: 'Saving adjustment...' }
        );
    };

    const handleDeleteAdjustment = (adj: BalanceAdjustment) => {
        if (!selectedAccount) return;
        if (isBusy) {
            showActionFeedback('Balance change already in progress...');
            return;
        }
        const signText = adj.delta >= 0 ? `+${formatAmount(adj.delta)}` : `-${formatAmount(Math.abs(adj.delta))}`;
        Alert.alert(
            'Remove Manual Adjustment',
            `Remove this ${signText} change from ${formatTxDateTime(adj.date)}?\n\nChoose how balances should update:`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Keep Current Balance (Fix Older)',
                    onPress: () => {
                        runLocked(
                            async () => {
                                setSaving(true);
                                try {
                                    await deleteBalanceAdjustment(adj.id, 'KEEP_CURRENT_ADJUST_OLDER');
                                    await loadScreenData(selectedAccount.id);
                                } catch (e: any) {
                                    if (isMountedRef.current) Alert.alert('Error', e?.message || 'Could not remove adjustment.');
                                } finally {
                                    if (isMountedRef.current) setSaving(false);
                                }
                            },
                            { busyMessage: 'Removing adjustment...' }
                        );
                    },
                },
                {
                    text: 'Revert From Current & Later',
                    style: 'destructive',
                    onPress: () => {
                        runLocked(
                            async () => {
                                setSaving(true);
                                try {
                                    await deleteBalanceAdjustment(adj.id, 'AFFECT_CURRENT_AND_LATER');
                                    await loadScreenData(selectedAccount.id);
                                } catch (e: any) {
                                    if (isMountedRef.current) Alert.alert('Error', e?.message || 'Could not remove adjustment.');
                                } finally {
                                    if (isMountedRef.current) setSaving(false);
                                }
                            },
                            { busyMessage: 'Removing adjustment...' }
                        );
                    },
                },
            ]
        );
    };

    const visibleModes = useMemo(
        () => MODE_OPTIONS.filter((m) => m.id !== 'RESET_LATER_FROM_HERE' || hasAdjustmentsAfterAnchor),
        [hasAdjustmentsAfterAnchor]
    );

    const topInset = Platform.OS === 'android' ? Math.max(insets.top, StatusBar.currentHeight || 0) : insets.top;

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            {/* Header */}
            <View style={[styles.header, { paddingTop: Math.max(topInset, 12), backgroundColor: colors.card, borderBottomColor: colors.border }]}>
                <IconButton icon="arrow-left" size={22} iconColor={colors.text} onPress={() => router.back()} />
                <View style={{ flex: 1 }}>
                    <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
                        Fix Balances & History
                    </Text>
                    <Text style={[styles.headerSub, { color: colors.textSecondary }]} numberOfLines={1}>
                        Inspect manual changes & re-anchor point balances
                    </Text>
                </View>
                <TouchableOpacity
                    testID="balance-fix-ai-open-btn"
                    activeOpacity={0.75}
                    onPress={handleOpenAiAdvisor}
                    style={[
                        styles.aiHeaderBtn,
                        {
                            backgroundColor: isDark ? 'rgba(99,102,241,0.18)' : '#eef2ff',
                            borderColor: isDark ? 'rgba(129,140,248,0.35)' : '#c7d2fe',
                        },
                    ]}
                >
                    <MaterialCommunityIcons name="creation" size={14} color={colors.primary} />
                    <Text style={[styles.aiHeaderBtnText, { color: colors.primary }]}>AI Help</Text>
                </TouchableOpacity>
                <IconButton icon="refresh" size={20} iconColor={colors.primary} onPress={handleRefresh} />
            </View>

            {/* Account Picker Strip */}
            {accounts.length > 0 && (
                <View style={[styles.accountStripWrapper, { backgroundColor: colors.card, borderBottomColor: colors.border }]}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.accountStrip}>
                        {accounts.map((acc) => {
                            const active = selectedAccount?.id === acc.id;
                            return (
                                <TouchableOpacity
                                    key={acc.id}
                                    onPress={() => handleSelectAccount(acc.id)}
                                    activeOpacity={0.75}
                                    style={[
                                        styles.accChip,
                                        {
                                            backgroundColor: active ? colors.primary + '16' : colors.surfaceVariant,
                                            borderColor: active ? colors.primary : colors.border,
                                        },
                                    ]}
                                >
                                    <AppIcon3D
                                        name={acc.type === 'BANK' ? 'bank' : acc.type === 'CASH' ? 'cash' : acc.type === 'CREDIT' ? 'credit' : 'iou'}
                                        size="xsmall"
                                    />
                                    <View>
                                        <Text style={{ fontSize: 12, fontWeight: '700', color: active ? colors.primary : colors.text }} numberOfLines={1}>
                                            {acc.name}
                                        </Text>
                                        <Text style={{ fontSize: 10.5, fontWeight: '600', color: colors.textSecondary }}>
                                            {formatAmount(acc.balance)}
                                        </Text>
                                    </View>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>
                </View>
            )}

            {loading ? (
                <View style={styles.centerContainer}>
                    <ActivityIndicator size="large" color={colors.primary} />
                </View>
            ) : !selectedAccount ? (
                <View style={styles.centerContainer}>
                    <MaterialCommunityIcons name="bank-off-outline" size={64} color={colors.textMuted} />
                    <Text style={[styles.emptyTitle, { color: colors.text }]}>No Accounts Found</Text>
                    <Text style={[styles.emptyDesc, { color: colors.textSecondary }]}>
                        Create an account first to view its balance timeline and manual adjustments.
                    </Text>
                    <RelatedScreenLink
                        testID="balance-fix-empty-add-account-link"
                        icon="bank-plus"
                        prompt="Need to create an account?"
                        actionLabel="Add Account"
                        onPress={() => router.push(APP_ROUTES.ADD_ACCOUNT)}
                        style={{ marginTop: 10, width: '100%' }}
                    />
                </View>
            ) : (
                <ScrollView
                    showsVerticalScrollIndicator={false}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} colors={[colors.primary]} />}
                    contentContainerStyle={{ padding: 14, paddingBottom: Math.max(insets.bottom, 20) + 24, gap: 12 }}
                >
                    {/* Summary + Custom Date Entry */}
                    <View style={styles.summaryCard}>
                        <GlassSheenOverlay borderRadius={16} variant="subtle" />
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                            <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.textMuted, letterSpacing: 0.5 }}>
                                    CURRENT BALANCE • {selectedAccount.type}
                                </Text>
                                <Text style={{ fontSize: 22, fontWeight: '900', color: colors.text, marginTop: 2 }}>
                                    {formatAmount(selectedAccount.balance, { forcedDecimals: 2 })}
                                </Text>
                                <Text style={{ fontSize: 11.5, color: colors.textSecondary, marginTop: 2 }}>
                                    {txs.length} transaction{txs.length === 1 ? '' : 's'} • {adjustments.length} manual adjustment{adjustments.length === 1 ? '' : 's'}
                                </Text>
                            </View>
                            <Button
                                mode="contained"
                                buttonColor={colors.primary}
                                textColor={colors.onPrimary}
                                icon="calendar-edit"
                                compact
                                onPress={openPointForCustomDate}
                                style={{ borderRadius: 10 }}
                            >
                                Set at Date
                            </Button>
                        </View>
                        <View style={[styles.tipBanner, { backgroundColor: isDark ? 'rgba(99,102,241,0.14)' : '#eef2ff' }]}>
                            <MaterialCommunityIcons name="information-outline" size={14} color={colors.primary} style={{ marginTop: 1 }} />
                            <Text style={{ flex: 1, fontSize: 11.5, color: isDark ? '#c7d2fe' : '#3730a3', lineHeight: 16 }}>
                                By default, transactions stay locked at the balance of their time. Tap any row below to set a point-in-time balance or fix a mid-history adjustment gap.
                            </Text>
                        </View>
                    </View>

                    {/* Screen Mode Tabs */}
                    <View style={styles.tabRow}>
                        <TouchableOpacity
                            style={[styles.tabBtn, activeTab === 'TIMELINE' && styles.tabBtnActive]}
                            onPress={() => setActiveTab('TIMELINE')}
                        >
                            <MaterialCommunityIcons
                                name="timeline-clock-outline"
                                size={15}
                                color={activeTab === 'TIMELINE' ? '#fff' : colors.textSecondary}
                            />
                            <Text style={[styles.tabBtnText, activeTab === 'TIMELINE' && { color: '#fff' }]}>
                                Timeline ({combinedTimeline.length})
                            </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={[styles.tabBtn, activeTab === 'ADJUSTMENTS' && styles.tabBtnActive]}
                            onPress={() => setActiveTab('ADJUSTMENTS')}
                        >
                            <MaterialCommunityIcons
                                name="tune-vertical"
                                size={15}
                                color={activeTab === 'ADJUSTMENTS' ? '#fff' : colors.textSecondary}
                            />
                            <Text style={[styles.tabBtnText, activeTab === 'ADJUSTMENTS' && { color: '#fff' }]}>
                                Adjustments ({adjustments.length})
                            </Text>
                        </TouchableOpacity>
                    </View>

                    {activeTab === 'TIMELINE' ? (
                        combinedTimeline.length === 0 ? (
                            <View style={styles.emptyBox}>
                                <MaterialCommunityIcons name="history" size={44} color={colors.textMuted} />
                                <Text style={[styles.emptyTitle, { color: colors.text }]}>No History Yet</Text>
                                <Text style={[styles.emptyDesc, { color: colors.textSecondary }]}>
                                    This account has no transactions or manual balance adjustments yet.
                                </Text>
                            </View>
                        ) : (
                            <View style={{ gap: 8 }}>
                                {combinedTimeline.map((entry) => {
                                    if (entry.kind === 'ADJ') {
                                        const adj = entry.adj;
                                        const isPos = adj.delta >= 0;
                                        return (
                                            <View
                                                key={`adj-${adj.id}`}
                                                style={[
                                                    styles.adjTimelineCard,
                                                    {
                                                        backgroundColor: isDark ? '#1a1829' : '#fffbeb',
                                                        borderColor: isDark ? 'rgba(245,158,11,0.45)' : '#fcd34d',
                                                    },
                                                ]}
                                            >
                                                <GlassSheenOverlay borderRadius={14} variant="subtle" />
                                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                                                        <MaterialCommunityIcons name="swap-vertical-circle" size={18} color={isDark ? '#fbbf24' : '#d97706'} />
                                                        <Text style={{ fontSize: 13, fontWeight: '800', color: isDark ? '#fef3c7' : '#92400e', flexShrink: 1 }} numberOfLines={1}>
                                                            Manual Balance Change
                                                        </Text>
                                                    </View>
                                                    <Text style={{ fontSize: 14, fontWeight: '900', color: isPos ? colors.success : colors.error }}>
                                                        {isPos ? '+' : '-'}{formatAmount(Math.abs(adj.delta))}
                                                    </Text>
                                                </View>
                                                <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 3 }}>
                                                    {formatTxDateTime(adj.date)} • {formatAmount(adj.previous_balance)} → {formatAmount(adj.new_balance)}
                                                </Text>
                                                {adj.note ? (
                                                    <Text style={{ fontSize: 11, color: colors.textMuted, fontStyle: 'italic', marginTop: 2 }}>
                                                        {adj.note}
                                                    </Text>
                                                ) : null}
                                                <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                                                    <TouchableOpacity
                                                        onPress={() => openEditAdjustment(adj)}
                                                        style={[styles.inlineActionBtn, { borderColor: colors.primary + '55', backgroundColor: colors.card }]}
                                                    >
                                                        <MaterialCommunityIcons name="pencil-outline" size={13} color={colors.primary} />
                                                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.primary }}>Edit</Text>
                                                    </TouchableOpacity>
                                                    <TouchableOpacity
                                                        onPress={() => handleDeleteAdjustment(adj)}
                                                        style={[styles.inlineActionBtn, { borderColor: colors.error + '55', backgroundColor: colors.card }]}
                                                    >
                                                        <MaterialCommunityIcons name="trash-can-outline" size={13} color={colors.error} />
                                                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.error }}>Remove / Reverse</Text>
                                                    </TouchableOpacity>
                                                </View>
                                            </View>
                                        );
                                    }

                                    const t = entry.tx;
                                    const balBefore = getTxBeforeForAccount(t);
                                    const balAfter = getTxClosingForAccount(t);
                                    const affects = txAffectsBalance(t);
                                    const isTransferIn = t.type === 'TRANSFER' && t.to_account_id === selectedAccount.id && t.account_id !== selectedAccount.id;
                                    const isPositive = t.type === 'INCOME' || isTransferIn;
                                    const amtColor = !affects ? colors.textMuted : isPositive ? colors.success : colors.error;

                                    return (
                                        <TouchableOpacity
                                            key={`tx-${t.id}`}
                                            activeOpacity={0.78}
                                            onPress={() => openPointForTx(t, 'AFTER')}
                                        >
                                            <View style={styles.txTimelineCard}>
                                                <GlassSheenOverlay borderRadius={14} variant="subtle" />
                                                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                                                    <View style={{ flex: 1 }}>
                                                        <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                                                            {t.title}
                                                        </Text>
                                                        <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                                                            {formatTxDateTime(t.date)}
                                                        </Text>
                                                    </View>
                                                    <Text style={{ fontSize: 14, fontWeight: '800', color: amtColor }}>
                                                        {isPositive ? '+' : '-'}{formatAmount(t.amount)}
                                                    </Text>
                                                </View>

                                                <View style={[styles.txBalStrip, { backgroundColor: colors.surfaceVariant }]}>
                                                    <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.textSecondary }}>
                                                        {affects ? `${formatAmount(balBefore)} → ` : 'Balance unchanged: '}
                                                        <Text style={{ fontWeight: '800', color: colors.text }}>
                                                            {formatAmount(balAfter)}
                                                        </Text>
                                                    </Text>
                                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                                                        <MaterialCommunityIcons name="pencil-outline" size={12} color={colors.primary} />
                                                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>Set Here</Text>
                                                    </View>
                                                </View>
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        )
                    ) : adjustments.length === 0 ? (
                        <View style={styles.emptyBox}>
                            <MaterialCommunityIcons name="check-circle-outline" size={44} color={colors.success} />
                            <Text style={[styles.emptyTitle, { color: colors.text }]}>No Manual Balance Adjustments</Text>
                            <Text style={[styles.emptyDesc, { color: colors.textSecondary }]}>
                                When you calibrate a balance at a point or date above, manual adjustment records appear here.
                            </Text>
                        </View>
                    ) : (
                        <View style={{ gap: 10 }}>
                            {adjustments.map((adj) => {
                                const isPos = adj.delta >= 0;
                                return (
                                    <View key={adj.id} style={styles.txTimelineCard}>
                                        <GlassSheenOverlay borderRadius={14} variant="subtle" />
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <Text style={{ fontSize: 16, fontWeight: '800', color: isPos ? colors.success : colors.error }}>
                                                {isPos ? '+' : '-'}{formatAmount(Math.abs(adj.delta))}
                                            </Text>
                                            <Text style={{ fontSize: 11, color: colors.textMuted, fontWeight: '600' }}>
                                                {formatTxDateTime(adj.date)}
                                            </Text>
                                        </View>
                                        <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 4 }}>
                                            {formatAmount(adj.previous_balance)} → {formatAmount(adj.new_balance)}
                                        </Text>
                                        {adj.note ? (
                                            <Text style={{ fontSize: 11.5, color: colors.textMuted, fontStyle: 'italic', marginTop: 3 }}>
                                                {adj.note}
                                            </Text>
                                        ) : null}
                                        <Divider style={{ backgroundColor: colors.divider, marginVertical: 10 }} />
                                        <View style={{ flexDirection: 'row', gap: 8 }}>
                                            <TouchableOpacity
                                                onPress={() => openEditAdjustment(adj)}
                                                style={[styles.inlineActionBtn, { borderColor: colors.primary + '55', backgroundColor: colors.primary + '12' }]}
                                            >
                                                <MaterialCommunityIcons name="pencil-outline" size={14} color={colors.primary} />
                                                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>Edit</Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                onPress={() => handleDeleteAdjustment(adj)}
                                                style={[styles.inlineActionBtn, { borderColor: colors.error + '55', backgroundColor: colors.error + '12' }]}
                                            >
                                                <MaterialCommunityIcons name="trash-can-outline" size={14} color={colors.error} />
                                                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.error }}>Remove / Reverse</Text>
                                            </TouchableOpacity>
                                        </View>
                                    </View>
                                );
                            })}
                        </View>
                    )}

                    <RelatedScreenLink
                        testID="balance-fix-manage-accounts-link"
                        icon="bank-outline"
                        prompt="Need to rename, reorder, or delete?"
                        actionLabel="Manage Accounts"
                        onPress={() => router.push(APP_ROUTES.MANAGE_ACCOUNTS)}
                    />
                </ScrollView>
            )}

            {/* Point-in-Time Fix Bottom Sheet */}
            <Modal visible={showPointSheet} animationType="slide" transparent onRequestClose={() => setShowPointSheet(false)}>
                <KeyboardModalContainer active={showPointSheet} style={styles.modalRoot}>
                    <Pressable style={styles.backdrop} onPress={() => setShowPointSheet(false)} />
                    <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border, paddingBottom: Math.max(insets.bottom, 16) }]}>
                        <View style={styles.handleBar} />
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>Set Balance at Point</Text>
                            <TouchableOpacity onPress={() => setShowPointSheet(false)}>
                                <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            style={{ maxHeight: Math.min(540, windowHeight * 0.72), flexShrink: 1 }}
                            contentContainerStyle={{ gap: 12, paddingBottom: 8 }}
                        >
                            {/* Point Anchor Type */}
                            <View style={styles.sectionBox}>
                                <Text style={styles.sectionLabel}>SELECTED POINT</Text>
                                <View style={styles.anchorTypeRow}>
                                    {txs.length > 0 && (
                                        <>
                                            <TouchableOpacity
                                                onPress={() => handleSwitchPointAnchorType('TX_AFTER')}
                                                style={[styles.anchorTypeBtn, anchorType === 'TX_AFTER' && styles.anchorTypeBtnActive]}
                                            >
                                                <Text style={[styles.anchorTypeText, anchorType === 'TX_AFTER' && styles.anchorTypeTextActive]}>After Tx</Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                onPress={() => handleSwitchPointAnchorType('TX_BEFORE')}
                                                style={[styles.anchorTypeBtn, anchorType === 'TX_BEFORE' && styles.anchorTypeBtnActive]}
                                            >
                                                <Text style={[styles.anchorTypeText, anchorType === 'TX_BEFORE' && styles.anchorTypeTextActive]}>Before Tx</Text>
                                            </TouchableOpacity>
                                        </>
                                    )}
                                    <TouchableOpacity
                                        onPress={() => handleSwitchPointAnchorType('DATE')}
                                        style={[styles.anchorTypeBtn, anchorType === 'DATE' && styles.anchorTypeBtnActive]}
                                    >
                                        <Text style={[styles.anchorTypeText, anchorType === 'DATE' && styles.anchorTypeTextActive]}>Date & Time</Text>
                                    </TouchableOpacity>
                                </View>

                                {anchorType === 'DATE' || !selectedTxObj ? (
                                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                                        <TouchableOpacity onPress={() => setShowDatePicker(true)} style={[styles.pickerBtn, { flex: 1 }]}>
                                            <MaterialCommunityIcons name="calendar" size={15} color={colors.primary} />
                                            <Text style={styles.pickerBtnText}>
                                                {customDate.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })}
                                            </Text>
                                        </TouchableOpacity>
                                        <TouchableOpacity onPress={() => setShowTimePicker(true)} style={[styles.pickerBtn, { flex: 1 }]}>
                                            <MaterialCommunityIcons name="clock-outline" size={15} color={colors.primary} />
                                            <Text style={styles.pickerBtnText}>
                                                {customDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                            </Text>
                                        </TouchableOpacity>
                                    </View>
                                ) : (
                                    <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 8 }}>
                                        {anchorType === 'TX_BEFORE' ? 'Right before: ' : 'Closing after: '}
                                        <Text style={{ fontWeight: '700', color: colors.text }}>{selectedTxObj.title}</Text>
                                        {' '}({formatTxDateTime(selectedTxObj.date)})
                                    </Text>
                                )}
                            </View>

                            {/* Target Balance Input */}
                            <View style={styles.sectionBox}>
                                <Text style={styles.sectionLabel}>TRUE BALANCE AT THIS POINT</Text>
                                <PaperInput
                                    key={`fix-target-${targetInputKey}`}
                                    label={`True Balance (${currencySymbol})`}
                                    defaultValue={targetBalanceStr}
                                    onChangeText={setTargetBalanceStr}
                                    keyboardType="numeric"
                                    mode="outlined"
                                    dense
                                    textColor={colors.text}
                                    outlineColor={colors.border}
                                    activeOutlineColor={colors.primary}
                                    style={{ backgroundColor: colors.card }}
                                />
                                {activePreview && (
                                    <View style={styles.diffBannerRow}>
                                        <Text style={{ fontSize: 11.5, color: colors.textSecondary }}>
                                            Current here: <Text style={{ fontWeight: '700', color: colors.text }}>{formatAmount(activePreview.currentBalanceAtPoint)}</Text>
                                        </Text>
                                        <Text
                                            style={{
                                                fontSize: 11.5,
                                                fontWeight: '800',
                                                color: Math.abs(activePreview.diff) <= 0.001
                                                    ? colors.textMuted
                                                    : activePreview.diff > 0
                                                    ? colors.success
                                                    : colors.error,
                                            }}
                                        >
                                            Diff: {activePreview.diff >= 0 ? '+' : '-'}{formatAmount(Math.abs(activePreview.diff))}
                                        </Text>
                                    </View>
                                )}
                            </View>

                            {/* Propagation Options */}
                            <View style={styles.sectionBox}>
                                <Text style={styles.sectionLabel}>HOW SHOULD OTHER BALANCES UPDATE?</Text>
                                <View style={{ gap: 8 }}>
                                    {visibleModes.map((m) => {
                                        const isSelected = effectiveMode === m.id;
                                        const prev = previews[m.id];
                                        return (
                                            <TouchableOpacity
                                                key={m.id}
                                                onPress={() => setSelectedMode(m.id)}
                                                activeOpacity={0.75}
                                                style={[styles.modeOptionCard, isSelected && styles.modeOptionCardActive]}
                                            >
                                                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
                                                    <MaterialCommunityIcons
                                                        name={isSelected ? 'radiobox-marked' : 'radiobox-blank'}
                                                        size={18}
                                                        color={isSelected ? colors.primary : colors.textMuted}
                                                        style={{ marginTop: 1 }}
                                                    />
                                                    <View style={{ flex: 1 }}>
                                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                                            <Text style={styles.modeOptTitle}>{m.title}</Text>
                                                            {m.id === 'RESET_LATER_FROM_HERE' && prev && prev.adjustmentsAfterCount > 0 && (
                                                                <View style={styles.gapTag}>
                                                                    <Text style={styles.gapTagText}>
                                                                        Clears {prev.adjustmentsAfterCount} adjustment{prev.adjustmentsAfterCount > 1 ? 's' : ''}
                                                                    </Text>
                                                                </View>
                                                            )}
                                                        </View>
                                                        <Text style={styles.modeOptSub}>{m.subtitle}</Text>
                                                        {isSelected && prev && (
                                                            <View style={styles.livePreviewBox}>
                                                                {prev.olderSample && (
                                                                    <Text style={styles.previewLine} numberOfLines={1}>
                                                                        Earlier ({prev.olderSample.title}): {formatAmount(prev.olderSample.afterOld)} →{' '}
                                                                        <Text style={{ fontWeight: '800', color: prev.olderSample.afterOld !== prev.olderSample.afterNew ? colors.primary : colors.text }}>
                                                                            {formatAmount(prev.olderSample.afterNew)}
                                                                        </Text>
                                                                    </Text>
                                                                )}
                                                                {prev.anchorSample && (
                                                                    <Text style={styles.previewLine} numberOfLines={1}>
                                                                        Selected ({prev.anchorSample.title}): {formatAmount(anchorType === 'TX_BEFORE' ? prev.anchorSample.beforeOld : prev.anchorSample.afterOld)} →{' '}
                                                                        <Text style={{ fontWeight: '800', color: colors.success }}>
                                                                            {formatAmount(anchorType === 'TX_BEFORE' ? prev.anchorSample.beforeNew : prev.anchorSample.afterNew)}
                                                                        </Text>
                                                                    </Text>
                                                                )}
                                                                {prev.laterSample && (
                                                                    <Text style={styles.previewLine} numberOfLines={1}>
                                                                        Later ({prev.laterSample.title}): {formatAmount(prev.laterSample.afterOld)} →{' '}
                                                                        <Text style={{ fontWeight: '800', color: prev.laterSample.afterOld !== prev.laterSample.afterNew ? colors.primary : colors.text }}>
                                                                            {formatAmount(prev.laterSample.afterNew)}
                                                                        </Text>
                                                                    </Text>
                                                                )}
                                                                <Text style={[styles.previewLine, { fontWeight: '700', color: colors.text }]}>
                                                                    Live Account Balance: {formatAmount(prev.liveBalanceBefore)} →{' '}
                                                                    <Text style={{ color: prev.liveBalanceBefore !== prev.liveBalanceAfter ? colors.primary : colors.text }}>
                                                                        {formatAmount(prev.liveBalanceAfter)}
                                                                    </Text>
                                                                </Text>
                                                            </View>
                                                        )}
                                                    </View>
                                                </View>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            </View>

                            {(effectiveMode === 'FROM_HERE_FORWARD' || effectiveMode === 'UP_TO_HERE_ONLY') && (
                                <PaperInput
                                    label="Reason / Note (Optional)"
                                    defaultValue={noteStr}
                                    onChangeText={setNoteStr}
                                    mode="outlined"
                                    dense
                                    textColor={colors.text}
                                    outlineColor={colors.border}
                                    activeOutlineColor={colors.primary}
                                    style={{ backgroundColor: colors.card }}
                                />
                            )}

                            <Button
                                mode="contained"
                                buttonColor={colors.primary}
                                textColor={colors.onPrimary}
                                loading={saving}
                                disabled={saving || parsedTargetBalance === null}
                                onPress={handleApplyCalibration}
                                style={{ borderRadius: 12 }}
                            >
                                Apply Balance Fix
                            </Button>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* Edit Manual Adjustment Bottom Sheet */}
            <Modal visible={editingAdj !== null} animationType="slide" transparent onRequestClose={() => setEditingAdj(null)}>
                <KeyboardModalContainer active={editingAdj !== null} style={styles.modalRoot}>
                    <Pressable style={styles.backdrop} onPress={() => setEditingAdj(null)} />
                    <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border, paddingBottom: Math.max(insets.bottom, 16) }]}>
                        <View style={styles.handleBar} />
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>Edit Balance Adjustment</Text>
                            <TouchableOpacity onPress={() => setEditingAdj(null)}>
                                <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            contentContainerStyle={{ gap: 12, paddingBottom: 8 }}
                        >
                            <View style={styles.sectionBox}>
                                <Text style={styles.sectionLabel}>ADJUSTMENT AMOUNT & TIME</Text>
                                <PaperInput
                                    label={`Adjustment Amount (+/- ${currencySymbol})`}
                                    defaultValue={editAdjDeltaStr}
                                    onChangeText={setEditAdjDeltaStr}
                                    keyboardType="numbers-and-punctuation"
                                    mode="outlined"
                                    dense
                                    textColor={colors.text}
                                    outlineColor={colors.border}
                                    activeOutlineColor={colors.primary}
                                    style={{ backgroundColor: colors.card, marginBottom: 8 }}
                                />
                                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                                    <TouchableOpacity onPress={() => setShowEditAdjDatePicker(true)} style={[styles.pickerBtn, { flex: 1 }]}>
                                        <MaterialCommunityIcons name="calendar" size={15} color={colors.primary} />
                                        <Text style={styles.pickerBtnText}>
                                            {editAdjDate.toLocaleDateString([], { day: '2-digit', month: 'short', year: 'numeric' })}
                                        </Text>
                                    </TouchableOpacity>
                                    <TouchableOpacity onPress={() => setShowEditAdjTimePicker(true)} style={[styles.pickerBtn, { flex: 1 }]}>
                                        <MaterialCommunityIcons name="clock-outline" size={15} color={colors.primary} />
                                        <Text style={styles.pickerBtnText}>
                                            {editAdjDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </Text>
                                    </TouchableOpacity>
                                </View>
                                <PaperInput
                                    label="Note (Optional)"
                                    defaultValue={editAdjNote}
                                    onChangeText={setEditAdjNote}
                                    mode="outlined"
                                    dense
                                    textColor={colors.text}
                                    outlineColor={colors.border}
                                    activeOutlineColor={colors.primary}
                                    style={{ backgroundColor: colors.card }}
                                />
                            </View>

                            <View style={styles.sectionBox}>
                                <Text style={styles.sectionLabel}>HOW SHOULD THIS EDIT AFFECT BALANCES?</Text>
                                <TouchableOpacity
                                    style={[styles.modeOptionCard, editAdjMode === 'AFFECT_CURRENT_AND_LATER' && styles.modeOptionCardActive]}
                                    onPress={() => setEditAdjMode('AFFECT_CURRENT_AND_LATER')}
                                >
                                    <Text style={styles.modeOptTitle}>Update Current & Later Balances</Text>
                                    <Text style={styles.modeOptSub}>
                                        Keeps older closing balances locked and applies the difference forward to current balance.
                                    </Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[styles.modeOptionCard, { marginTop: 8 }, editAdjMode === 'KEEP_CURRENT_ADJUST_OLDER' && styles.modeOptionCardActive]}
                                    onPress={() => setEditAdjMode('KEEP_CURRENT_ADJUST_OLDER')}
                                >
                                    <Text style={styles.modeOptTitle}>Keep Current Balance Unchanged (Fix Older)</Text>
                                    <Text style={styles.modeOptSub}>
                                        Leaves current balance fixed and recalculates older closing balances accordingly.
                                    </Text>
                                </TouchableOpacity>
                            </View>

                            <View style={{ flexDirection: 'row', gap: 10 }}>
                                <Button mode="outlined" onPress={() => setEditingAdj(null)} disabled={isBusy} style={{ flex: 1, borderRadius: 10 }}>
                                    Cancel
                                </Button>
                                <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={handleSaveEditedAdjustment} loading={isBusy} disabled={isBusy} style={{ flex: 1, borderRadius: 10 }}>
                                    {isBusy ? 'Saving...' : 'Save Edit'}
                                </Button>
                            </View>
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* Read-Only AI Balance Fix Advisor Bottom Sheet */}
            <Modal visible={showAiSheet} animationType="slide" transparent onRequestClose={() => !aiLoading && setShowAiSheet(false)}>
                <KeyboardModalContainer active={showAiSheet} style={styles.modalRoot}>
                    <Pressable style={styles.backdrop} onPress={() => !aiLoading && setShowAiSheet(false)} />
                    <View style={[styles.sheet, { backgroundColor: colors.card, borderColor: colors.border, paddingBottom: Math.max(insets.bottom, 16) }]}>
                        <View style={styles.handleBar} />
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                                <View style={[styles.aiBadgeIcon, { backgroundColor: isDark ? 'rgba(99,102,241,0.2)' : '#eef2ff' }]}>
                                    <MaterialCommunityIcons name="creation" size={18} color={colors.primary} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                                        AI Balance Fix Advisor
                                    </Text>
                                    <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                                        Read-only steps • {aiStatus.remainingToday}/{aiStatus.dailyLimit} prompts left today
                                    </Text>
                                </View>
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                {(aiStatus.source === 'none' || aiStatus.source === 'user') && (
                                    <TouchableOpacity
                                        testID="balance-fix-ai-key-btn"
                                        onPress={() => setAiKeyModalVisible(true)}
                                        style={[styles.aiKeyPill, { borderColor: colors.border, backgroundColor: colors.surfaceVariant }]}
                                    >
                                        <MaterialCommunityIcons name="key-variant" size={13} color={colors.primary} />
                                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>
                                            {aiStatus.source === 'user' ? 'Key' : 'Add Key'}
                                        </Text>
                                    </TouchableOpacity>
                                )}
                                <TouchableOpacity onPress={() => !aiLoading && setShowAiSheet(false)}>
                                    <MaterialCommunityIcons name="close" size={22} color={colors.textSecondary} />
                                </TouchableOpacity>
                            </View>
                        </View>

                        <ScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            style={{ maxHeight: Math.min(520, windowHeight * 0.72), flexShrink: 1 }}
                            contentContainerStyle={{ gap: 12, paddingBottom: 8 }}
                        >
                            {/* Whole-App Context Verification Banner */}
                            <View
                                testID="balance-fix-ai-context-banner"
                                style={[
                                    styles.aiContextBox,
                                    {
                                        backgroundColor: aiContextLoading
                                            ? colors.surfaceVariant
                                            : aiContextValidation.valid
                                            ? (isDark ? 'rgba(16,185,129,0.12)' : '#ecfdf5')
                                            : (isDark ? 'rgba(245,158,11,0.12)' : '#fffbeb'),
                                        borderColor: aiContextLoading
                                            ? colors.border
                                            : aiContextValidation.valid
                                            ? (isDark ? 'rgba(16,185,129,0.3)' : '#a7f3d0')
                                            : (isDark ? 'rgba(245,158,11,0.3)' : '#fde68a'),
                                    },
                                ]}
                            >
                                {aiContextLoading ? (
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                        <ActivityIndicator size={14} color={colors.primary} />
                                        <Text style={{ fontSize: 11.5, color: colors.textSecondary, flex: 1 }}>
                                            Loading whole-app ledger context (accounts, transactions, adjustments, settings)...
                                        </Text>
                                    </View>
                                ) : aiContextValidation.valid && aiContext ? (
                                    <>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <MaterialCommunityIcons name="check-decagram-outline" size={15} color={colors.success} />
                                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.success, flex: 1 }}>
                                                Whole-App Context Verified ({aiContext.accounts.length} acc • {aiContext.totalTransactions} txs • {aiContext.totalAdjustments} adj)
                                            </Text>
                                        </View>
                                        <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 4, lineHeight: 16 }}>
                                            {aiContext.integrityFindings.length > 0
                                                ? aiContext.integrityFindings[0]
                                                : `Ready to suggest step-by-step instructions for "${aiContext.selectedAccountName}". No auto-edit access is granted.`}
                                        </Text>
                                    </>
                                ) : (
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                        <MaterialCommunityIcons name="alert-circle-outline" size={16} color={colors.warning} />
                                        <Text style={{ fontSize: 11.5, color: colors.textSecondary, flex: 1 }}>
                                            {aiContextValidation.reason || 'Whole-app context is required before requesting AI guidance.'}
                                        </Text>
                                    </View>
                                )}
                            </View>

                            {!aiStatus.configured ? (
                                <View style={styles.sectionBox}>
                                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text, marginBottom: 4 }}>
                                        Gemini AI Key Needed
                                    </Text>
                                    <Text style={{ fontSize: 11.5, color: colors.textSecondary, lineHeight: 17, marginBottom: 10 }}>
                                        Connect a Gemini API key (stored in encrypted device SecureStore) to get step-by-step balance reconciliation help using the best reasoning model ({MAX_DAILY_BALANCE_FIX_QUERIES} prompts/day, read-only).
                                    </Text>
                                    <Button
                                        mode="contained"
                                        buttonColor={colors.primary}
                                        textColor={colors.onPrimary}
                                        icon="key-variant"
                                        onPress={() => setAiKeyModalVisible(true)}
                                        style={{ borderRadius: 10 }}
                                    >
                                        Add Gemini Key
                                    </Button>
                                </View>
                            ) : (
                                <>
                                    {/* Quick Diagnostic Prompts */}
                                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                                        {[
                                            "Why doesn't my balance match?",
                                            'Which fix mode should I pick?',
                                            'How do I undo a manual adjustment?',
                                        ].map((q) => (
                                            <TouchableOpacity
                                                key={q}
                                                disabled={!aiContextValidation.valid || aiLoading}
                                                onPress={() => setAiPrompt(q)}
                                                style={[
                                                    styles.aiQuickChip,
                                                    { backgroundColor: colors.surfaceVariant, borderColor: colors.border },
                                                ]}
                                            >
                                                <Text style={{ fontSize: 11, fontWeight: '600', color: colors.primary }}>{q}</Text>
                                            </TouchableOpacity>
                                        ))}
                                    </ScrollView>

                                    <View style={styles.aiInputRow}>
                                        <TextInput
                                            testID="balance-fix-ai-input"
                                            value={aiPrompt}
                                            onChangeText={(txt) => setAiPrompt(txt.slice(0, MAX_BALANCE_FIX_PROMPT_CHARS))}
                                            placeholder="Describe what looks off in your balance..."
                                            placeholderTextColor={colors.textMuted}
                                            maxLength={MAX_BALANCE_FIX_PROMPT_CHARS}
                                            editable={!aiLoading && aiContextValidation.valid}
                                            returnKeyType="send"
                                            onSubmitEditing={handleAskBalanceAi}
                                            style={[
                                                styles.aiInput,
                                                {
                                                    backgroundColor: colors.surfaceVariant,
                                                    borderColor: colors.border,
                                                    color: colors.text,
                                                },
                                            ]}
                                        />
                                        <TouchableOpacity
                                            testID="balance-fix-ai-send-btn"
                                            disabled={!aiContextValidation.valid || aiLoading || aiStatus.remainingToday <= 0}
                                            onPress={handleAskBalanceAi}
                                            style={[
                                                styles.aiSendBtn,
                                                { backgroundColor: colors.primary },
                                                (!aiContextValidation.valid || aiLoading || aiStatus.remainingToday <= 0) && { opacity: 0.5 },
                                            ]}
                                        >
                                            {aiLoading ? (
                                                <ActivityIndicator size={15} color="#ffffff" />
                                            ) : (
                                                <MaterialCommunityIcons name="send" size={15} color="#ffffff" />
                                            )}
                                        </TouchableOpacity>
                                    </View>

                                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                                        <Text style={{ fontSize: 11, color: colors.textMuted }}>
                                            {aiPrompt.length}/{MAX_BALANCE_FIX_PROMPT_CHARS} chars • {aiStatus.remainingToday}/{aiStatus.dailyLimit} left today
                                        </Text>
                                        {aiAnswer && (
                                            <TouchableOpacity onPress={() => { setAiAnswer(null); setAiError(null); }}>
                                                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.primary }}>Clear</Text>
                                            </TouchableOpacity>
                                        )}
                                    </View>

                                    {aiError && (
                                        <Text testID="balance-fix-ai-error" style={{ fontSize: 12, color: colors.error, fontWeight: '600' }}>
                                            {aiError}
                                        </Text>
                                    )}

                                    {aiAnswer && (
                                        <View
                                            testID="balance-fix-ai-answer-box"
                                            style={[
                                                styles.aiAnswerBox,
                                                { backgroundColor: colors.surfaceVariant, borderColor: colors.border },
                                            ]}
                                        >
                                            <Text style={{ fontSize: 10, fontWeight: '800', color: colors.primary, marginBottom: 6 }}>
                                                READ-ONLY STEPS • NO AUTO-EDIT ACCESS{aiFromCache ? ' • CACHED (0 QUOTA USED)' : aiModelUsed ? ` • ${aiModelUsed}` : ''}
                                            </Text>
                                            <Text selectable style={{ fontSize: 12.5, lineHeight: 19, color: colors.text }}>
                                                {aiAnswer}
                                            </Text>
                                        </View>
                                    )}
                                </>
                            )}
                        </ScrollView>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {/* Optional Gemini API Key Modal */}
            <Modal visible={aiKeyModalVisible} transparent animationType="fade" onRequestClose={() => !aiKeySaving && setAiKeyModalVisible(false)}>
                <KeyboardModalContainer active={aiKeyModalVisible} style={styles.modalRootCenter}>
                    <Pressable style={styles.backdrop} onPress={() => !aiKeySaving && setAiKeyModalVisible(false)} />
                    <View style={[styles.aiKeyDialog, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                            <MaterialCommunityIcons name="key-variant" size={20} color={colors.primary} />
                            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                                Gemini API Key
                            </Text>
                        </View>
                        <Text style={{ fontSize: 12, color: colors.textSecondary, lineHeight: 17, marginBottom: 12 }}>
                            Stored in encrypted device SecureStore. AI Balance Advisor is read-only (steps only) and limited to {MAX_DAILY_BALANCE_FIX_QUERIES} prompts/day.
                        </Text>
                        <TextInput
                            value={draftAiKey}
                            onChangeText={setDraftAiKey}
                            placeholder="Paste Gemini API key (AIza...)"
                            placeholderTextColor={colors.textMuted}
                            secureTextEntry
                            autoCapitalize="none"
                            autoCorrect={false}
                            spellCheck={false}
                            style={[
                                styles.aiInput,
                                {
                                    flex: 0,
                                    width: '100%',
                                    marginBottom: 12,
                                    backgroundColor: colors.surfaceVariant,
                                    borderColor: colors.border,
                                    color: colors.text,
                                },
                            ]}
                        />
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                            {aiStatus.source === 'user' && (
                                <Button
                                    mode="outlined"
                                    textColor={colors.error}
                                    style={{ flex: 1, borderRadius: 10, borderColor: colors.error }}
                                    loading={aiKeySaving}
                                    disabled={aiKeySaving}
                                    onPress={handleRemoveAiKey}
                                >
                                    Remove
                                </Button>
                            )}
                            <Button
                                mode="text"
                                textColor={colors.textSecondary}
                                style={{ flex: 1, borderRadius: 10 }}
                                disabled={aiKeySaving}
                                onPress={() => setAiKeyModalVisible(false)}
                            >
                                Cancel
                            </Button>
                            <Button
                                mode="contained"
                                buttonColor={colors.primary}
                                textColor={colors.onPrimary}
                                style={{ flex: 1.1, borderRadius: 10 }}
                                loading={aiKeySaving}
                                disabled={aiKeySaving || !draftAiKey.trim()}
                                onPress={handleSaveAiKey}
                            >
                                {aiKeySaving ? 'Saving...' : 'Save Key'}
                            </Button>
                        </View>
                    </View>
                </KeyboardModalContainer>
            </Modal>

            {showDatePicker && (
                <NativeDateTimePicker
                    value={customDate}
                    mode="date"
                    display="default"
                    onValueChange={(_, selected) => {
                        setShowDatePicker(false);
                        if (selected) {
                            const updated = new Date(selected);
                            updated.setHours(customDate.getHours(), customDate.getMinutes(), 0, 0);
                            setCustomDate(updated);
                        }
                    }}
                    onDismiss={() => setShowDatePicker(false)}
                />
            )}
            {showTimePicker && (
                <NativeDateTimePicker
                    value={customDate}
                    mode="time"
                    display="default"
                    onValueChange={(_, selected) => {
                        setShowTimePicker(false);
                        if (selected) {
                            const updated = new Date(customDate);
                            updated.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
                            setCustomDate(updated);
                        }
                    }}
                    onDismiss={() => setShowTimePicker(false)}
                />
            )}
            {showEditAdjDatePicker && (
                <NativeDateTimePicker
                    value={editAdjDate}
                    mode="date"
                    display="default"
                    onValueChange={(_, selected) => {
                        setShowEditAdjDatePicker(false);
                        if (selected) {
                            const updated = new Date(selected);
                            updated.setHours(editAdjDate.getHours(), editAdjDate.getMinutes(), 0, 0);
                            setEditAdjDate(updated);
                        }
                    }}
                    onDismiss={() => setShowEditAdjDatePicker(false)}
                />
            )}
            {showEditAdjTimePicker && (
                <NativeDateTimePicker
                    value={editAdjDate}
                    mode="time"
                    display="default"
                    onValueChange={(_, selected) => {
                        setShowEditAdjTimePicker(false);
                        if (selected) {
                            const updated = new Date(editAdjDate);
                            updated.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
                            setEditAdjDate(updated);
                        }
                    }}
                    onDismiss={() => setShowEditAdjTimePicker(false)}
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
            paddingHorizontal: 6,
            paddingBottom: 8,
            borderBottomWidth: StyleSheet.hairlineWidth,
        },
        headerTitle: { fontSize: 17.5, fontWeight: '800', letterSpacing: -0.2 },
        headerSub: { fontSize: 11.5, fontWeight: '500' },
        accountStripWrapper: {
            borderBottomWidth: StyleSheet.hairlineWidth,
            paddingVertical: 8,
        },
        accountStrip: {
            paddingHorizontal: 14,
            gap: 8,
            flexDirection: 'row',
        },
        accChip: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 10,
            paddingVertical: 7,
            borderRadius: 12,
            borderWidth: 1,
        },
        summaryCard: {
            padding: 14,
            gap: 10,
            ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }),
        },
        tipBanner: {
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 8,
            padding: 10,
            borderRadius: 10,
        },
        tabRow: {
            flexDirection: 'row',
            gap: 8,
        },
        tabBtn: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingVertical: 9,
            borderRadius: 12,
            backgroundColor: colors.surfaceVariant,
            borderWidth: 1,
            borderColor: colors.border,
        },
        tabBtnActive: {
            backgroundColor: colors.primary,
            borderColor: colors.primary,
        },
        tabBtnText: { fontSize: 12.5, fontWeight: '700', color: colors.textSecondary },
        txTimelineCard: {
            padding: 12,
            ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 14, elevated: 'low' }),
        },
        adjTimelineCard: {
            padding: 12,
            ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 14, elevated: 'medium' }),
        },
        txBalStrip: {
            marginTop: 8,
            paddingHorizontal: 9,
            paddingVertical: 6,
            borderRadius: 8,
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
        },
        inlineActionBtn: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5,
            paddingVertical: 6,
            borderRadius: 8,
            borderWidth: 1,
        },
        centerContainer: {
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: 32,
            gap: 10,
        },
        emptyBox: {
            alignItems: 'center',
            paddingVertical: 36,
            paddingHorizontal: 20,
            gap: 8,
        },
        emptyTitle: { fontSize: 17, fontWeight: '800', textAlign: 'center' },
        emptyDesc: { fontSize: 12.5, textAlign: 'center', lineHeight: 18 },
        modalRoot: { flex: 1, justifyContent: 'flex-end' },
        backdrop: {
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.55)',
        },
        sheet: {
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingHorizontal: 18,
            paddingTop: 10,
            borderTopWidth: isDark ? 1 : 0,
        },
        handleBar: {
            width: 40,
            height: 4,
            borderRadius: 2,
            backgroundColor: colors.border,
            alignSelf: 'center',
            marginBottom: 12,
        },
        sectionBox: {
            backgroundColor: colors.surfaceVariant,
            borderRadius: 14,
            padding: 12,
            borderWidth: 1,
            borderColor: colors.border,
        },
        sectionLabel: {
            fontSize: 10.5,
            fontWeight: '800',
            letterSpacing: 0.6,
            color: colors.textSecondary,
            marginBottom: 8,
        },
        anchorTypeRow: { flexDirection: 'row', gap: 6 },
        anchorTypeBtn: {
            flex: 1,
            paddingVertical: 7,
            paddingHorizontal: 6,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.card,
            alignItems: 'center',
        },
        anchorTypeBtnActive: {
            backgroundColor: colors.primary,
            borderColor: colors.primary,
        },
        anchorTypeText: { fontSize: 11.5, fontWeight: '700', color: colors.textSecondary },
        anchorTypeTextActive: { color: '#fff' },
        pickerBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: 10,
            paddingVertical: 9,
            paddingHorizontal: 10,
        },
        pickerBtnText: { fontSize: 12, fontWeight: '700', color: colors.text },
        diffBannerRow: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: 8,
        },
        modeOptionCard: {
            backgroundColor: colors.card,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.border,
            padding: 10,
        },
        modeOptionCardActive: {
            borderColor: colors.primary,
            backgroundColor: isDark ? 'rgba(99,102,241,0.14)' : '#eef2ff',
        },
        modeOptTitle: { fontSize: 12.5, fontWeight: '700', color: colors.text },
        modeOptSub: { fontSize: 11, color: colors.textSecondary, marginTop: 2, lineHeight: 15.5 },
        gapTag: {
            backgroundColor: isDark ? 'rgba(245,158,11,0.2)' : '#fef3c7',
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: 6,
        },
        gapTagText: { fontSize: 9.5, fontWeight: '800', color: isDark ? '#fbbf24' : '#b45309' },
        livePreviewBox: {
            marginTop: 8,
            padding: 8,
            borderRadius: 8,
            backgroundColor: isDark ? 'rgba(0,0,0,0.25)' : '#f8fafc',
            borderWidth: 1,
            borderColor: colors.border,
            gap: 3,
        },
        previewLine: { fontSize: 11, color: colors.textSecondary },
        aiHeaderBtn: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 9,
            paddingVertical: 5,
            borderRadius: 12,
            borderWidth: 1,
        },
        aiHeaderBtnText: { fontSize: 11.5, fontWeight: '700' },
        aiBadgeIcon: {
            width: 34,
            height: 34,
            borderRadius: 17,
            alignItems: 'center',
            justifyContent: 'center',
        },
        aiKeyPill: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            paddingHorizontal: 8,
            paddingVertical: 5,
            borderRadius: 10,
            borderWidth: 1,
        },
        aiContextBox: {
            padding: 10,
            borderRadius: 12,
            borderWidth: 1,
        },
        aiQuickChip: {
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 10,
            borderWidth: 1,
        },
        aiInputRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
        },
        aiInput: {
            flex: 1,
            height: 42,
            borderRadius: 12,
            borderWidth: 1,
            paddingHorizontal: 12,
            fontSize: 13,
        },
        aiSendBtn: {
            width: 42,
            height: 42,
            borderRadius: 12,
            alignItems: 'center',
            justifyContent: 'center',
        },
        aiAnswerBox: {
            padding: 12,
            borderRadius: 12,
            borderWidth: 1,
        },
        modalRootCenter: {
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            padding: 20,
        },
        aiKeyDialog: {
            width: '100%',
            maxWidth: 380,
            borderRadius: 20,
            borderWidth: 1,
            padding: 18,
        },
    });
