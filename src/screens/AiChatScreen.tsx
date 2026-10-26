// src/screens/AiChatScreen.tsx
import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput,
    ScrollView, ActivityIndicator, KeyboardAvoidingView,
    Platform, StatusBar, Dimensions,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { formatTxDate } from '../utils/dateUtils';
import CategoryIcon from '../components/CategoryIcon';
import { AppIcon3D } from '../components/AppIcon3D';
import {
    executeCleverQuery,
    CleverQueryResult,
    TransactionWithMeta,
} from '../services/CleverQueryService';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

const SAMPLE_PROMPTS = [
    { icon: 'fire', label: 'Highest expense past 3 days', query: 'highest expense in past 3 days' },
    { icon: 'content-cut', label: 'When was my last haircut?', query: 'when did i go for haircut' },
    { icon: 'silverware-fork-knife', label: 'Food spending this month', query: 'how much did i spend on food this month' },
    { icon: 'gas-station', label: 'When did I fill petrol?', query: 'when was my last petrol expense' },
    { icon: 'cash-multiple', label: 'Last salary credited', query: 'when was my last salary credited' },
    { icon: 'arrow-down-bold-circle-outline', label: 'Lowest expense this week', query: 'lowest expense this week' },
    { icon: 'cart-outline', label: 'Groceries this month', query: 'how much did i spend on groceries this month' },
];

interface ChatMessage {
    id: string;
    sender: 'user' | 'ai';
    text: string;
    timestamp: number;
    result?: CleverQueryResult;
}

