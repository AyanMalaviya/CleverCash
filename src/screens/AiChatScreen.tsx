// src/screens/AiChatScreen.tsx
import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput,
    ScrollView, ActivityIndicator, KeyboardAvoidingView,
    Platform, StatusBar, Dimensions, Alert, Keyboard,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { formatTxDate } from '../utils/dateUtils';
import CategoryIcon from '../components/CategoryIcon';
import AiLogo from '../components/AiLogo';
import { GemmaModelModal } from '../components/GemmaModelModal';
import { addTransaction, deleteAiGeneratedTransactions, deleteTransaction, updateTransaction } from '../database/services';
import { openDatabase } from '../database/db';
import { Transaction } from '../types/database';
import {
    AiModelSpec,
    getActiveModelSpec,
    subscribeAiModels,
} from '../services/AiModelService';
import {
    executeCleverQuery,
    CleverQueryResult,
    ChatHistoryItem,
} from '../services/CleverQueryService';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface ModelCapability {
    icon: string;
    title: string;
    desc: string;
}

const MODEL_CAPABILITIES: ModelCapability[] = [
    {
        icon: 'creation',
        title: 'AI Auto-Categorized Entries',
        desc: 'Draft and review transactions with auto-categorization before saving.',
    },
    {
        icon: 'history',
        title: 'AI Ledger Tracking & Undo',
        desc: 'Entries are flagged with ✨ AI and can be bulk reviewed or removed.',
    },
    {
        icon: 'lightning-bolt',
        title: 'Instant Spending Lookups',
        desc: 'Filter by category, merchant, amount, or timeframe.',
    },
    {
        icon: 'brain',
        title: '50/30/20 Budget Architecture',
        desc: 'Generative audit dividing income into Needs, Wants & Savings.',
    },
];

interface ExamplePrompt {
    icon: string;
    query: string;
    label: string;
}

const EXAMPLE_PROMPTS: ExamplePrompt[] = [
    { icon: 'plus-circle-outline', label: 'Spent 250 on pizza (AI Entry)', query: 'spent 250 on pizza' },
    { icon: 'cash-plus', label: 'Salary credited 45000', query: 'salary credited 45000' },
    { icon: 'undo-variant', label: 'Manage AI-added entries', query: 'show transactions added by ai' },
    { icon: 'fire', label: 'Highest expense past 3 days', query: 'highest expense in past 3 days' },
    { icon: 'silverware-fork-knife', label: 'Food spending this month', query: 'how much did i spend on food this month' },
    { icon: 'chart-pie', label: 'Create a 50/30/20 budget plan', query: 'create a 50/30/20 budget plan' },
    { icon: 'gas-station', label: 'When did I fill petrol?', query: 'when was my last petrol expense' },
    { icon: 'arrow-down-bold-circle-outline', label: 'Lowest expense this week', query: 'lowest expense this week' },
];

interface ChatMessage {
    id: string;
    sender: 'user' | 'ai';
    text: string;
    timestamp: number;
    result?: CleverQueryResult;
}

// ─────────────────────────────────────────────────────────────────────────────
// RICH FORMATTED TEXT COMPONENT FOR INDUSTRY-STANDARD RESPONSES
// ─────────────────────────────────────────────────────────────────────────────
const FormattedAiText = React.memo(({ text, color, isDark }: { text: string; color: string; isDark: boolean }) => {
    const lines = text.split('\n');

    return (
        <View style={{ gap: 4 }}>
            {lines.map((line, lIdx) => {
                const trimmed = line.trim();
                if (!trimmed) {
                    return <View key={lIdx} style={{ height: 4 }} />;
                }

                const isHeader = trimmed.startsWith('💡 **') || trimmed.startsWith('**Key Steps') || trimmed.startsWith('**Walkthrough') || trimmed.startsWith('**Note:');
                const isBullet = trimmed.startsWith('•');
                const isNumberStep = /^\*\*\d+\./.test(trimmed);

                const parts = line.split(/(\*\*[^*]+\*\*)/g);

                return (
                    <Text
                        key={lIdx}
                        style={[
                            styles.formattedLine,
                            { color },
                            isHeader && { fontWeight: '800', fontSize: 14.5, marginTop: 4, marginBottom: 2, color: isDark ? '#c084fc' : '#7c3aed' },
                            isBullet && { paddingLeft: 6, fontSize: 13 },
                            isNumberStep && { fontWeight: '700', marginTop: 4 },
                            trimmed.startsWith('💡 *Tip:') && { fontStyle: 'italic', color: isDark ? '#a78bfa' : '#6d28d9', fontSize: 12.5 },
                            trimmed.startsWith('📌 *Example:') && { fontStyle: 'italic', color: isDark ? '#94a3b8' : '#475569', fontSize: 12.5 },
                        ]}
                    >
                        {parts.map((part, pIdx) => {
                            if (part.startsWith('**') && part.endsWith('**')) {
                                return (
                                    <Text key={pIdx} style={{ fontWeight: '800', color: isDark ? '#ffffff' : '#0f172a' }}>
                                        {part.slice(2, -2)}
                                    </Text>
                                );
                            }
                            return <Text key={pIdx}>{part}</Text>;
                        })}
                    </Text>
                );
            })}
        </View>
    );
});
FormattedAiText.displayName = 'FormattedAiText';

