// src/screens/AiChatScreen.tsx
import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
    View, Text, StyleSheet, TouchableOpacity, TextInput,
    ScrollView, ActivityIndicator, KeyboardAvoidingView,
    Platform, Dimensions, Alert, Keyboard, ToastAndroid,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { AiLogo } from '../components/AiLogo';
import { GemmaModelModal } from '../components/GemmaModelModal';
import {
    AiModelSpec,
    getActiveModelSpec,
    subscribeAiModels,
    runTwoTurnAiQuery,
    initAiModelService,
    cancelAiModelUnload,
    scheduleAiModelUnload,
} from '../services/AiModelService';
import {
    loadStoredTimezone,
    getTimezoneShortCode,
    getCachedTimezone,
} from '../utils/dateUtils';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface ChatMessage {
    id: string;
    sender: 'user' | 'ai';
    text: string;
    timestamp: number;
    isStreaming?: boolean;
    statusText?: string;
    sqlQuery?: string;
    rowCount?: number;
    sqlError?: string;
}

// Development flag: Display full executed SQLite queries and row counts in chat bubbles
// Set to false when generating preview/release builds
const SHOW_DEV_SQL_QUERIES = false;

// ─────────────────────────────────────────────────────────────────────────────
// RICH FORMATTED TEXT COMPONENT
// ─────────────────────────────────────────────────────────────────────────────
const FormattedAiText = React.memo(({ text, color, isDark }: { text: string; color: string; isDark: boolean }) => {
    if (!text) return null;
    const lines = text.split('\n');

    return (
        <View style={{ gap: 4 }}>
            {lines.map((line, lIdx) => {
                const trimmed = line.trim();
                if (!trimmed) {
                    return <View key={lIdx} style={{ height: 4 }} />;
                }

                const isHeader = trimmed.startsWith('#') || trimmed.startsWith('**') && trimmed.endsWith('**');
                const isBullet = trimmed.startsWith('•') || trimmed.startsWith('- ') || trimmed.startsWith('* ');

                const parts = line.split(/(\*\*[^*]+\*\*)/g);

                return (
                    <Text
                        key={lIdx}
                        style={[
                            styles.formattedLine,
                            { color },
                            isHeader && { fontWeight: '800', fontSize: 14.5, marginTop: 4, marginBottom: 2, color: isDark ? '#c084fc' : '#7c3aed' },
                            isBullet && { paddingLeft: 6, fontSize: 13.5 },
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
    const { currencySymbol } = useCurrency();

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [inputText, setInputText] = useState('');
    const [chatInputKey, setChatInputKey] = useState(0);
    const [isLoading, setIsLoading] = useState(false);
    const [isGemmaModalVisible, setIsGemmaModalVisible] = useState(false);
    const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
    const [androidKeyboardHeight, setAndroidKeyboardHeight] = useState(0);
    const [activeModel, setActiveModel] = useState<AiModelSpec>(getActiveModelSpec());
    const [userTz, setUserTz] = useState<string>(getCachedTimezone());

    const inputRef = useRef<TextInput>(null);
    const scrollViewRef = useRef<ScrollView>(null);

    useEffect(() => {
        loadStoredTimezone().then(setUserTz);
    }, []);

    useEffect(() => {
        const showListener = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
        const hideListener = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

        const showSub = Keyboard.addListener(showListener, (e) => {
            setIsKeyboardVisible(true);
            if (Platform.OS === 'android' && e?.endCoordinates?.height) {
                setAndroidKeyboardHeight(e.endCoordinates.height);
            }
            setTimeout(() => {
                scrollViewRef.current?.scrollToEnd({ animated: true });
            }, 100);
        });
        const hideSub = Keyboard.addListener(hideListener, () => {
            setIsKeyboardVisible(false);
            if (Platform.OS === 'android') {
                setAndroidKeyboardHeight(0);
            }
        });
        return () => {
            showSub.remove();
            hideSub.remove();
        };
    }, []);

    useEffect(() => {
        cancelAiModelUnload();
        initAiModelService();
        const unsubscribe = subscribeAiModels((_models, currentActive) => {
            setActiveModel(currentActive);
        });
        return () => {
            unsubscribe();
            scheduleAiModelUnload(30000); // Free 1.2 - 2.8 GB RAM 30s after exiting AI chat
        };
    }, []);

    const handleRunQuery = useCallback(async (queryText: string) => {
        const cleanQuery = queryText.trim();
        if (!cleanQuery) return;

        const userMsg: ChatMessage = {
            id: `user-${Date.now()}`,
            sender: 'user',
            text: cleanQuery,
            timestamp: Date.now(),
        };

        const aiMsgId = `ai-${Date.now()}`;
        const initialAiMsg: ChatMessage = {
            id: aiMsgId,
            sender: 'ai',
            text: '',
            timestamp: Date.now(),
            isStreaming: true,
            statusText: 'Analyzing question...',
        };

        setMessages((prev) => [...prev, userMsg, initialAiMsg]);
        setInputText('');
        setChatInputKey(k => k + 1);
        setIsLoading(true);

        try {
            let streamedText = '';
            const result = await runTwoTurnAiQuery(cleanQuery, {
                currencySymbol,
                timezone: userTz,
                onStatus: (status) => {
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === aiMsgId ? { ...m, statusText: status } : m
                        )
                    );
                },
                onToken: (token) => {
                    streamedText += token;
                    setMessages((prev) =>
                        prev.map((m) =>
                            m.id === aiMsgId
                                ? { ...m, text: streamedText, isStreaming: true, statusText: undefined }
                                : m
                        )
                    );
                    scrollViewRef.current?.scrollToEnd({ animated: true });
                },
            });

            setMessages((prev) =>
                prev.map((m) =>
                    m.id === aiMsgId
                        ? {
                              ...m,
                              text: result.answer,
                              isStreaming: false,
                              statusText: undefined,
                              sqlQuery: result.sqlQuery,
                              rowCount: result.rowCount,
                              sqlError: result.sqlError,
                          }
                        : m
                )
            );
        } catch (e: any) {
            const errorMsg: ChatMessage = {
                id: `ai-err-${Date.now()}`,
                sender: 'ai',
                text: `❌ ${e.message || 'Sorry, I encountered an issue running inference on the model.'}`,
                timestamp: Date.now(),
            };
            setMessages((prev) => [...prev.filter((m) => m.id !== aiMsgId), errorMsg]);
            Alert.alert(
                'AI Model Error',
                `${e?.message || 'Failed to initialize or run model.'}\n\nPlease check your downloaded models in the Model Manager.`,
                [
                    { text: 'Dismiss', style: 'cancel' },
                    { text: 'Model Manager', onPress: () => setIsGemmaModalVisible(true) },
                ]
            );
        } finally {
            setIsLoading(false);
            setTimeout(() => {
                scrollViewRef.current?.scrollToEnd({ animated: true });
            }, 100);
        }
    }, [currencySymbol, userTz]);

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
                        setChatInputKey(k => k + 1);
                    },
                },
            ]
        );
    };

    const handleCopyText = async (text: string) => {
        await Clipboard.setStringAsync(text);
        if (Platform.OS === 'android') {
            ToastAndroid.show('Copied to clipboard', ToastAndroid.SHORT);
        } else {
            Alert.alert('Copied', 'Response copied to clipboard.');
        }
    };

    return (
        <View style={[styles.container, { backgroundColor: colors.background }]}>
            {/* ── Top Header ── */}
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
                        <View style={[styles.onlineDot, { backgroundColor: activeModel.status === 'ready' ? '#10b981' : '#f59e0b' }]} />
                        <Text style={[styles.offlineStatusText, { color: colors.textSecondary }]} numberOfLines={1}>
                            {activeModel.status === 'ready' ? `${activeModel.name} • 100% Private` : '100% Private • Offline'}
                        </Text>
                    </View>
                </View>

                <View style={styles.headerRightActions}>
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
                        accessibilityLabel="AI Models Manager"
                    >
                        {activeModel.status === 'downloading' ? (
                            <ActivityIndicator size={11} color="#8b5cf6" style={{ marginRight: 4 }} />
                        ) : (
                            <MaterialCommunityIcons
                                name={activeModel.status === 'ready' ? 'check-decagram' : 'chip'}
                                size={13}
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
                                ? activeModel.name
                                : activeModel.status === 'downloading'
                                ? `${activeModel.progressPercent}%`
                                : activeModel.status === 'paused'
                                ? 'Paused'
                                : 'Install AI'}
                        </Text>
                    </TouchableOpacity>

                    {messages.length > 0 && (
                        <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={handleClearChat}
                            style={[styles.clearButton, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9' }]}
                            accessibilityLabel="Clear Chat"
                        >
                            <MaterialCommunityIcons name="delete-outline" size={19} color={colors.textSecondary} />
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            {/* ── Chat Messages & Empty Welcome View ── */}
            <KeyboardAvoidingView
                style={{ flex: 1 }}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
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
                        /* Welcome Hero & Active Model Card (Clean testing state, NO suggestion pills) */
                        <View style={styles.welcomeContainer}>
                            <View style={[styles.welcomeIconBox, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                                <AiLogo size={56} />
                            </View>
                            <Text style={[styles.welcomeTitle, { color: colors.text }]}>
                                CleverAI Engine
                            </Text>
                            <Text style={[styles.welcomeSubtitle, { color: colors.textSecondary }]}>
                                100% private financial intelligence running on-device with zero cloud latency or data sharing.
                            </Text>

                            {/* Active Model Status Card */}
                            <TouchableOpacity
                                activeOpacity={0.85}
                                onPress={() => setIsGemmaModalVisible(true)}
                                style={[
                                    styles.modelStatusCard,
                                    {
                                        backgroundColor: colors.surface,
                                        borderColor: isDark ? colors.border : '#e2e8f0',
                                    },
                                ]}
                            >
                                <View style={styles.modelStatusHeader}>
                                    <View style={[styles.modelIconBox, { backgroundColor: activeModel.badgeBg || '#e0f2fe' }]}>
                                        <MaterialCommunityIcons name="chip" size={18} color={activeModel.badgeColor || '#0284c7'} />
                                    </View>
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.modelNameText, { color: colors.text }]}>
                                            {activeModel.name}
                                        </Text>
                                        <Text style={[styles.modelParamText, { color: colors.textSecondary }]}>
                                            {activeModel.ramUsage} • {activeModel.deviceRequirement} • {getTimezoneShortCode(userTz)}
                                        </Text>
                                    </View>
                                    <View
                                        style={[
                                            styles.statusPill,
                                            activeModel.status === 'ready'
                                                ? { backgroundColor: isDark ? '#064e3b' : '#ecfdf5' }
                                                : { backgroundColor: isDark ? '#1e293b' : '#f1f5f9' },
                                        ]}
                                    >
                                        <Text
                                            style={[
                                                styles.statusPillText,
                                                { color: activeModel.status === 'ready' ? '#10b981' : colors.textSecondary },
                                            ]}
                                        >
                                            {activeModel.status === 'ready' ? 'READY' : 'DOWNLOAD REQUIRED'}
                                        </Text>
                                    </View>
                                </View>

                                <Text style={[styles.modelDescText, { color: colors.textSecondary }]}>
                                    {activeModel.description}
                                </Text>

                                <View style={styles.modelFooterHint}>
                                    <MaterialCommunityIcons name="cog-outline" size={14} color="#8b5cf6" />
                                    <Text style={[styles.modelHintText, { color: colors.textMuted }]}>
                                        Tap to manage, switch, or download models
                                    </Text>
                                    <MaterialCommunityIcons name="chevron-right" size={16} color={colors.textMuted} />
                                </View>
                            </TouchableOpacity>
                        </View>
                    ) : (
                        /* Message List */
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
                                    {msg.sender === 'ai' ? (
                                        <>
                                            {/* Executed SQL query inspection for development */}
                                            {SHOW_DEV_SQL_QUERIES && msg.sqlQuery ? (
                                                <View
                                                    style={[
                                                        styles.sqlBadge,
                                                        {
                                                            backgroundColor: isDark ? 'rgba(124, 58, 237, 0.12)' : 'rgba(124, 58, 237, 0.08)',
                                                            borderColor: msg.sqlError ? '#ef4444' : isDark ? 'rgba(167, 139, 250, 0.25)' : 'rgba(124, 58, 237, 0.2)',
                                                        },
                                                    ]}
                                                >
                                                    <View style={styles.sqlBadgeHeader}>
                                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                                                            <MaterialCommunityIcons
                                                                name="database-search"
                                                                size={13}
                                                                color={msg.sqlError ? '#ef4444' : isDark ? '#c084fc' : '#7c3aed'}
                                                            />
                                                            <Text
                                                                style={[
                                                                    styles.sqlBadgeTitle,
                                                                    { color: msg.sqlError ? '#ef4444' : isDark ? '#c084fc' : '#7c3aed' },
                                                                ]}
                                                            >
                                                                EXECUTED SQL (DEV)
                                                            </Text>
                                                        </View>
                                                        {typeof msg.rowCount === 'number' && (
                                                            <Text style={[styles.sqlBadgeRowCount, { color: colors.textMuted }]}>
                                                                {msg.rowCount} row{msg.rowCount === 1 ? '' : 's'}
                                                            </Text>
                                                        )}
                                                    </View>
                                                    <Text
                                                        style={[
                                                            styles.sqlBadgeText,
                                                            { color: isDark ? '#e9d5ff' : '#4c1d95' },
                                                        ]}
                                                        selectable
                                                    >
                                                        {msg.sqlQuery}
                                                    </Text>
                                                    {msg.sqlError && (
                                                        <Text style={styles.sqlBadgeErrorText}>
                                                            ⚠️ Error: {msg.sqlError}
                                                        </Text>
                                                    )}
                                                </View>
                                            ) : null}

                                            {msg.text ? (
                                                <>
                                                    <FormattedAiText
                                                        text={msg.text}
                                                        color={colors.text}
                                                        isDark={isDark}
                                                    />
                                                    {!msg.isStreaming && (
                                                        <View style={styles.aiBubbleFooter}>
                                                            <Text style={[styles.timestampText, { color: colors.textMuted }]}>
                                                                {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                                            </Text>
                                                            <TouchableOpacity
                                                                activeOpacity={0.7}
                                                                onPress={() => handleCopyText(msg.text)}
                                                                style={styles.copyBtn}
                                                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                                            >
                                                                <MaterialCommunityIcons name="content-copy" size={13} color={colors.textMuted} />
                                                                <Text style={[styles.copyBtnText, { color: colors.textMuted }]}>Copy</Text>
                                                            </TouchableOpacity>
                                                        </View>
                                                    )}
                                                </>
                                            ) : (
                                                <View style={styles.typingIndicatorRow}>
                                                    <ActivityIndicator size="small" color="#8b5cf6" />
                                                    <Text style={[styles.typingText, { color: colors.textSecondary }]}>
                                                        {msg.statusText || 'Generating response...'}
                                                    </Text>
                                                </View>
                                            )}
                                        </>
                                    ) : (
                                        <Text style={[styles.messageText, { color: '#ffffff' }]}>
                                            {msg.text}
                                        </Text>
                                    )}
                                </View>
                            </View>
                        ))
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
                        <MaterialCommunityIcons name="chat-outline" size={18} color="#8b5cf6" style={{ marginRight: 8 }} />
                        <TextInput
                            ref={inputRef}
                            key={`chat-input-${chatInputKey}`}
                            defaultValue={inputText}
                            onChangeText={setInputText}
                            placeholder="Ask about your expenses, totals, budgets..."
                            placeholderTextColor={colors.textMuted}
                            style={[styles.textInput, { color: colors.text }]}
                            returnKeyType="send"
                            onSubmitEditing={() => handleRunQuery(inputText)}
                            autoCapitalize="sentences"
                            autoCorrect={false}
                            spellCheck={false}
                        />
                        {inputText.length > 0 && (
                            <TouchableOpacity activeOpacity={0.7} onPress={() => { setInputText(''); setChatInputKey(k => k + 1); }} style={{ padding: 4 }}>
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
        paddingHorizontal: 12,
        paddingBottom: 10,
        borderBottomWidth: 1,
        gap: 8,
    },
    backButton: {
        width: 36,
        height: 36,
        borderRadius: 11,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    headerTitleWrap: {
        flex: 1,
        minWidth: 0,
        justifyContent: 'center',
        alignItems: 'flex-start',
        marginLeft: 2,
    },
    headerTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    headerAiIconBox: {
        width: 24,
        height: 24,
        borderRadius: 7,
        alignItems: 'center',
        justifyContent: 'center',
    },
    headerTitle: {
        fontSize: 16.5,
        fontWeight: '800',
        letterSpacing: -0.2,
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
    headerRightActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        flexShrink: 0,
    },
    clearButton: {
        width: 34,
        height: 34,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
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
    modelStatusCard: {
        width: '100%',
        padding: 14,
        borderRadius: 16,
        borderWidth: 1,
        gap: 10,
    },
    modelStatusHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    modelIconBox: {
        width: 36,
        height: 36,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    modelNameText: {
        fontSize: 14.5,
        fontWeight: '800',
    },
    modelParamText: {
        fontSize: 11.5,
        fontWeight: '600',
        marginTop: 1,
    },
    statusPill: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
    },
    statusPillText: {
        fontSize: 10.5,
        fontWeight: '800',
        letterSpacing: 0.3,
    },
    modelDescText: {
        fontSize: 12.5,
        lineHeight: 17,
    },
    modelFooterHint: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 2,
    },
    modelHintText: {
        flex: 1,
        fontSize: 11.5,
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
    sqlBadge: {
        borderRadius: 8,
        borderWidth: 1,
        marginBottom: 8,
        paddingHorizontal: 9,
        paddingVertical: 7,
    },
    sqlBadgeHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 4,
    },
    sqlBadgeTitle: {
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 0.5,
    },
    sqlBadgeRowCount: {
        fontSize: 10,
        fontWeight: '600',
    },
    sqlBadgeText: {
        fontSize: 11,
        lineHeight: 16,
        fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    },
    sqlBadgeErrorText: {
        fontSize: 11,
        color: '#ef4444',
        marginTop: 4,
        fontWeight: '600',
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
    typingIndicatorRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingVertical: 4,
    },
    typingText: {
        fontSize: 12.5,
        fontStyle: 'italic',
    },
    aiBubbleFooter: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 8,
        paddingTop: 6,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(150, 150, 150, 0.15)',
    },
    timestampText: {
        fontSize: 10.5,
        fontWeight: '600',
    },
    copyBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 6,
        paddingVertical: 2,
    },
    copyBtnText: {
        fontSize: 10.5,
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
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 10,
        borderWidth: 1.2,
    },
    headerModelText: {
        fontSize: 11,
        fontWeight: '800',
    },
});