export default function AiChatScreen({ navigation, route }: any) {
    const insets = useSafeAreaInsets();
    const { colors, isDark } = useAppTheme();
    const { currencySymbol, formatAmount } = useCurrency();
    const { t } = useLanguage();

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [inputText, setInputText] = useState('');
    const [isLoading, setIsLoading] = useState(false);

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
        setIsLoading(true);

        try {
            const result = await executeCleverQuery(cleanQuery, currencySymbol);
            const aiMsg: ChatMessage = {
                id: `ai-${Date.now()}`,
                sender: 'ai',
                text: result.answerText,
                timestamp: Date.now(),
                result,
            };
            setMessages((prev) => [...prev, aiMsg]);
        } catch (e: any) {
            const errorMsg: ChatMessage = {
                id: `ai-err-${Date.now()}`,
                sender: 'ai',
                text: 'Sorry, I encountered an issue analyzing your financial data. Please try again.',
                timestamp: Date.now(),
            };
            setMessages((prev) => [...prev, errorMsg]);
        } finally {
            setIsLoading(false);
            setTimeout(() => {
                scrollViewRef.current?.scrollToEnd({ animated: true });
            }, 100);
        }
    }, [currencySymbol]);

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
        setMessages([]);
        setInputText('');
    };

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            <StatusBar
                barStyle={isDark ? 'light-content' : 'dark-content'}
                backgroundColor={colors.surface}
            />

            {/* Top Bar */}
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
                    style={styles.backButton}
                    accessibilityLabel="Go Back"
                >
                    <MaterialCommunityIcons name="arrow-left" size={24} color={colors.text} />
                </TouchableOpacity>

                <View style={styles.headerTitleWrap}>
                    <View style={styles.headerTitleRow}>
                        <View style={styles.headerAiIconBox}>
                            <MaterialCommunityIcons name="auto-fix" size={16} color="#8b5cf6" />
                        </View>
                        <Text style={[styles.headerTitle, { color: colors.text }]}>
                            Clever AI
                        </Text>
                    </View>
                    <View style={styles.offlineStatusRow}>
                        <View style={styles.onlineDot} />
                        <Text style={[styles.offlineStatusText, { color: colors.textSecondary }]}>
                            100% Offline • Private
                        </Text>
                    </View>
                </View>

                {messages.length > 0 ? (
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={handleClearChat}
                        style={styles.clearButton}
                        accessibilityLabel="Clear Chat"
                    >
                        <MaterialCommunityIcons name="trash-can-outline" size={22} color={colors.textSecondary} />
                    </TouchableOpacity>
                ) : (
                    <View style={{ width: 40 }} />
                )}
            </View>

            {/* Conversation Area */}
            <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                keyboardVerticalOffset={Platform.OS === 'ios' ? 88 : 0}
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
                        /* Welcome Hero & Prompt Suggestions */
                        <View style={styles.welcomeContainer}>
                            <View style={[styles.welcomeIconBox, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                                <AppIcon3D name="sparkles" size={54} shape="squircle" />
                            </View>
                            <Text style={[styles.welcomeTitle, { color: colors.text }]}>
                                What would you like to know?
                            </Text>
                            <Text style={[styles.welcomeSubtitle, { color: colors.textSecondary }]}>
                                Ask anything about your expenses, bills, or dates. Fully offline and instant — your data never leaves your device.
                            </Text>

                            <View style={styles.suggestionsContainer}>
                                <Text style={[styles.suggestionsLabel, { color: colors.textSecondary }]}>
                                    SUGGESTED QUESTIONS
                                </Text>
                                <View style={styles.promptList}>
                                    {SAMPLE_PROMPTS.map((item, idx) => (
                                        <TouchableOpacity
                                            key={idx}
                                            activeOpacity={0.7}
                                            onPress={() => handleRunQuery(item.query)}
                                            style={[
                                                styles.promptCard,
                                                {
                                                    backgroundColor: colors.surface,
                                                    borderColor: isDark ? colors.border : '#e2e8f0',
                                                },
                                            ]}
                                        >
                                            <View style={[styles.promptIconBox, { backgroundColor: isDark ? '#1e1c2e' : '#f5f3ff' }]}>
                                                <MaterialCommunityIcons name={item.icon as any} size={16} color="#8b5cf6" />
                                            </View>
                                            <Text style={[styles.promptText, { color: colors.text }]}>
                                                {item.label}
                                            </Text>
                                            <MaterialCommunityIcons name="arrow-top-right" size={16} color={colors.textMuted} />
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
                                    <View style={styles.aiAvatar}>
                                        <MaterialCommunityIcons name="auto-fix" size={16} color="#8b5cf6" />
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
                                    <Text
                                        style={[
                                            styles.messageText,
                                            { color: msg.sender === 'user' ? '#ffffff' : colors.text },
                                        ]}
                                    >
                                        {msg.text}
                                    </Text>

                                    {/* Stats & Total Amount Badge */}
                                    {msg.result?.stats?.totalAmount !== undefined && (
                                        <View style={[styles.statsCard, { backgroundColor: isDark ? '#1e1b4b' : '#ede9fe' }]}>
                                            <Text style={[styles.statsLabel, { color: isDark ? '#c7d2fe' : '#6d28d9' }]}>
                                                Total Calculation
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
                                            <MaterialCommunityIcons name="lightning-bolt" size={11} color="#10b981" />
                                            <Text style={[styles.metaText, { color: colors.textMuted }]}>
                                                {msg.result.executionTimeMs}ms • Offline local SQLite
                                            </Text>
                                        </View>
                                    )}

                                    {/* Suggested Follow-Ups */}
                                    {msg.result?.suggestedFollowUps && msg.result.suggestedFollowUps.length > 0 && (
                                        <View style={styles.followUpsRow}>
                                            {msg.result.suggestedFollowUps.map((prompt, idx) => (
                                                <TouchableOpacity
                                                    key={idx}
                                                    activeOpacity={0.7}
                                                    onPress={() => handleRunQuery(prompt)}
                                                    style={[styles.followUpChip, { backgroundColor: isDark ? '#1e1b4b' : '#f5f3ff', borderColor: isDark ? '#3730a3' : '#ddd6fe' }]}
                                                >
                                                    <Text style={[styles.followUpText, { color: isDark ? '#c7d2fe' : '#6d28d9' }]}>
                                                        {prompt}
                                                    </Text>
                                                </TouchableOpacity>
                                            ))}
                                        </View>
                                    )}
                                </View>
                            </View>
                        ))
                    )}

                    {isLoading && (
                        <View style={[styles.messageRow, styles.aiMessageRow]}>
                            <View style={styles.aiAvatar}>
                                <MaterialCommunityIcons name="auto-fix" size={16} color="#8b5cf6" />
                            </View>
                            <View style={[styles.messageBubble, styles.aiBubble, { backgroundColor: colors.surface, borderColor: isDark ? colors.border : '#e2e8f0', flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
                                <ActivityIndicator size="small" color="#8b5cf6" />
                                <Text style={[styles.messageText, { color: colors.textSecondary }]}>
                                    Analyzing expenses offline...
                                </Text>
                            </View>
                        </View>
                    )}
                </ScrollView>

                {/* Bottom Input Bar */}
                <View
                    style={[
                        styles.inputContainer,
                        {
                            backgroundColor: colors.surface,
                            borderTopColor: isDark ? colors.border : '#e2e8f0',
                            paddingBottom: Math.max(insets.bottom, 12),
                        },
                    ]}
                >
                    <View style={[styles.inputWrapper, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9', borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                        <MaterialCommunityIcons name="magnify" size={20} color={colors.textSecondary} style={{ marginRight: 8 }} />
                        <TextInput
                            ref={inputRef}
                            value={inputText}
                            onChangeText={setInputText}
                            placeholder="Ask: Highest in 3 days, last haircut..."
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
        paddingHorizontal: 16,
        paddingBottom: 12,
        borderBottomWidth: 1,
    },
    backButton: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitleWrap: {
        flex: 1,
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
        backgroundColor: '#f5f3ff',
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
        width: 40,
        height: 40,
        borderRadius: 20,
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
        paddingVertical: 12,
    },
    welcomeIconBox: {
        width: 80,
        height: 80,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    welcomeTitle: {
        fontSize: 20,
        fontWeight: '900',
        textAlign: 'center',
        marginBottom: 8,
    },
    welcomeSubtitle: {
        fontSize: 13,
        lineHeight: 19,
        textAlign: 'center',
        paddingHorizontal: 20,
        marginBottom: 24,
    },
    suggestionsContainer: {
        width: '100%',
    },
    suggestionsLabel: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.8,
        marginBottom: 10,
        paddingHorizontal: 4,
    },
    promptList: {
        gap: 8,
    },
    promptCard: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        gap: 10,
    },
    promptIconBox: {
        width: 30,
        height: 30,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
    promptText: {
        flex: 1,
        fontSize: 13,
        fontWeight: '700',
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
        backgroundColor: '#ede9fe',
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 2,
    },
    messageBubble: {
        maxWidth: SCREEN_WIDTH * 0.82,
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
    messageText: {
        fontSize: 14,
        lineHeight: 20,
        fontWeight: '600',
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
    followUpsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        marginTop: 10,
    },
    followUpChip: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 12,
        borderWidth: 1,
    },
    followUpText: {
        fontSize: 11,
        fontWeight: '700',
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
        fontSize: 13.5,
        fontWeight: '600',
        paddingVertical: 0,
    },
    sendButton: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
    },
});