export default function AiChatScreen({ navigation, route }: any) {
    const insets = useSafeAreaInsets();
    const { colors, isDark } = useAppTheme();
    const { currencySymbol, formatAmount } = useCurrency();

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [inputText, setInputText] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [isGemmaModalVisible, setIsGemmaModalVisible] = useState(false);
    const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
    const [androidKeyboardHeight, setAndroidKeyboardHeight] = useState(0);
    const [thinkingStage, setThinkingStage] = useState('Analyzing transactions & records...');
    const [activeModel, setActiveModel] = useState<AiModelSpec>(getActiveModelSpec());
    const [draftStatusMap, setDraftStatusMap] = useState<Record<string, 'CONFIRMED' | 'DISCARDED'>>({});
    const [isSavingDraft, setIsSavingDraft] = useState<string | null>(null);
    const [deleteStatusMap, setDeleteStatusMap] = useState<Record<string, 'CONFIRMED' | 'DISCARDED'>>({});
    const [isDeletingDraft, setIsDeletingDraft] = useState<string | null>(null);
    const [updateStatusMap, setUpdateStatusMap] = useState<Record<string, 'CONFIRMED' | 'DISCARDED'>>({});
    const [isUpdatingDraft, setIsUpdatingDraft] = useState<string | null>(null);
    const [deletedAiTxIds, setDeletedAiTxIds] = useState<Set<number>>(new Set());
    const [isDeletingAiTx, setIsDeletingAiTx] = useState<boolean>(false);

    useEffect(() => {
        const showListener = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideListener = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

        const showSub = Keyboard.addListener(
            showListener,
            (e) => {
                setIsKeyboardVisible(true);
                if (Platform.OS === 'android' && e?.endCoordinates?.height) {
                    setAndroidKeyboardHeight(e.endCoordinates.height);
                }
                setTimeout(() => {
                    scrollViewRef.current?.scrollToEnd({ animated: true });
                }, 100);
            }
        );
        const hideSub = Keyboard.addListener(
            hideListener,
            () => {
                setIsKeyboardVisible(false);
                if (Platform.OS === 'android') {
                    setAndroidKeyboardHeight(0);
                }
            }
        );
        return () => {
            showSub.remove();
            hideSub.remove();
        };
    }, []);

    useEffect(() => {
        const unsubscribe = subscribeAiModels((_models, currentActive) => {
            setActiveModel(currentActive);
        });
        return unsubscribe;
    }, []);

    const inputRef = useRef<TextInput>(null);
    const scrollViewRef = useRef<ScrollView>(null);

    const handleRunQuery = useCallback(async (queryText: string) => {
        const cleanQuery = queryText.trim();
        if (!cleanQuery) return;

        const userMsg: ChatMessage = {
            id: `user-${Date.now()}`,
            sender: 'user',
            text: cleanQuery,
            timestamp: Date.now(),
        };

        setMessages((prev) => [...prev, userMsg]);
        setInputText('');
        const lowerQ = cleanQuery.toLowerCase();
        const wordCount = cleanQuery.split(/\s+/).length;
        const isComplex =
            wordCount >= 6 ||
            /\b(compare|versus|vs|difference|budget|plan|50\/30\/20|how to|cut|save|saving|advice|recommend|strategy|debt|iou|health check|velocity|ratio|breakdown|audit|forecast)\b/i.test(lowerQ);

        // Simple queries: fast execution (~400-500ms for smooth UI)
        // Complex queries: allow thinking as much as required, minimum 2000ms for deep reasoning
        const minDelayMs = isComplex ? 2000 : 450;
        const modelLabel = activeModel.name;

        setIsLoading(true);
        setThinkingStage(isComplex ? 'Scanning local accounts & SQLite ledgers...' : 'Searching local records...');

        let stage1: ReturnType<typeof setTimeout> | undefined;
        let stage2: ReturnType<typeof setTimeout> | undefined;

        if (isComplex) {
            stage1 = setTimeout(() => {
                setThinkingStage('Calculating cash velocity, category ratios & burn rate...');
            }, 750);
            stage2 = setTimeout(() => {
                setThinkingStage(`${modelLabel} synthesizing deep financial reasoning...`);
            }, 1500);
        }

        try {
            const history: ChatHistoryItem[] = messages.slice(-6).map((m) => ({
                sender: m.sender,
                text: m.text,
            }));
            const resultPromise = executeCleverQuery(cleanQuery, currencySymbol, history);
            const minDelay = new Promise((r) => setTimeout(r, minDelayMs));

            // Await both: if inference takes longer than minDelay, it will take as much time as required
            const [result] = await Promise.all([resultPromise, minDelay]);

            if (stage1) clearTimeout(stage1);
            if (stage2) clearTimeout(stage2);

            const aiMsg: ChatMessage = {
                id: `ai-${Date.now()}`,
                sender: 'ai',
                text: result.answerText,
                timestamp: Date.now(),
                result,
            };
            setMessages((prev) => [...prev, aiMsg]);
        } catch (e: any) {
            if (stage1) clearTimeout(stage1);
            if (stage2) clearTimeout(stage2);
            const errorMsg: ChatMessage = {
                id: `ai-err-${Date.now()}`,
                sender: 'ai',
                text: 'Sorry, I encountered an issue analyzing your request. Please try again.',
                timestamp: Date.now(),
            };
            setMessages((prev) => [...prev, errorMsg]);
        } finally {
            setIsLoading(false);
            setTimeout(() => {
                scrollViewRef.current?.scrollToEnd({ animated: true });
            }, 100);
        }
    }, [currencySymbol, activeModel.id]);

    // Handle initial query from deep link / params if present
    useEffect(() => {
        const initialQuery = route?.params?.initialQuery;
        if (initialQuery && typeof initialQuery === 'string') {
            const timer = setTimeout(() => {
                handleRunQuery(initialQuery);
            }, 100);
            return () => clearTimeout(timer);
        } else {
            const focusTimer = setTimeout(() => {
                inputRef.current?.focus();
            }, 250);
            return () => clearTimeout(focusTimer);
        }
    }, [route?.params?.initialQuery, handleRunQuery]);

    const handleGoBack = () => {
        if (navigation.canGoBack()) {
            navigation.goBack();
        } else {
            navigation.navigate('Root');
        }
    };

    const handleClearChat = () => {
        Alert.alert(
            'Clear Conversation',
            'Are you sure you want to clear your current chat session?',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Clear',
                    style: 'destructive',
                    onPress: () => {
                        setMessages([]);
                        setInputText('');
                    },
                },
            ]
        );
    };

    const handleConfirmDraftTransaction = async (msgId: string, draft: any) => {
        if (isSavingDraft || draftStatusMap[msgId]) return;
        try {
            setIsSavingDraft(msgId);
            await addTransaction(
                draft.amount,
                draft.type,
                draft.accountId,
                draft.title,
                draft.categoryId,
                'Added with AI ✨',
                null,
                draft.date,
                1 // isAiGenerated = 1
            );
            setDraftStatusMap(prev => ({ ...prev, [msgId]: 'CONFIRMED' }));
            Alert.alert('Transaction Recorded', `"${draft.title}" was saved to your ledger and tagged with ✨ AI.`);
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to save transaction');
        } finally {
            setIsSavingDraft(null);
        }
    };

    const handleDiscardDraftTransaction = (msgId: string) => {
        setDraftStatusMap(prev => ({ ...prev, [msgId]: 'DISCARDED' }));
    };

    const handleConfirmDraftDelete = async (msgId: string, draftDelete: any) => {
        if (isDeletingDraft || deleteStatusMap[msgId]) return;
        try {
            setIsDeletingDraft(msgId);
            await deleteTransaction(draftDelete.transactionId, false);
            setDeleteStatusMap(prev => ({ ...prev, [msgId]: 'CONFIRMED' }));
            Alert.alert(
                'Moved to Recycle Bin 🗑️',
                `"${draftDelete.title}" (${formatAmount(draftDelete.amount)}) was moved to the Recycle Bin and will be preserved for 7 days.`
            );
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to delete transaction');
        } finally {
            setIsDeletingDraft(null);
        }
    };

    const handleDiscardDraftDelete = (msgId: string) => {
        setDeleteStatusMap(prev => ({ ...prev, [msgId]: 'DISCARDED' }));
    };

    const handleConfirmDraftUpdate = async (msgId: string, draftUpdate: any) => {
        if (isUpdatingDraft || updateStatusMap[msgId]) return;
        try {
            setIsUpdatingDraft(msgId);
            const db = await openDatabase();
            const currentTx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [draftUpdate.transactionId]);
            if (!currentTx) throw new Error('Transaction was not found.');

            await updateTransaction(
                currentTx.id,
                draftUpdate.newAmount ?? currentTx.amount,
                currentTx.type,
                currentTx.account_id,
                draftUpdate.newTitle ?? currentTx.title,
                currentTx.date,
                currentTx.category_id,
                currentTx.image_uri,
                currentTx.notes
            );
            setUpdateStatusMap(prev => ({ ...prev, [msgId]: 'CONFIRMED' }));
            Alert.alert(
                'Transaction Updated ✅',
                `Updated "${draftUpdate.currentTitle}" amount to ${formatAmount(draftUpdate.newAmount)}.`
            );
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to update transaction');
        } finally {
            setIsUpdatingDraft(null);
        }
    };

    const handleDiscardDraftUpdate = (msgId: string) => {
        setUpdateStatusMap(prev => ({ ...prev, [msgId]: 'DISCARDED' }));
    };

    const handleDeleteSingleAiTx = async (txId: number, txTitle: string) => {
        Alert.alert(
            'Delete AI Transaction',
            `Are you sure you want to remove "${txTitle}" from your ledger? Your account balance will be restored.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            setIsDeletingAiTx(true);
                            await deleteAiGeneratedTransactions([txId]);
                            setDeletedAiTxIds(prev => new Set(prev).add(txId));
                            Alert.alert('Removed', `Transaction was deleted and ledger balances restored.`);
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Failed to delete transaction');
                        } finally {
                            setIsDeletingAiTx(false);
                        }
                    },
                },
            ]
        );
    };

    const handleDeleteAllAiTxs = async (allTxs: Transaction[]) => {
        const activeTxs = allTxs.filter(t => !deletedAiTxIds.has(t.id));
        if (activeTxs.length === 0) return;

        Alert.alert(
            'Delete All AI Transactions',
            `Are you sure you want to remove all ${activeTxs.length} AI-generated transaction(s)? All account balances will be restored.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete All',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            setIsDeletingAiTx(true);
                            const count = await deleteAiGeneratedTransactions(activeTxs.map(t => t.id));
                            setDeletedAiTxIds(prev => {
                                const next = new Set(prev);
                                activeTxs.forEach(t => next.add(t.id));
                                return next;
                            });
                            Alert.alert('Reverted', `Removed ${count} AI transaction(s) and restored ledger balances.`);
                        } catch (e: any) {
                            Alert.alert('Error', e.message || 'Failed to delete transactions');
                        } finally {
                            setIsDeletingAiTx(false);
                        }
                    },
                },
            ]
        );
    };

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <StatusBar
                barStyle={isDark ? 'light-content' : 'dark-content'}
                backgroundColor={colors.surface}
            />

            {/* ── Top Bar ── */}
            <View
                style={[
                    styles.header,
                    {
                        backgroundColor: colors.surface,
                        borderBottomColor: isDark ? colors.border : '#e2e8f0',
                        paddingTop: Math.max(insets.top, 12),
                    },
                ]}
            >
                <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={handleGoBack}
                    style={[styles.backButton, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9' }]}
                    accessibilityLabel="Go Back"
                >
                    <MaterialCommunityIcons name="arrow-left" size={22} color={colors.text} />
                </TouchableOpacity>

                <View style={styles.headerTitleWrap}>
                    <View style={styles.headerTitleRow}>
                        <View style={[styles.headerAiIconBox, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                            <AiLogo size={18} />
                        </View>
                        <Text style={[styles.headerTitle, { color: colors.text }]} numberOfLines={1}>
                            AI Assistant
                        </Text>
                    </View>
                    <View style={styles.offlineStatusRow}>
                        <View style={styles.onlineDot} />
                        <Text style={[styles.offlineStatusText, { color: colors.textSecondary }]} numberOfLines={1}>
                            100% Offline • Private
                        </Text>
                    </View>
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                    <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={() => setIsGemmaModalVisible(true)}
                        style={[
                            styles.headerModelBadge,
                            activeModel.status === 'ready'
                                ? { backgroundColor: isDark ? '#064e3b' : '#ecfdf5', borderColor: '#10b981' }
                                : activeModel.status === 'downloading'
                                ? { backgroundColor: isDark ? '#1e1b4b' : '#f5f3ff', borderColor: '#8b5cf6' }
                                : { backgroundColor: isDark ? '#1e293b' : '#f1f5f9', borderColor: isDark ? '#334155' : '#cbd5e1' },
                        ]}
                        accessibilityLabel="On-Device AI Model Settings"
                    >
                        {activeModel.status === 'downloading' ? (
                            <ActivityIndicator size={12} color="#8b5cf6" style={{ marginRight: 4 }} />
                        ) : (
                            <MaterialCommunityIcons
                                name={activeModel.status === 'ready' ? 'check-decagram' : 'chip'}
                                size={14}
                                color={activeModel.status === 'ready' ? '#10b981' : '#8b5cf6'}
                                style={{ marginRight: 4 }}
                            />
                        )}
                        <Text
                            style={[
                                styles.headerModelText,
                                {
                                    color:
                                        activeModel.status === 'ready'
                                            ? '#10b981'
                                            : activeModel.status === 'downloading'
                                            ? '#8b5cf6'
                                            : activeModel.status === 'paused'
                                            ? '#f59e0b'
                                            : colors.textSecondary,
                                },
                            ]}
                            numberOfLines={1}
                        >
                            {activeModel.status === 'ready'
                                ? `⚡ ${activeModel.name}: Ready`
                                : activeModel.status === 'downloading'
                                ? `⚡ ${activeModel.name}: ${activeModel.progressPercent}%`
                                : activeModel.status === 'paused'
                                ? `⏸️ ${activeModel.name}: Paused`
                                : '⚠️ Install AI Engine'}
                        </Text>
                    </TouchableOpacity>

                    {messages.length > 0 && (
                        <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={handleClearChat}
                            style={[styles.clearButton, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9' }]}
                            accessibilityLabel="Clear Chat"
                        >
                            <MaterialCommunityIcons name="trash-can-outline" size={18} color={colors.textSecondary} />
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            {/* ── Conversation Area ── */}
            <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                keyboardVerticalOffset={0}
            >
                <ScrollView
                    ref={scrollViewRef}
                    style={styles.chatScroll}
                    contentContainerStyle={[
                        styles.chatContent,
                        messages.length === 0 && styles.emptyChatContent,
                    ]}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    {messages.length === 0 ? (
                        /* Welcome Hero, Model Capabilities & Example Prompts */
                        <View style={styles.welcomeContainer}>
                            <View style={[styles.welcomeIconBox, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                                <AiLogo size={56} />
                            </View>
                            <Text style={[styles.welcomeTitle, { color: colors.text }]}>
                                CleverAI Assistant
                            </Text>
                            <Text style={[styles.welcomeSubtitle, { color: colors.textSecondary }]}>
                                100% private on-device financial intelligence. Operates offline directly on your phone with zero cloud tracking.
                            </Text>

                            {/* Model Capabilities */}
                            <View style={styles.capabilitiesSection}>
                                <Text style={[styles.sectionHeading, { color: colors.text }]}>
                                    Model Capabilities
                                </Text>
                                <View style={styles.capabilitiesGrid}>
                                    {MODEL_CAPABILITIES.map((cap, cIdx) => (
                                        <View
                                            key={cIdx}
                                            style={[
                                                styles.capabilityCard,
                                                {
                                                    backgroundColor: colors.surface,
                                                    borderColor: isDark ? colors.border : '#e2e8f0',
                                                },
                                            ]}
                                        >
                                            <View style={[styles.capIconBox, { backgroundColor: isDark ? '#1e1c2e' : '#f5f3ff' }]}>
                                                <MaterialCommunityIcons name={cap.icon as any} size={16} color="#8b5cf6" />
                                            </View>
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.capabilityTitle, { color: colors.text }]}>
                                                    {cap.title}
                                                </Text>
                                                <Text style={[styles.capabilityDesc, { color: colors.textSecondary }]}>
                                                    {cap.desc}
                                                </Text>
                                            </View>
                                        </View>
                                    ))}
                                </View>
                            </View>

                            {/* Sample Example Prompts */}
                            <View style={styles.examplePromptsSection}>
                                <Text style={[styles.sectionHeading, { color: colors.text }]}>
                                    Example Prompts
                                </Text>
                                <View style={styles.examplePromptsGrid}>
                                    {EXAMPLE_PROMPTS.map((item, idx) => (
                                        <TouchableOpacity
                                            key={idx}
                                            activeOpacity={0.7}
                                            onPress={() => handleRunQuery(item.query)}
                                            style={[
                                                styles.examplePromptCard,
                                                {
                                                    backgroundColor: colors.surface,
                                                    borderColor: isDark ? colors.border : '#e2e8f0',
                                                },
                                            ]}
                                        >
                                            <MaterialCommunityIcons name={item.icon as any} size={15} color="#8b5cf6" />
                                            <Text style={[styles.examplePromptText, { color: colors.text }]} numberOfLines={1}>
                                                {item.label}
                                            </Text>
                                            <MaterialCommunityIcons name="arrow-top-right" size={14} color={colors.textMuted} />
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            </View>
                        </View>
                    ) : (
                        /* Chat Messages */
                        messages.map((msg) => (
                            <View
                                key={msg.id}
                                style={[
                                    styles.messageRow,
                                    msg.sender === 'user' ? styles.userMessageRow : styles.aiMessageRow,
                                ]}
                            >
                                {msg.sender === 'ai' && (
                                    <View style={[styles.aiAvatar, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                                        <AiLogo size={18} />
                                    </View>
                                )}

                                <View
                                    style={[
                                        styles.messageBubble,
                                        msg.sender === 'user'
                                            ? [styles.userBubble, { backgroundColor: isDark ? '#4c1d95' : '#8b5cf6' }]
                                            : [styles.aiBubble, { backgroundColor: colors.surface, borderColor: isDark ? colors.border : '#e2e8f0' }],
                                    ]}
                                >
                                    {/* App Guidance Header Badge if FAQ */}
                                    {msg.result?.intent === 'FAQ_GUIDANCE' && (
                                        <View style={[styles.faqBadgeRow, { backgroundColor: isDark ? '#1e1b4b' : '#ede9fe' }]}>
                                            <MaterialCommunityIcons name="lightbulb-on-outline" size={14} color="#8b5cf6" />
                                            <Text style={[styles.faqBadgeText, { color: isDark ? '#c084fc' : '#6d28d9' }]}>
                                                App Guidance & Help
                                            </Text>
                                        </View>
                                    )}

                                    {/* Rich Text Formatter */}
                                    {msg.sender === 'ai' ? (
                                        <FormattedAiText
                                            text={msg.text}
                                            color={colors.text}
                                            isDark={isDark}
                                        />
                                    ) : (
                                        <Text style={[styles.messageText, { color: '#ffffff' }]}>
                                            {msg.text}
                                        </Text>
                                    )}

                                    {/* AI Draft Transaction Verification Card */}
                                    {msg.result?.draftTransaction && (
                                        <View
                                            style={[
                                                styles.draftCard,
                                                {
                                                    backgroundColor: isDark ? '#1a102f' : '#f5f3ff',
                                                    borderColor: isDark ? '#7c3aed' : '#c4b5fd',
                                                },
                                            ]}
                                        >
                                            <View style={styles.draftHeaderRow}>
                                                <View style={[styles.draftBadge, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                                                    <MaterialCommunityIcons name="creation" size={13} color="#8b5cf6" />
                                                    <Text style={[styles.draftBadgeText, { color: isDark ? '#c084fc' : '#6d28d9' }]}>
                                                        AI Entry Draft
                                                    </Text>
                                                </View>
                                                <Text style={[styles.draftDateText, { color: colors.textSecondary }]}>
                                                    {formatTxDate(msg.result.draftTransaction.date)}
                                                </Text>
                                            </View>

                                            <View style={styles.draftContentRow}>
                                                <CategoryIcon
                                                    icon={msg.result.draftTransaction.categoryIcon || 'tag-outline'}
                                                    color={msg.result.draftTransaction.categoryColor || '#8b5cf6'}
                                                    size={32}
                                                />
                                                <View style={{ flex: 1, marginLeft: 10 }}>
                                                    <Text style={[styles.draftTxTitle, { color: colors.text }]} numberOfLines={1}>
                                                        {msg.result.draftTransaction.title}
                                                    </Text>
                                                    <View style={styles.draftMetaRow}>
                                                        <View style={[styles.draftCategoryPill, { backgroundColor: isDark ? '#312e81' : '#e0e7ff' }]}>
                                                            <Text style={[styles.draftCategoryText, { color: isDark ? '#a5b4fc' : '#4338ca' }]}>
                                                                {msg.result.draftTransaction.categoryName || 'Auto: Uncategorized'}
                                                            </Text>
                                                        </View>
                                                        <Text style={[styles.draftAccountText, { color: colors.textSecondary }]}>
                                                            • {msg.result.draftTransaction.accountName}
                                                        </Text>
                                                    </View>
                                                </View>
                                                <Text
                                                    style={[
                                                        styles.draftAmountText,
                                                        {
                                                            color: msg.result.draftTransaction.type === 'INCOME' ? colors.success : colors.error,
                                                        },
                                                    ]}
                                                >
                                                    {msg.result.draftTransaction.type === 'INCOME' ? '+' : '-'}
                                                    {formatAmount(msg.result.draftTransaction.amount)}
                                                </Text>
                                            </View>

                                            {draftStatusMap[msg.id] === 'CONFIRMED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#064e3b' : '#ecfdf5' }]}>
                                                    <MaterialCommunityIcons name="check-circle" size={16} color="#10b981" />
                                                    <Text style={[styles.confirmedText, { color: '#10b981' }]}>
                                                        Added to Ledger • Tagged as Added with AI ✨
                                                    </Text>
                                                </View>
                                            ) : draftStatusMap[msg.id] === 'DISCARDED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#450a0a' : '#fef2f2' }]}>
                                                    <MaterialCommunityIcons name="close-circle-outline" size={16} color="#ef4444" />
                                                    <Text style={[styles.confirmedText, { color: '#ef4444' }]}>
                                                        Draft Discarded
                                                    </Text>
                                                </View>
                                            ) : (
                                                <View style={styles.draftActionsRow}>
                                                    <TouchableOpacity
                                                        style={[styles.discardBtn, { borderColor: isDark ? colors.border : '#cbd5e1' }]}
                                                        onPress={() => handleDiscardDraftTransaction(msg.id)}
                                                        disabled={isSavingDraft === msg.id}
                                                    >
                                                        <Text style={[styles.discardBtnText, { color: colors.textSecondary }]}>Discard</Text>
                                                    </TouchableOpacity>

                                                    <TouchableOpacity
                                                        style={[styles.confirmBtn, { backgroundColor: '#7c3aed' }]}
                                                        onPress={() => handleConfirmDraftTransaction(msg.id, msg.result!.draftTransaction!)}
                                                        disabled={isSavingDraft === msg.id}
                                                    >
                                                        {isSavingDraft === msg.id ? (
                                                            <ActivityIndicator size="small" color="#ffffff" />
                                                        ) : (
                                                            <>
                                                                <MaterialCommunityIcons name="check" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                                                                <Text style={styles.confirmBtnText}>Confirm & Add to Ledger</Text>
                                                            </>
                                                        )}
                                                    </TouchableOpacity>
                                                </View>
                                            )}
                                        </View>
                                    )}

                                    {/* AI Draft Delete Confirmation Card */}
                                    {msg.result?.draftDelete && (
                                        <View
                                            style={[
                                                styles.draftCard,
                                                {
                                                    backgroundColor: isDark ? '#2a1215' : '#fef2f2',
                                                    borderColor: isDark ? '#ef4444' : '#fca5a5',
                                                },
                                            ]}
                                        >
                                            <View style={styles.draftHeaderRow}>
                                                <View style={[styles.draftBadge, { backgroundColor: isDark ? '#450a0a' : '#fee2e2' }]}>
                                                    <MaterialCommunityIcons name="delete-outline" size={13} color="#ef4444" />
                                                    <Text style={[styles.draftBadgeText, { color: '#ef4444' }]}>
                                                        Delete Confirmation
                                                    </Text>
                                                </View>
                                                <Text style={[styles.draftDateText, { color: colors.textSecondary }]}>
                                                    {formatTxDate(msg.result.draftDelete.date)}
                                                </Text>
                                            </View>

                                            <View style={styles.draftContentRow}>
                                                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: isDark ? '#450a0a' : '#fee2e2', alignItems: 'center', justifyContent: 'center' }}>
                                                    <MaterialCommunityIcons name="delete-restore" size={20} color="#ef4444" />
                                                </View>
                                                <View style={{ flex: 1, marginLeft: 10 }}>
                                                    <Text style={[styles.draftTxTitle, { color: colors.text }]} numberOfLines={1}>
                                                        {msg.result.draftDelete.title}
                                                    </Text>
                                                    <View style={styles.draftMetaRow}>
                                                        {msg.result.draftDelete.accountName && (
                                                            <Text style={[styles.draftAccountText, { color: colors.textSecondary }]}>
                                                                {msg.result.draftDelete.accountName}
                                                            </Text>
                                                        )}
                                                        <Text style={[styles.draftCategoryText, { color: '#ef4444', marginLeft: 4 }]}>
                                                            • Will move to Recycle Bin (7d safety net)
                                                        </Text>
                                                    </View>
                                                </View>
                                                <Text style={[styles.draftAmountText, { color: colors.error }]}>
                                                    {formatAmount(msg.result.draftDelete.amount)}
                                                </Text>
                                            </View>

                                            {deleteStatusMap[msg.id] === 'CONFIRMED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#450a0a' : '#fef2f2' }]}>
                                                    <MaterialCommunityIcons name="check-circle" size={16} color="#ef4444" />
                                                    <Text style={[styles.confirmedText, { color: '#ef4444' }]}>
                                                        Moved to Recycle Bin • Kept for 7 days
                                                    </Text>
                                                </View>
                                            ) : deleteStatusMap[msg.id] === 'DISCARDED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' }]}>
                                                    <MaterialCommunityIcons name="close-circle-outline" size={16} color={colors.textSecondary} />
                                                    <Text style={[styles.confirmedText, { color: colors.textSecondary }]}>
                                                        Action Cancelled
                                                    </Text>
                                                </View>
                                            ) : (
                                                <View style={styles.draftActionsRow}>
                                                    <TouchableOpacity
                                                        style={[styles.discardBtn, { borderColor: isDark ? colors.border : '#cbd5e1' }]}
                                                        onPress={() => handleDiscardDraftDelete(msg.id)}
                                                        disabled={isDeletingDraft === msg.id}
                                                    >
                                                        <Text style={[styles.discardBtnText, { color: colors.textSecondary }]}>Cancel</Text>
                                                    </TouchableOpacity>

                                                    <TouchableOpacity
                                                        style={[styles.confirmBtn, { backgroundColor: '#ef4444' }]}
                                                        onPress={() => handleConfirmDraftDelete(msg.id, msg.result!.draftDelete!)}
                                                        disabled={isDeletingDraft === msg.id}
                                                    >
                                                        {isDeletingDraft === msg.id ? (
                                                            <ActivityIndicator size="small" color="#ffffff" />
                                                        ) : (
                                                            <>
                                                                <MaterialCommunityIcons name="trash-can-outline" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                                                                <Text style={styles.confirmBtnText}>Confirm & Move to Bin</Text>
                                                            </>
                                                        )}
                                                    </TouchableOpacity>
                                                </View>
                                            )}
                                        </View>
                                    )}

                                    {/* AI Draft Update Confirmation Card */}
                                    {msg.result?.draftUpdate && (
                                        <View
                                            style={[
                                                styles.draftCard,
                                                {
                                                    backgroundColor: isDark ? '#0f172a' : '#f0fdf4',
                                                    borderColor: isDark ? '#38bdf8' : '#86efac',
                                                },
                                            ]}
                                        >
                                            <View style={styles.draftHeaderRow}>
                                                <View style={[styles.draftBadge, { backgroundColor: isDark ? '#1e293b' : '#dcfce7' }]}>
                                                    <MaterialCommunityIcons name="pencil-outline" size={13} color="#0ea5e9" />
                                                    <Text style={[styles.draftBadgeText, { color: isDark ? '#38bdf8' : '#0369a1' }]}>
                                                        Update Confirmation
                                                    </Text>
                                                </View>
                                                <Text style={[styles.draftDateText, { color: colors.textSecondary }]}>
                                                    {formatTxDate(msg.result.draftUpdate.date)}
                                                </Text>
                                            </View>

                                            <View style={styles.draftContentRow}>
                                                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: isDark ? '#1e293b' : '#e0f2fe', alignItems: 'center', justifyContent: 'center' }}>
                                                    <MaterialCommunityIcons name="cash-sync" size={20} color="#0ea5e9" />
                                                </View>
                                                <View style={{ flex: 1, marginLeft: 10 }}>
                                                    <Text style={[styles.draftTxTitle, { color: colors.text }]} numberOfLines={1}>
                                                        {msg.result.draftUpdate.currentTitle}
                                                    </Text>
                                                    <View style={styles.draftMetaRow}>
                                                        <Text style={[styles.draftAccountText, { color: colors.textSecondary }]}>
                                                            Amount: {formatAmount(msg.result.draftUpdate.currentAmount)} ➔
                                                        </Text>
                                                        <Text style={[styles.draftAmountText, { fontSize: 14, color: colors.primary, marginLeft: 4 }]}>
                                                            {formatAmount(msg.result.draftUpdate.newAmount)}
                                                        </Text>
                                                    </View>
                                                </View>
                                            </View>

                                            {updateStatusMap[msg.id] === 'CONFIRMED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#064e3b' : '#ecfdf5' }]}>
                                                    <MaterialCommunityIcons name="check-circle" size={16} color="#10b981" />
                                                    <Text style={[styles.confirmedText, { color: '#10b981' }]}>
                                                        Updated Successfully
                                                    </Text>
                                                </View>
                                            ) : updateStatusMap[msg.id] === 'DISCARDED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' }]}>
                                                    <MaterialCommunityIcons name="close-circle-outline" size={16} color={colors.textSecondary} />
                                                    <Text style={[styles.confirmedText, { color: colors.textSecondary }]}>
                                                        Update Cancelled
                                                    </Text>
                                                </View>
                                            ) : (
                                                <View style={styles.draftActionsRow}>
                                                    <TouchableOpacity
                                                        style={[styles.discardBtn, { borderColor: isDark ? colors.border : '#cbd5e1' }]}
                                                        onPress={() => handleDiscardDraftUpdate(msg.id)}
                                                        disabled={isUpdatingDraft === msg.id}
                                                    >
                                                        <Text style={[styles.discardBtnText, { color: colors.textSecondary }]}>Cancel</Text>
                                                    </TouchableOpacity>

                                                    <TouchableOpacity
                                                        style={[styles.confirmBtn, { backgroundColor: '#0284c7' }]}
                                                        onPress={() => handleConfirmDraftUpdate(msg.id, msg.result!.draftUpdate!)}
                                                        disabled={isUpdatingDraft === msg.id}
                                                    >
                                                        {isUpdatingDraft === msg.id ? (
                                                            <ActivityIndicator size="small" color="#ffffff" />
                                                        ) : (
                                                            <>
                                                                <MaterialCommunityIcons name="check" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                                                                <Text style={styles.confirmBtnText}>Confirm & Update</Text>
                                                            </>
                                                        )}
                                                    </TouchableOpacity>
                                                </View>
                                            )}
                                        </View>
                                    )}

                                    {/* AI-Tagged Transactions Management Card */}
                                    {msg.result?.aiTransactionsList && msg.result.aiTransactionsList.length > 0 && (
                                        <View
                                            style={[
                                                styles.aiManageCard,
                                                {
                                                    backgroundColor: isDark ? '#18181b' : '#f8fafc',
                                                    borderColor: isDark ? '#3f3f46' : '#e2e8f0',
                                                },
                                            ]}
                                        >
                                            <View style={styles.aiManageHeader}>
                                                <MaterialCommunityIcons name="creation" size={15} color="#8b5cf6" />
                                                <Text style={[styles.aiManageHeaderTitle, { color: colors.text }]}>
                                                    AI-TAGGED TRANSACTIONS ({msg.result.aiTransactionsList.filter(t => !deletedAiTxIds.has(t.id)).length})
                                                </Text>
                                            </View>

                                            {msg.result.aiTransactionsList.filter(t => !deletedAiTxIds.has(t.id)).length === 0 ? (
                                                <View style={{ paddingVertical: 10, alignItems: 'center' }}>
                                                    <MaterialCommunityIcons name="check-all" size={22} color="#10b981" />
                                                    <Text style={{ color: colors.textSecondary, fontSize: 12.5, marginTop: 4 }}>
                                                        All listed AI transactions have been removed.
                                                    </Text>
                                                </View>
                                            ) : (
                                                <>
                                                    {msg.result.aiTransactionsList
                                                        .filter(t => !deletedAiTxIds.has(t.id))
                                                        .map((tx) => (
                                                            <View
                                                                key={tx.id}
                                                                style={[
                                                                    styles.aiManageRow,
                                                                    {
                                                                        backgroundColor: isDark ? colors.surface : '#ffffff',
                                                                        borderColor: isDark ? colors.border : '#e2e8f0',
                                                                    },
                                                                ]}
                                                            >
                                                                <View style={{ flex: 1, marginRight: 8 }}>
                                                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                                                        <Text style={[styles.txTitle, { color: colors.text }]} numberOfLines={1}>
                                                                            {tx.title}
                                                                        </Text>
                                                                        <View style={[styles.aiLedgerBadge, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                                                                            <Text style={[styles.aiLedgerBadgeText, { color: isDark ? '#c084fc' : '#7c3aed' }]}>✨ AI</Text>
                                                                        </View>
                                                                    </View>
                                                                    <Text style={[styles.txDate, { color: colors.textSecondary }]}>
                                                                        {formatTxDate(tx.date)}
                                                                    </Text>
                                                                </View>

                                                                <Text
                                                                    style={[
                                                                        styles.txAmount,
                                                                        {
                                                                            color: tx.type === 'INCOME' ? colors.success : colors.error,
                                                                            marginRight: 10,
                                                                        },
                                                                    ]}
                                                                >
                                                                    {tx.type === 'INCOME' ? '+' : '-'}{formatAmount(tx.amount)}
                                                                </Text>

                                                                <TouchableOpacity
                                                                    style={[styles.deleteAiBtn, { backgroundColor: isDark ? '#3f1a1a' : '#fee2e2' }]}
                                                                    onPress={() => handleDeleteSingleAiTx(tx.id, tx.title)}
                                                                    disabled={isDeletingAiTx}
                                                                >
                                                                    <MaterialCommunityIcons name="trash-can-outline" size={15} color="#ef4444" />
                                                                </TouchableOpacity>
                                                            </View>
                                                        ))}

                                                    {msg.result.aiTransactionsList.filter(t => !deletedAiTxIds.has(t.id)).length > 1 && (
                                                        <TouchableOpacity
                                                            style={[styles.deleteAllAiBtn, { backgroundColor: isDark ? '#450a0a' : '#fee2e2' }]}
                                                            onPress={() => handleDeleteAllAiTxs(msg.result!.aiTransactionsList!)}
                                                            disabled={isDeletingAiTx}
                                                        >
                                                            <MaterialCommunityIcons name="delete-sweep-outline" size={16} color="#ef4444" style={{ marginRight: 6 }} />
                                                            <Text style={[styles.deleteAllAiBtnText, { color: '#ef4444' }]}>
                                                                Remove All AI Transactions
                                                            </Text>
                                                        </TouchableOpacity>
                                                    )}
                                                </>
                                            )}
                                        </View>
                                    )}

                                    {/* AI Draft Delete Confirmation Card */}
                                    {msg.result?.draftDelete && (
                                        <View
                                            style={[
                                                styles.draftCard,
                                                {
                                                    backgroundColor: isDark ? '#2a1215' : '#fef2f2',
                                                    borderColor: isDark ? '#ef4444' : '#fca5a5',
                                                },
                                            ]}
                                        >
                                            <View style={styles.draftHeaderRow}>
                                                <View style={[styles.draftBadge, { backgroundColor: isDark ? '#450a0a' : '#fee2e2' }]}>
                                                    <MaterialCommunityIcons name="delete-outline" size={13} color="#ef4444" />
                                                    <Text style={[styles.draftBadgeText, { color: '#ef4444' }]}>
                                                        Delete Confirmation
                                                    </Text>
                                                </View>
                                                <Text style={[styles.draftDateText, { color: colors.textSecondary }]}>
                                                    {formatTxDate(msg.result.draftDelete.date)}
                                                </Text>
                                            </View>

                                            <View style={styles.draftContentRow}>
                                                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: isDark ? '#450a0a' : '#fee2e2', alignItems: 'center', justifyContent: 'center' }}>
                                                    <MaterialCommunityIcons name="delete-restore" size={20} color="#ef4444" />
                                                </View>
                                                <View style={{ flex: 1, marginLeft: 10 }}>
                                                    <Text style={[styles.draftTxTitle, { color: colors.text }]} numberOfLines={1}>
                                                        {msg.result.draftDelete.title}
                                                    </Text>
                                                    <View style={styles.draftMetaRow}>
                                                        {msg.result.draftDelete.accountName && (
                                                            <Text style={[styles.draftAccountText, { color: colors.textSecondary }]}>
                                                                {msg.result.draftDelete.accountName}
                                                            </Text>
                                                        )}
                                                        <Text style={[styles.draftCategoryText, { color: '#ef4444', marginLeft: 4 }]}>
                                                            • Will move to Recycle Bin (7d safety net)
                                                        </Text>
                                                    </View>
                                                </View>
                                                <Text style={[styles.draftAmountText, { color: colors.error }]}>
                                                    {formatAmount(msg.result.draftDelete.amount)}
                                                </Text>
                                            </View>

                                            {deleteStatusMap[msg.id] === 'CONFIRMED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#450a0a' : '#fef2f2' }]}>
                                                    <MaterialCommunityIcons name="check-circle" size={16} color="#ef4444" />
                                                    <Text style={[styles.confirmedText, { color: '#ef4444' }]}>
                                                        Moved to Recycle Bin • Kept for 7 days
                                                    </Text>
                                                </View>
                                            ) : deleteStatusMap[msg.id] === 'DISCARDED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' }]}>
                                                    <MaterialCommunityIcons name="close-circle-outline" size={16} color={colors.textSecondary} />
                                                    <Text style={[styles.confirmedText, { color: colors.textSecondary }]}>
                                                        Action Cancelled
                                                    </Text>
                                                </View>
                                            ) : (
                                                <View style={styles.draftActionsRow}>
                                                    <TouchableOpacity
                                                        style={[styles.discardBtn, { borderColor: isDark ? colors.border : '#cbd5e1' }]}
                                                        onPress={() => handleDiscardDraftDelete(msg.id)}
                                                        disabled={isDeletingDraft === msg.id}
                                                    >
                                                        <Text style={[styles.discardBtnText, { color: colors.textSecondary }]}>Cancel</Text>
                                                    </TouchableOpacity>

                                                    <TouchableOpacity
                                                        style={[styles.confirmBtn, { backgroundColor: '#ef4444' }]}
                                                        onPress={() => handleConfirmDraftDelete(msg.id, msg.result!.draftDelete!)}
                                                        disabled={isDeletingDraft === msg.id}
                                                    >
                                                        {isDeletingDraft === msg.id ? (
                                                            <ActivityIndicator size="small" color="#ffffff" />
                                                        ) : (
                                                            <>
                                                                <MaterialCommunityIcons name="trash-can-outline" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                                                                <Text style={styles.confirmBtnText}>Confirm & Move to Bin</Text>
                                                            </>
                                                        )}
                                                    </TouchableOpacity>
                                                </View>
                                            )}
                                        </View>
                                    )}

                                    {/* AI Draft Update Confirmation Card */}
                                    {msg.result?.draftUpdate && (
                                        <View
                                            style={[
                                                styles.draftCard,
                                                {
                                                    backgroundColor: isDark ? '#0f172a' : '#f0fdf4',
                                                    borderColor: isDark ? '#38bdf8' : '#86efac',
                                                },
                                            ]}
                                        >
                                            <View style={styles.draftHeaderRow}>
                                                <View style={[styles.draftBadge, { backgroundColor: isDark ? '#1e293b' : '#dcfce7' }]}>
                                                    <MaterialCommunityIcons name="pencil-outline" size={13} color="#0ea5e9" />
                                                    <Text style={[styles.draftBadgeText, { color: isDark ? '#38bdf8' : '#0369a1' }]}>
                                                        Update Confirmation
                                                    </Text>
                                                </View>
                                                <Text style={[styles.draftDateText, { color: colors.textSecondary }]}>
                                                    {formatTxDate(msg.result.draftUpdate.date)}
                                                </Text>
                                            </View>

                                            <View style={styles.draftContentRow}>
                                                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: isDark ? '#1e293b' : '#e0f2fe', alignItems: 'center', justifyContent: 'center' }}>
                                                    <MaterialCommunityIcons name="cash-sync" size={20} color="#0ea5e9" />
                                                </View>
                                                <View style={{ flex: 1, marginLeft: 10 }}>
                                                    <Text style={[styles.draftTxTitle, { color: colors.text }]} numberOfLines={1}>
                                                        {msg.result.draftUpdate.currentTitle}
                                                    </Text>
                                                    <View style={styles.draftMetaRow}>
                                                        <Text style={[styles.draftAccountText, { color: colors.textSecondary }]}>
                                                            Amount: {formatAmount(msg.result.draftUpdate.currentAmount)} ➔
                                                        </Text>
                                                        <Text style={[styles.draftAmountText, { fontSize: 14, color: colors.primary, marginLeft: 4 }]}>
                                                            {formatAmount(msg.result.draftUpdate.newAmount)}
                                                        </Text>
                                                    </View>
                                                </View>
                                            </View>

                                            {updateStatusMap[msg.id] === 'CONFIRMED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#064e3b' : '#ecfdf5' }]}>
                                                    <MaterialCommunityIcons name="check-circle" size={16} color="#10b981" />
                                                    <Text style={[styles.confirmedText, { color: '#10b981' }]}>
                                                        Updated Successfully
                                                    </Text>
                                                </View>
                                            ) : updateStatusMap[msg.id] === 'DISCARDED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' }]}>
                                                    <MaterialCommunityIcons name="close-circle-outline" size={16} color={colors.textSecondary} />
                                                    <Text style={[styles.confirmedText, { color: colors.textSecondary }]}>
                                                        Update Cancelled
                                                    </Text>
                                                </View>
                                            ) : (
                                                <View style={styles.draftActionsRow}>
                                                    <TouchableOpacity
                                                        style={[styles.discardBtn, { borderColor: isDark ? colors.border : '#cbd5e1' }]}
                                                        onPress={() => handleDiscardDraftUpdate(msg.id)}
                                                        disabled={isUpdatingDraft === msg.id}
                                                    >
                                                        <Text style={[styles.discardBtnText, { color: colors.textSecondary }]}>Cancel</Text>
                                                    </TouchableOpacity>

                                                    <TouchableOpacity
                                                        style={[styles.confirmBtn, { backgroundColor: '#0284c7' }]}
                                                        onPress={() => handleConfirmDraftUpdate(msg.id, msg.result!.draftUpdate!)}
                                                        disabled={isUpdatingDraft === msg.id}
                                                    >
                                                        {isUpdatingDraft === msg.id ? (
                                                            <ActivityIndicator size="small" color="#ffffff" />
                                                        ) : (
                                                            <>
                                                                <MaterialCommunityIcons name="check" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                                                                <Text style={styles.confirmBtnText}>Confirm & Update</Text>
                                                            </>
                                                        )}
                                                    </TouchableOpacity>
                                                </View>
                                            )}
                                        </View>
                                    )}

                                    {/* Stats & Total Amount Badge */}
                                    {msg.result?.stats?.totalAmount !== undefined && (
                                        <View style={[styles.statsCard, { backgroundColor: isDark ? '#1e1b4b' : '#ede9fe' }]}>
                                            <Text style={[styles.statsLabel, { color: isDark ? '#c7d2fe' : '#6d28d9' }]}>
                                                {msg.result.intent === 'LAST_OCCURRENCE'
                                                    ? 'LAST RECORDED PAYMENT'
                                                    : msg.result.intent === 'EXTREME_TRANSACTION'
                                                    ? 'AMOUNT'
                                                    : 'TOTAL CALCULATION'}
                                            </Text>
                                            <Text style={[styles.statsValue, { color: isDark ? '#a78bfa' : '#5b21b6' }]}>
                                                {formatAmount(msg.result.stats.totalAmount)}
                                            </Text>
                                        </View>
                                    )}

                                    {/* Matching Transactions List */}
                                    {msg.result && msg.result.transactions.length > 0 && (
                                        <View style={styles.transactionsList}>
                                            <Text style={[styles.transactionsHeader, { color: colors.textSecondary }]}>
                                                MATCHING TRANSACTIONS ({msg.result.transactions.length})
                                            </Text>
                                            {msg.result.transactions.slice(0, 6).map((tx) => (
                                                <View
                                                    key={tx.id}
                                                    style={[
                                                        styles.transactionRow,
                                                        {
                                                            backgroundColor: isDark ? colors.surfaceVariant : '#f8fafc',
                                                            borderColor: isDark ? colors.border : '#f1f5f9',
                                                        },
                                                    ]}
                                                >
                                                    <CategoryIcon
                                                        icon={tx.category_icon}
                                                        color={tx.category_color}
                                                        size={28}
                                                    />
                                                    <View style={styles.txInfo}>
                                                        <Text style={[styles.txTitle, { color: colors.text }]} numberOfLines={1}>
                                                            {tx.title}
                                                        </Text>
                                                        <Text style={[styles.txDate, { color: colors.textSecondary }]}>
                                                            {formatTxDate(tx.date)} {tx.account_name ? `• ${tx.account_name}` : ''}
                                                        </Text>
                                                    </View>
                                                    <Text
                                                        style={[
                                                            styles.txAmount,
                                                            { color: tx.type === 'INCOME' ? colors.success : colors.error },
                                                        ]}
                                                    >
                                                        {tx.type === 'INCOME' ? '+' : '-'}{formatAmount(tx.amount)}
                                                    </Text>
                                                </View>
                                            ))}
                                        </View>
                                    )}

                                    {/* Response Time Badge */}
                                    {msg.result && (
                                        <View style={styles.metaRow}>
                                            <MaterialCommunityIcons
                                                name={msg.result.tier === 'TIER_3_LOCAL_SLM' || activeModel.status === 'ready' ? 'lightning-bolt' : 'alert-circle-outline'}
                                                size={12}
                                                color={msg.result.tier === 'TIER_3_LOCAL_SLM' || activeModel.status === 'ready' ? '#10b981' : '#f59e0b'}
                                            />
                                            <Text
                                                style={[
                                                    styles.metaText,
                                                    { color: msg.result.tier === 'TIER_3_LOCAL_SLM' || activeModel.status === 'ready' ? colors.textMuted : '#f59e0b' },
                                                ]}
                                            >
                                                {msg.result.executionTimeMs}ms •{' '}
                                                {msg.result.tier === 'TIER_3_LOCAL_SLM' || activeModel.status === 'ready'
                                                    ? `⚡ ${msg.result.aiModelName || activeModel.name} (On-Device Intelligence)`
                                                    : '⚠️ Basic Keyword Rules (No AI Model Installed • Limited Accuracy)'}
                                            </Text>
                                        </View>
                                    )}

                                    {/* AI Model Download & Query Rewrite Guidance Card */}
                                    {msg.result?.suggestGemmaDownload && (
                                        <View
                                            style={[
                                                styles.gemmaPromptCard,
                                                {
                                                    backgroundColor: isDark ? '#1e1b4b' : '#f5f3ff',
                                                    borderColor: isDark ? '#4338ca' : '#c4b5fd',
                                                },
                                            ]}
                                        >
                                            <View style={styles.gemmaPromptHeader}>
                                                <View style={[styles.gemmaIconBox, { backgroundColor: isDark ? '#312e81' : '#ede9fe' }]}>
                                                    <MaterialCommunityIcons name="chip" size={16} color="#8b5cf6" />
                                                </View>
                                                <View style={{ flex: 1 }}>
                                                    <Text style={[styles.gemmaPromptTitle, { color: colors.text }]}>
                                                        CleverAI On-Device Engine
                                                    </Text>
                                                    <Text style={[styles.gemmaPromptSubtitle, { color: colors.textSecondary }]}>
                                                        CleverAI Core (Fast & Accurate) • CleverAI Max (Deep Reasoning)
                                                    </Text>
                                                </View>
                                                <View style={[styles.gemmaActivePill, { backgroundColor: isDark ? '#064e3b' : '#ecfdf5', borderColor: '#10b981' }]}>
                                                    <Text style={[styles.gemmaActiveText, { color: '#10b981' }]}>
                                                        100% OFFLINE
                                                    </Text>
                                                </View>
                                            </View>

                                            <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 8, lineHeight: 17 }}>
                                                Accuracy may be limited because no on-device AI model is installed. Install CleverAI Engine for high-accuracy natural language reasoning, typo tolerance, and deep financial insights.
                                            </Text>

                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                onPress={() => setIsGemmaModalVisible(true)}
                                                style={styles.gemmaDownloadCta}
                                            >
                                                <MaterialCommunityIcons
                                                    name={activeModel.status === 'downloading' ? 'progress-download' : 'download'}
                                                    size={16}
                                                    color="#ffffff"
                                                />
                                                <Text style={styles.gemmaDownloadCtaText}>
                                                    {activeModel.status === 'downloading'
                                                        ? `Downloading ${activeModel.name} (${activeModel.progressPercent}%)...`
                                                        : 'Install CleverAI Engine'}
                                                </Text>
                                            </TouchableOpacity>

                                            {/* Query Rewrite Suggestions */}
                                            {msg.result?.rewriteSuggestions && msg.result.rewriteSuggestions.length > 0 && (
                                                <View style={styles.rewriteSection}>
                                                    <View style={styles.rewriteSectionHeader}>
                                                        <MaterialCommunityIcons name="pencil-outline" size={14} color={isDark ? '#c084fc' : '#7c3aed'} />
                                                        <Text style={[styles.rewriteSectionTitle, { color: isDark ? '#c084fc' : '#7c3aed' }]}>
                                                            Rewrite query with proper words:
                                                        </Text>
                                                    </View>
                                                    <View style={styles.rewriteChipsRow}>
                                                        {msg.result.rewriteSuggestions.map((suggestion, sIdx) => (
                                                            <TouchableOpacity
                                                                key={sIdx}
                                                                activeOpacity={0.7}
                                                                onPress={() => handleRunQuery(suggestion)}
                                                                style={[
                                                                    styles.rewriteChip,
                                                                    {
                                                                        backgroundColor: colors.surface,
                                                                        borderColor: isDark ? colors.border : '#cbd5e1',
                                                                    },
                                                                ]}
                                                            >
                                                                <Text style={[styles.rewriteChipText, { color: colors.text }]}>
                                                                    {`"${suggestion}"`}
                                                                </Text>
                                                                <MaterialCommunityIcons name="arrow-top-right" size={13} color={colors.textSecondary} />
                                                            </TouchableOpacity>
                                                        ))}
                                                    </View>
                                                </View>
                                            )}
                                        </View>
                                    )}


                                    {/* AI Draft Delete Confirmation Card */}
                                    {msg.result?.draftDelete && (
                                        <View
                                            style={[
                                                styles.draftCard,
                                                {
                                                    backgroundColor: isDark ? '#2a1215' : '#fef2f2',
                                                    borderColor: isDark ? '#ef4444' : '#fca5a5',
                                                },
                                            ]}
                                        >
                                            <View style={styles.draftHeaderRow}>
                                                <View style={[styles.draftBadge, { backgroundColor: isDark ? '#450a0a' : '#fee2e2' }]}>
                                                    <MaterialCommunityIcons name="delete-outline" size={13} color="#ef4444" />
                                                    <Text style={[styles.draftBadgeText, { color: '#ef4444' }]}>
                                                        Delete Confirmation
                                                    </Text>
                                                </View>
                                                <Text style={[styles.draftDateText, { color: colors.textSecondary }]}>
                                                    {formatTxDate(msg.result.draftDelete.date)}
                                                </Text>
                                            </View>

                                            <View style={styles.draftContentRow}>
                                                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: isDark ? '#450a0a' : '#fee2e2', alignItems: 'center', justifyContent: 'center' }}>
                                                    <MaterialCommunityIcons name="delete-restore" size={20} color="#ef4444" />
                                                </View>
                                                <View style={{ flex: 1, marginLeft: 10 }}>
                                                    <Text style={[styles.draftTxTitle, { color: colors.text }]} numberOfLines={1}>
                                                        {msg.result.draftDelete.title}
                                                    </Text>
                                                    <View style={styles.draftMetaRow}>
                                                        {msg.result.draftDelete.accountName && (
                                                            <Text style={[styles.draftAccountText, { color: colors.textSecondary }]}>
                                                                {msg.result.draftDelete.accountName}
                                                            </Text>
                                                        )}
                                                        <Text style={[styles.draftCategoryText, { color: '#ef4444', marginLeft: 4 }]}>
                                                            • Will move to Recycle Bin (7d safety net)
                                                        </Text>
                                                    </View>
                                                </View>
                                                <Text style={[styles.draftAmountText, { color: colors.error }]}>
                                                    {formatAmount(msg.result.draftDelete.amount)}
                                                </Text>
                                            </View>

                                            {deleteStatusMap[msg.id] === 'CONFIRMED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#450a0a' : '#fef2f2' }]}>
                                                    <MaterialCommunityIcons name="check-circle" size={16} color="#ef4444" />
                                                    <Text style={[styles.confirmedText, { color: '#ef4444' }]}>
                                                        Moved to Recycle Bin • Kept for 7 days
                                                    </Text>
                                                </View>
                                            ) : deleteStatusMap[msg.id] === 'DISCARDED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' }]}>
                                                    <MaterialCommunityIcons name="close-circle-outline" size={16} color={colors.textSecondary} />
                                                    <Text style={[styles.confirmedText, { color: colors.textSecondary }]}>
                                                        Action Cancelled
                                                    </Text>
                                                </View>
                                            ) : (
                                                <View style={styles.draftActionsRow}>
                                                    <TouchableOpacity
                                                        style={[styles.discardBtn, { borderColor: isDark ? colors.border : '#cbd5e1' }]}
                                                        onPress={() => handleDiscardDraftDelete(msg.id)}
                                                        disabled={isDeletingDraft === msg.id}
                                                    >
                                                        <Text style={[styles.discardBtnText, { color: colors.textSecondary }]}>Cancel</Text>
                                                    </TouchableOpacity>

                                                    <TouchableOpacity
                                                        style={[styles.confirmBtn, { backgroundColor: '#ef4444' }]}
                                                        onPress={() => handleConfirmDraftDelete(msg.id, msg.result!.draftDelete!)}
                                                        disabled={isDeletingDraft === msg.id}
                                                    >
                                                        {isDeletingDraft === msg.id ? (
                                                            <ActivityIndicator size="small" color="#ffffff" />
                                                        ) : (
                                                            <>
                                                                <MaterialCommunityIcons name="trash-can-outline" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                                                                <Text style={styles.confirmBtnText}>Confirm & Move to Bin</Text>
                                                            </>
                                                        )}
                                                    </TouchableOpacity>
                                                </View>
                                            )}
                                        </View>
                                    )}

                                    {/* AI Draft Update Confirmation Card */}
                                    {msg.result?.draftUpdate && (
                                        <View
                                            style={[
                                                styles.draftCard,
                                                {
                                                    backgroundColor: isDark ? '#0f172a' : '#f0fdf4',
                                                    borderColor: isDark ? '#38bdf8' : '#86efac',
                                                },
                                            ]}
                                        >
                                            <View style={styles.draftHeaderRow}>
                                                <View style={[styles.draftBadge, { backgroundColor: isDark ? '#1e293b' : '#dcfce7' }]}>
                                                    <MaterialCommunityIcons name="pencil-outline" size={13} color="#0ea5e9" />
                                                    <Text style={[styles.draftBadgeText, { color: isDark ? '#38bdf8' : '#0369a1' }]}>
                                                        Update Confirmation
                                                    </Text>
                                                </View>
                                                <Text style={[styles.draftDateText, { color: colors.textSecondary }]}>
                                                    {formatTxDate(msg.result.draftUpdate.date)}
                                                </Text>
                                            </View>

                                            <View style={styles.draftContentRow}>
                                                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: isDark ? '#1e293b' : '#e0f2fe', alignItems: 'center', justifyContent: 'center' }}>
                                                    <MaterialCommunityIcons name="cash-sync" size={20} color="#0ea5e9" />
                                                </View>
                                                <View style={{ flex: 1, marginLeft: 10 }}>
                                                    <Text style={[styles.draftTxTitle, { color: colors.text }]} numberOfLines={1}>
                                                        {msg.result.draftUpdate.currentTitle}
                                                    </Text>
                                                    <View style={styles.draftMetaRow}>
                                                        <Text style={[styles.draftAccountText, { color: colors.textSecondary }]}>
                                                            Amount: {formatAmount(msg.result.draftUpdate.currentAmount)} ➔
                                                        </Text>
                                                        <Text style={[styles.draftAmountText, { fontSize: 14, color: colors.primary, marginLeft: 4 }]}>
                                                            {formatAmount(msg.result.draftUpdate.newAmount)}
                                                        </Text>
                                                    </View>
                                                </View>
                                            </View>

                                            {updateStatusMap[msg.id] === 'CONFIRMED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#064e3b' : '#ecfdf5' }]}>
                                                    <MaterialCommunityIcons name="check-circle" size={16} color="#10b981" />
                                                    <Text style={[styles.confirmedText, { color: '#10b981' }]}>
                                                        Updated Successfully
                                                    </Text>
                                                </View>
                                            ) : updateStatusMap[msg.id] === 'DISCARDED' ? (
                                                <View style={[styles.confirmedPill, { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' }]}>
                                                    <MaterialCommunityIcons name="close-circle-outline" size={16} color={colors.textSecondary} />
                                                    <Text style={[styles.confirmedText, { color: colors.textSecondary }]}>
                                                        Update Cancelled
                                                    </Text>
                                                </View>
                                            ) : (
                                                <View style={styles.draftActionsRow}>
                                                    <TouchableOpacity
                                                        style={[styles.discardBtn, { borderColor: isDark ? colors.border : '#cbd5e1' }]}
                                                        onPress={() => handleDiscardDraftUpdate(msg.id)}
                                                        disabled={isUpdatingDraft === msg.id}
                                                    >
                                                        <Text style={[styles.discardBtnText, { color: colors.textSecondary }]}>Cancel</Text>
                                                    </TouchableOpacity>

                                                    <TouchableOpacity
                                                        style={[styles.confirmBtn, { backgroundColor: '#0284c7' }]}
                                                        onPress={() => handleConfirmDraftUpdate(msg.id, msg.result!.draftUpdate!)}
                                                        disabled={isUpdatingDraft === msg.id}
                                                    >
                                                        {isUpdatingDraft === msg.id ? (
                                                            <ActivityIndicator size="small" color="#ffffff" />
                                                        ) : (
                                                            <>
                                                                <MaterialCommunityIcons name="check" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                                                                <Text style={styles.confirmBtnText}>Confirm & Update</Text>
                                                            </>
                                                        )}
                                                    </TouchableOpacity>
                                                </View>
                                            )}
                                        </View>
                                    )}
                                </View>
                            </View>
                        ))
                    )}

                    {isLoading && (
                        <View style={[styles.messageRow, styles.aiMessageRow]}>
                            <View style={[styles.aiAvatar, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                                <AiLogo size={18} />
                            </View>
                            <View style={[styles.messageBubble, styles.aiBubble, { backgroundColor: colors.surface, borderColor: isDark ? colors.border : '#e2e8f0', gap: 6, minWidth: 200 }]}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                    <ActivityIndicator size="small" color="#8b5cf6" />
                                    <Text style={[styles.thinkingTitle, { color: isDark ? '#c084fc' : '#7c3aed' }]}>
                                        Thinking...
                                    </Text>
                                </View>
                                <Text style={[styles.thinkingSubtitle, { color: colors.textSecondary }]}>
                                    {thinkingStage}
                                </Text>
                            </View>
                        </View>
                    )}
                </ScrollView>

                {/* ── Bottom Input Bar ── */}
                <View
                    style={[
                        styles.inputContainer,
                        {
                            backgroundColor: colors.surface,
                            borderTopColor: isDark ? colors.border : '#e2e8f0',
                            marginBottom: Platform.OS === 'android' ? androidKeyboardHeight : 0,
                            paddingBottom: isKeyboardVisible ? (Platform.OS === 'ios' ? 8 : 10) : Math.max(insets.bottom, 12),
                        },
                    ]}
                >
                    <View style={[styles.inputWrapper, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9', borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                        <MaterialCommunityIcons name="auto-fix" size={18} color="#8b5cf6" style={{ marginRight: 8 }} />
                        <TextInput
                            ref={inputRef}
                            value={inputText}
                            onChangeText={setInputText}
                            placeholder="Ask about spending, bills, or app guides..."
                            placeholderTextColor={colors.textMuted}
                            style={[styles.textInput, { color: colors.text }]}
                            returnKeyType="send"
                            onSubmitEditing={() => handleRunQuery(inputText)}
                            autoCapitalize="none"
                            autoCorrect={false}
                        />
                        {inputText.length > 0 && (
                            <TouchableOpacity activeOpacity={0.7} onPress={() => setInputText('')} style={{ padding: 4 }}>
                                <MaterialCommunityIcons name="close-circle" size={16} color={colors.textSecondary} />
                            </TouchableOpacity>
                        )}
                    </View>

                    <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => handleRunQuery(inputText)}
                        disabled={!inputText.trim() || isLoading}
                        style={[
                            styles.sendButton,
                            {
                                backgroundColor: inputText.trim() && !isLoading ? '#8b5cf6' : (isDark ? '#3730a3' : '#c4b5fd'),
                                opacity: inputText.trim() && !isLoading ? 1 : 0.6,
                            },
                        ]}
                    >
                        {isLoading ? (
                            <ActivityIndicator size="small" color="#ffffff" />
                        ) : (
                            <MaterialCommunityIcons name="send" size={18} color="#ffffff" />
                        )}
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>

            {/* On-Device AI Models Management Modal */}
            <GemmaModelModal
                visible={isGemmaModalVisible}
                onClose={() => setIsGemmaModalVisible(false)}
                onSelectPrompt={(text) => handleRunQuery(text)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingBottom: 10,
        borderBottomWidth: 1,
        gap: 8,
    },
    backButton: {
        width: 38,
        height: 38,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    headerTitleWrap: {
        flex: 1,
        minWidth: 0,
        alignItems: 'center',
    },
    headerTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    headerAiIconBox: {
        width: 22,
        height: 22,
        borderRadius: 6,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        fontSize: 17,
        fontWeight: '900',
        letterSpacing: -0.3,
    },
    offlineStatusRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        marginTop: 2,
    },
    onlineDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
        backgroundColor: '#10b981',
    },
    offlineStatusText: {
        fontSize: 10.5,
        fontWeight: '700',
    },
    clearButton: {
        width: 38,
        height: 38,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    chatScroll: {
        flex: 1,
    },
    chatContent: {
        paddingHorizontal: 16,
        paddingVertical: 16,
        gap: 14,
    },
    emptyChatContent: {
        flexGrow: 1,
        justifyContent: 'center',
    },
    welcomeContainer: {
        alignItems: 'center',
        paddingVertical: 8,
    },
    welcomeIconBox: {
        width: 76,
        height: 76,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 14,
    },
    welcomeTitle: {
        fontSize: 21,
        fontWeight: '900',
        textAlign: 'center',
        marginBottom: 6,
        letterSpacing: -0.3,
    },
    welcomeSubtitle: {
        fontSize: 13,
        lineHeight: 19,
        textAlign: 'center',
        paddingHorizontal: 16,
        marginBottom: 18,
    },
    capabilitiesSection: {
        width: '100%',
        marginTop: 14,
        gap: 10,
    },
    sectionHeading: {
        fontSize: 12.5,
        fontWeight: '800',
        letterSpacing: 0.5,
        textTransform: 'uppercase',
        marginBottom: 2,
    },
    capabilitiesGrid: {
        gap: 8,
    },
    capabilityCard: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        gap: 12,
    },
    capIconBox: {
        width: 34,
        height: 34,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    capabilityTitle: {
        fontSize: 13.5,
        fontWeight: '700',
        marginBottom: 2,
    },
    capabilityDesc: {
        fontSize: 12,
        lineHeight: 16,
    },
    examplePromptsSection: {
        width: '100%',
        marginTop: 18,
        gap: 10,
    },
    examplePromptsGrid: {
        gap: 8,
    },
    examplePromptCard: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderRadius: 12,
        borderWidth: 1,
        gap: 10,
    },
    examplePromptText: {
        flex: 1,
        fontSize: 13,
        fontWeight: '600',
    },
    messageRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
    },
    userMessageRow: {
        justifyContent: 'flex-end',
    },
    aiMessageRow: {
        justifyContent: 'flex-start',
    },
    aiAvatar: {
        width: 28,
        height: 28,
        borderRadius: 9,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 2,
    },
    messageBubble: {
        maxWidth: SCREEN_WIDTH * 0.84,
        borderRadius: 18,
        padding: 14,
    },
    userBubble: {
        borderBottomRightRadius: 4,
    },
    aiBubble: {
        borderTopLeftRadius: 4,
        borderWidth: 1,
    },
    faqBadgeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        gap: 5,
        marginBottom: 8,
        alignSelf: 'flex-start',
    },
    faqBadgeText: {
        fontSize: 11,
        fontWeight: '800',
        textTransform: 'uppercase',
        letterSpacing: 0.3,
    },
    formattedLine: {
        fontSize: 13.5,
        lineHeight: 20,
        fontWeight: '500',
    },
    messageText: {
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '600',
    },
    thinkingTitle: {
        fontSize: 13,
        fontWeight: '700',
    },
    thinkingSubtitle: {
        fontSize: 11.5,
        fontStyle: 'italic',
    },
    statsCard: {
        marginTop: 10,
        padding: 10,
        borderRadius: 12,
    },
    statsLabel: {
        fontSize: 11,
        fontWeight: '700',
        textTransform: 'uppercase',
    },
    statsValue: {
        fontSize: 18,
        fontWeight: '900',
        marginTop: 2,
    },
    transactionsList: {
        marginTop: 12,
        gap: 6,
    },
    transactionsHeader: {
        fontSize: 10.5,
        fontWeight: '800',
        letterSpacing: 0.5,
        marginBottom: 4,
    },
    transactionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 8,
        borderRadius: 10,
        borderWidth: 1,
        gap: 8,
    },
    txInfo: {
        flex: 1,
    },
    txTitle: {
        fontSize: 12.5,
        fontWeight: '700',
    },
    txDate: {
        fontSize: 10.5,
        marginTop: 1,
    },
    txAmount: {
        fontSize: 13,
        fontWeight: '800',
    },
    metaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginTop: 8,
    },
    metaText: {
        fontSize: 10.5,
        fontWeight: '600',
    },
    inputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingTop: 10,
        borderTopWidth: 1,
        gap: 10,
    },
    inputWrapper: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        height: 44,
        borderRadius: 22,
        borderWidth: 1,
    },
    textInput: {
        flex: 1,
        fontSize: 14,
        fontWeight: '600',
        paddingVertical: Platform.OS === 'ios' ? 0 : 4,
        paddingHorizontal: 4,
        textAlignVertical: 'center',
        includeFontPadding: false,
    },
    sendButton: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerModelBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 9,
        paddingVertical: 6,
        borderRadius: 12,
        borderWidth: 1.5,
    },
    headerModelText: {
        fontSize: 11.5,
        fontWeight: '800',
    },
    gemmaPromptCard: {
        marginTop: 12,
        borderRadius: 14,
        borderWidth: 1.5,
        padding: 12,
    },
    gemmaPromptHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        marginBottom: 10,
    },
    gemmaIconBox: {
        width: 32,
        height: 32,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    gemmaPromptTitle: {
        fontSize: 13,
        fontWeight: '800',
    },
    gemmaPromptSubtitle: {
        fontSize: 11,
        marginTop: 1,
    },
    gemmaActivePill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
        borderWidth: 1,
    },
    gemmaActiveText: {
        fontSize: 10,
        fontWeight: '800',
        letterSpacing: 0.3,
    },
    gemmaDownloadCta: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 12,
        backgroundColor: '#8b5cf6',
        gap: 6,
        marginBottom: 8,
    },
    gemmaDownloadCtaText: {
        color: '#ffffff',
        fontSize: 12.5,
        fontWeight: '800',
    },
    rewriteSection: {
        marginTop: 6,
        paddingTop: 8,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: '#cbd5e1',
    },
    rewriteSectionHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        marginBottom: 6,
    },
    rewriteSectionTitle: {
        fontSize: 12,
        fontWeight: '800',
    },
    rewriteChipsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
    },
    rewriteChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 9,
        paddingVertical: 5,
        borderRadius: 8,
        borderWidth: 1,
    },
    rewriteChipText: {
        fontSize: 11.5,
        fontWeight: '600',
    },
    // AI Draft Transaction Card
    draftCard: {
        marginTop: 10,
        marginBottom: 6,
        padding: 12,
        borderRadius: 14,
        borderWidth: 1.5,
    },
    draftHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 10,
    },
    draftBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
        gap: 4,
    },
    draftBadgeText: {
        fontSize: 11,
        fontWeight: '800',
    },
    draftDateText: {
        fontSize: 11,
        fontWeight: '600',
    },
    draftContentRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 12,
    },
    draftTxTitle: {
        fontSize: 14.5,
        fontWeight: '700',
    },
    draftMetaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 3,
        gap: 4,
    },
    draftCategoryPill: {
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 6,
    },
    draftCategoryText: {
        fontSize: 10.5,
        fontWeight: '700',
    },
    draftAccountText: {
        fontSize: 11,
        fontWeight: '600',
    },
    draftAmountText: {
        fontSize: 16,
        fontWeight: '800',
        marginLeft: 8,
    },
    draftActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 4,
    },
    discardBtn: {
        paddingVertical: 9,
        paddingHorizontal: 14,
        borderRadius: 10,
        borderWidth: 1,
        alignItems: 'center',
        justifyContent: 'center',
    },
    discardBtnText: {
        fontSize: 12.5,
        fontWeight: '600',
    },
    confirmBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 9,
        paddingHorizontal: 14,
        borderRadius: 10,
    },
    confirmBtnText: {
        color: '#ffffff',
        fontSize: 12.5,
        fontWeight: '800',
    },
    confirmedPill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderRadius: 10,
        gap: 6,
    },
    confirmedText: {
        fontSize: 12,
        fontWeight: '700',
    },

    // AI Transaction Management Card
    aiManageCard: {
        marginTop: 10,
        marginBottom: 6,
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
    },
    aiManageHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 10,
    },
    aiManageHeaderTitle: {
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 0.3,
    },
    aiManageRow: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 10,
        borderRadius: 10,
        borderWidth: 1,
        marginBottom: 6,
    },
    deleteAiBtn: {
        padding: 6,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    deleteAllAiBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 10,
        marginTop: 4,
    },
    deleteAllAiBtnText: {
        fontSize: 12,
        fontWeight: '700',
    },
    aiLedgerBadge: {
        paddingHorizontal: 5,
        paddingVertical: 1.5,
        borderRadius: 6,
    },
    aiLedgerBadgeText: {
        fontSize: 10,
        fontWeight: '800',
    },
});
