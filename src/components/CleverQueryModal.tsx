// src/components/CleverQueryModal.tsx
import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
    View, StyleSheet, Modal, TouchableOpacity, TextInput,
    ScrollView, ActivityIndicator, KeyboardAvoidingView,
    Platform, StatusBar, Dimensions,
} from 'react-native';
import { Text, IconButton } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { formatTxDate } from '../utils/dateUtils';
import CategoryIcon from './CategoryIcon';
import {
    executeCleverQuery,
    CleverQueryResult,
    TransactionWithMeta,
} from '../services/CleverQueryService';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

const SAMPLE_PROMPTS = [
    { icon: 'fire', label: 'Highest expense past 3 days', query: 'highest expense in past 3 days' },
    { icon: 'content-cut', label: 'When was my last haircut?', query: 'when did i go for haircut' },
    { icon: 'silverware-fork-knife', label: 'Food spending this month', query: 'how much did i spend on food this month' },
    { icon: 'gas-station', label: 'When did I fill petrol?', query: 'when was my last petrol expense' },
    { icon: 'cash-multiple', label: 'Last salary credited', query: 'when was my last salary credited' },
    { icon: 'arrow-down-bold-circle-outline', label: 'Lowest expense this week', query: 'lowest expense this week' },
    { icon: 'cart-outline', label: 'Groceries this month', query: 'how much did i spend on groceries this month' },
];

interface CleverQueryModalProps {
    visible: boolean;
    onClose: () => void;
    onSelectTransaction?: (tx: TransactionWithMeta) => void;
    initialQuery?: string;
}

export const CleverQueryModal: React.FC<CleverQueryModalProps> = ({
    visible,
    onClose,
    onSelectTransaction,
    initialQuery,
}) => {
    const { colors, isDark } = useAppTheme();
    const { currencySymbol, formatAmount } = useCurrency();

    const [queryText, setQueryText] = useState('');
    const [loading, setLoading] = useState(false);
    const [result, setResult] = useState<CleverQueryResult | null>(null);
    const [prevVisible, setPrevVisible] = useState(visible);

    if (prevVisible !== visible) {
        setPrevVisible(visible);
        if (!visible) {
            setQueryText('');
            setResult(null);
            setLoading(false);
        }
    }

    const inputRef = useRef<TextInput>(null);

    const handleRunQuery = useCallback(async (queryToRun?: string) => {
        const q = (queryToRun !== undefined ? queryToRun : queryText).trim();
        if (!q) return;

        setQueryText(q);
        setLoading(true);

        try {
            const res = await executeCleverQuery(q, currencySymbol);
            setResult(res);
        } catch (e) {
            console.warn('Query failed:', e);
        } finally {
            setLoading(false);
        }
    }, [queryText, currencySymbol]);

    useEffect(() => {
        if (visible) {
            if (initialQuery && initialQuery.trim()) {
                const queryTimer = setTimeout(() => {
                    handleRunQuery(initialQuery.trim());
                }, 50);
                return () => clearTimeout(queryTimer);
            } else {
                const timer = setTimeout(() => {
                    inputRef.current?.focus();
                }, 250);
                return () => clearTimeout(timer);
            }
        }
    }, [visible, initialQuery, handleRunQuery]);

    const handleClear = () => {
        setQueryText('');
        setResult(null);
        inputRef.current?.focus();
    };

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent
            onRequestClose={onClose}
        >
            <View style={styles.modalOverlay}>
                <StatusBar backgroundColor="rgba(0,0,0,0.7)" barStyle="light-content" />
                <KeyboardAvoidingView
                    behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                    style={styles.keyboardAvoid}
                >
                    <View style={[styles.bottomSheet, { backgroundColor: isDark ? '#18181f' : '#ffffff' }]}>
                        {/* Drag Handle & Header */}
                        <View style={styles.handleBar} />

                        <View style={styles.headerRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                                <View style={[styles.sparkleIconBox, { backgroundColor: isDark ? '#2e1065' : '#ede9fe' }]}>
                                    <MaterialCommunityIcons name="auto-fix" size={20} color="#8b5cf6" />
                                </View>
                                <View>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                        <Text style={[styles.modalTitle, { color: colors.text }]}>
                                            Ask CleverCash
                                        </Text>
                                        <View style={styles.offlineBadge}>
                                            <MaterialCommunityIcons name="shield-check-outline" size={11} color="#10b981" />
                                            <Text style={styles.offlineBadgeText}>100% Offline</Text>
                                        </View>
                                    </View>
                                    <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
                                        Instant local financial intelligence
                                    </Text>
                                </View>
                            </View>

                            <IconButton
                                icon="close"
                                size={22}
                                iconColor={colors.textSecondary}
                                onPress={onClose}
                            />
                        </View>

                        {/* Search Input Bar */}
                        <View style={[styles.searchBarContainer, { backgroundColor: isDark ? '#23232e' : '#f1f5f9', borderColor: isDark ? '#38384a' : '#e2e8f0' }]}>
                            <MaterialCommunityIcons name="magnify" size={20} color={colors.textSecondary} />
                            <TextInput
                                ref={inputRef}
                                style={[styles.searchInput, { color: colors.text }]}
                                placeholder="Ask e.g. 'Highest expense in past 3 days'..."
                                placeholderTextColor={colors.textSecondary}
                                value={queryText}
                                onChangeText={setQueryText}
                                onSubmitEditing={() => handleRunQuery()}
                                returnKeyType="search"
                            />
                            {loading ? (
                                <ActivityIndicator size="small" color={colors.primary} />
                            ) : queryText.length > 0 ? (
                                <TouchableOpacity onPress={handleClear} style={{ padding: 4 }}>
                                    <MaterialCommunityIcons name="close-circle" size={18} color={colors.textSecondary} />
                                </TouchableOpacity>
                            ) : null}

                            <TouchableOpacity
                                onPress={() => handleRunQuery()}
                                style={[styles.sendBtn, { backgroundColor: colors.primary }]}
                                activeOpacity={0.8}
                            >
                                <MaterialCommunityIcons name="arrow-right" size={18} color="#ffffff" />
                            </TouchableOpacity>
                        </View>

                        {/* Sample Prompt Pills */}
                        <View style={{ marginTop: 10, marginBottom: 12 }}>
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={{ paddingHorizontal: 16, gap: 8 }}
                            >
                                {SAMPLE_PROMPTS.map((item, idx) => (
                                    <TouchableOpacity
                                        key={idx}
                                        onPress={() => handleRunQuery(item.query)}
                                        style={[
                                            styles.promptChip,
                                            {
                                                backgroundColor: isDark ? '#272733' : '#f8fafc',
                                                borderColor: isDark ? '#3d3d52' : '#e2e8f0',
                                            }
                                        ]}
                                        activeOpacity={0.7}
                                    >
                                        <MaterialCommunityIcons name={item.icon as any} size={13} color="#8b5cf6" />
                                        <Text style={[styles.promptChipText, { color: colors.text }]}>
                                            {item.label}
                                        </Text>
                                    </TouchableOpacity>
                                ))}
                            </ScrollView>
                        </View>

                        {/* Content Area: Result or Suggestions */}
                        <ScrollView
                            style={{ flex: 1 }}
                            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                        >
                            {loading ? (
                                <View style={styles.loadingBox}>
                                    <ActivityIndicator size="large" color="#8b5cf6" />
                                    <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
                                        Analyzing your transactions locally...
                                    </Text>
                                </View>
                            ) : result ? (
                                <View style={{ gap: 14 }}>
                                    {/* Answer Card */}
                                    <View style={[styles.answerCard, { backgroundColor: isDark ? '#1f1e29' : '#f5f3ff', borderColor: isDark ? '#3b3857' : '#ddd6fe' }]}>
                                        {/* Tier & Speed Badge */}
                                        <View style={styles.tierBadgeRow}>
                                            <View style={[styles.tierPill, { backgroundColor: result.tier === 'TIER_2_SEMANTIC' ? '#4c1d95' : '#064e3b' }]}>
                                                <MaterialCommunityIcons
                                                    name={result.tier === 'TIER_2_SEMANTIC' ? 'target' : 'lightning-bolt'}
                                                    size={12}
                                                    color={result.tier === 'TIER_2_SEMANTIC' ? '#c4b5fd' : '#6ee7b7'}
                                                />
                                                <Text style={[styles.tierPillText, { color: result.tier === 'TIER_2_SEMANTIC' ? '#c4b5fd' : '#6ee7b7' }]}>
                                                    {result.tier === 'TIER_2_SEMANTIC' ? 'Tier 2: Semantic Match' : 'Tier 1: Local SQLite'}
                                                </Text>
                                            </View>

                                            <Text style={[styles.execTimeText, { color: colors.textSecondary }]}>
                                                ⚡ {result.executionTimeMs} ms
                                            </Text>
                                        </View>

                                        {/* Natural Language Answer Text */}
                                        <Text style={[styles.answerText, { color: isDark ? '#f5f3ff' : '#1e1b4b' }]}>
                                            {result.answerText}
                                        </Text>

                                        {/* Stats Row if available */}
                                        {result.stats && (result.stats.totalAmount !== undefined || result.stats.count !== undefined) ? (
                                            <View style={styles.statsRow}>
                                                {result.stats.totalAmount !== undefined ? (
                                                    <View style={[styles.statItem, { backgroundColor: isDark ? '#272538' : '#ffffff' }]}>
                                                        <Text style={styles.statLabel}>TOTAL</Text>
                                                        <Text style={[styles.statValue, { color: colors.text }]}>
                                                            {formatAmount(result.stats.totalAmount)}
                                                        </Text>
                                                    </View>
                                                ) : null}

                                                {result.stats.count !== undefined ? (
                                                    <View style={[styles.statItem, { backgroundColor: isDark ? '#272538' : '#ffffff' }]}>
                                                        <Text style={styles.statLabel}>COUNT</Text>
                                                        <Text style={[styles.statValue, { color: colors.text }]}>
                                                            {result.stats.count} txs
                                                        </Text>
                                                    </View>
                                                ) : null}

                                                {result.stats.averageAmount ? (
                                                    <View style={[styles.statItem, { backgroundColor: isDark ? '#272538' : '#ffffff' }]}>
                                                        <Text style={styles.statLabel}>AVG</Text>
                                                        <Text style={[styles.statValue, { color: colors.text }]}>
                                                            {formatAmount(result.stats.averageAmount)}
                                                        </Text>
                                                    </View>
                                                ) : null}
                                            </View>
                                        ) : null}
                                    </View>

                                    {/* Transactions List */}
                                    {result.transactions.length > 0 ? (
                                        <View>
                                            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>
                                                MATCHING TRANSACTIONS ({result.transactions.length})
                                            </Text>

                                            <View style={{ gap: 8, marginTop: 8 }}>
                                                {result.transactions.map((tx) => (
                                                    <TouchableOpacity
                                                        key={tx.id}
                                                        style={[
                                                            styles.txCard,
                                                            {
                                                                backgroundColor: isDark ? '#22222d' : '#ffffff',
                                                                borderColor: isDark ? '#333342' : '#e2e8f0',
                                                            }
                                                        ]}
                                                        activeOpacity={0.8}
                                                        onPress={() => {
                                                            onClose();
                                                            onSelectTransaction?.(tx);
                                                        }}
                                                    >
                                                        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, gap: 10 }}>
                                                            <View style={[styles.catIconWrap, { backgroundColor: (tx.category_color || colors.primary) + (isDark ? '30' : '18') }]}>
                                                                <CategoryIcon
                                                                    icon={tx.category_icon || 'cash'}
                                                                    size={18}
                                                                    color={tx.category_color || colors.primary}
                                                                />
                                                            </View>
                                                            <View style={{ flex: 1 }}>
                                                                <Text style={[styles.txTitle, { color: colors.text }]} numberOfLines={1}>
                                                                    {tx.title}
                                                                </Text>
                                                                <Text style={styles.txMeta}>
                                                                    {formatTxDate(tx.date)}
                                                                    {tx.account_name ? ` • ${tx.account_name}` : ''}
                                                                    {tx.category_name ? ` • ${tx.category_name}` : ''}
                                                                </Text>
                                                            </View>
                                                        </View>

                                                        <View style={{ alignItems: 'flex-end' }}>
                                                            <Text
                                                                style={[
                                                                    styles.txAmount,
                                                                    { color: tx.type === 'INCOME' ? '#10b981' : isDark ? '#ffffff' : '#0f172a' }
                                                                ]}
                                                            >
                                                                {tx.type === 'INCOME' ? '+' : '-'}
                                                                {formatAmount(tx.amount)}
                                                            </Text>
                                                        </View>
                                                    </TouchableOpacity>
                                                ))}
                                            </View>
                                        </View>
                                    ) : null}

                                    {/* Follow-up suggestions */}
                                    {result.suggestedFollowUps && result.suggestedFollowUps.length > 0 ? (
                                        <View style={{ marginTop: 4 }}>
                                            <Text style={[styles.followUpTitle, { color: colors.textSecondary }]}>
                                                Suggested Follow-ups:
                                            </Text>
                                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                                                {result.suggestedFollowUps.map((fu, idx) => (
                                                    <TouchableOpacity
                                                        key={idx}
                                                        onPress={() => handleRunQuery(fu)}
                                                        style={[styles.followUpChip, { backgroundColor: isDark ? '#252533' : '#f1f5f9' }]}
                                                    >
                                                        <Text style={[styles.followUpChipText, { color: colors.primary }]}>
                                                            {fu} →
                                                        </Text>
                                                    </TouchableOpacity>
                                                ))}
                                            </View>
                                        </View>
                                    ) : null}
                                </View>
                            ) : (
                                <View style={styles.placeholderBox}>
                                    <View style={[styles.placeholderIcon, { backgroundColor: isDark ? '#232035' : '#f3e8ff' }]}>
                                        <MaterialCommunityIcons name="lightbulb-on-outline" size={32} color="#8b5cf6" />
                                    </View>
                                    <Text style={[styles.placeholderTitle, { color: colors.text }]}>
                                        Ask Natural Financial Questions
                                    </Text>
                                    <Text style={[styles.placeholderSubtitle, { color: colors.textSecondary }]}>
                                        CleverCash analyzes your local SQLite ledger instantly with zero cloud latency and total privacy.
                                    </Text>

                                    <View style={styles.examplesList}>
                                        <View style={styles.exampleItem}>
                                            <Text style={styles.exampleBullet}>•</Text>
                                            <Text style={[styles.exampleText, { color: colors.text }]}>
                                                <Text style={{ fontWeight: '800' }}>Extremes:</Text> &quot;Tell me highest expense in past 3 days&quot;
                                            </Text>
                                        </View>
                                        <View style={styles.exampleItem}>
                                            <Text style={styles.exampleBullet}>•</Text>
                                            <Text style={[styles.exampleText, { color: colors.text }]}>
                                                <Text style={{ fontWeight: '800' }}>Event Dates:</Text> &quot;When did I go for a haircut?&quot;
                                            </Text>
                                        </View>
                                        <View style={styles.exampleItem}>
                                            <Text style={styles.exampleBullet}>•</Text>
                                            <Text style={[styles.exampleText, { color: colors.text }]}>
                                                <Text style={{ fontWeight: '800' }}>Category Totals:</Text> &quot;How much did I spend on food this month?&quot;
                                            </Text>
                                        </View>
                                        <View style={styles.exampleItem}>
                                            <Text style={styles.exampleBullet}>•</Text>
                                            <Text style={[styles.exampleText, { color: colors.text }]}>
                                                <Text style={{ fontWeight: '800' }}>Thresholds:</Text> &quot;Show all expenses above 2000&quot;
                                            </Text>
                                        </View>
                                    </View>
                                </View>
                            )}
                        </ScrollView>

                        {/* Privacy Footer */}
                        <View style={[styles.footerRow, { borderTopColor: isDark ? '#272733' : '#e2e8f0' }]}>
                            <MaterialCommunityIcons name="lock-outline" size={13} color="#10b981" />
                            <Text style={[styles.footerText, { color: colors.textSecondary }]}>
                                100% On-Device & Private. Tier 1 & 2 Local NLP active.
                            </Text>
                        </View>
                    </View>
                </KeyboardAvoidingView>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        justifyContent: 'flex-end',
    },
    keyboardAvoid: {
        width: '100%',
        maxHeight: SCREEN_HEIGHT * 0.92,
    },
    bottomSheet: {
        width: '100%',
        height: '100%',
        borderTopLeftRadius: 28,
        borderTopRightRadius: 28,
        paddingTop: 8,
        elevation: 20,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.25,
        shadowRadius: 12,
    },
    handleBar: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: '#94a3b8',
        alignSelf: 'center',
        marginTop: 4,
        marginBottom: 8,
    },
    headerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        marginBottom: 8,
    },
    sparkleIconBox: {
        width: 38,
        height: 38,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    modalTitle: {
        fontSize: 17,
        fontWeight: '900',
    },
    modalSubtitle: {
        fontSize: 11,
    },
    offlineBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: 6,
        backgroundColor: '#064e3b33',
    },
    offlineBadgeText: {
        fontSize: 10,
        fontWeight: '800',
        color: '#10b981',
    },
    searchBarContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 16,
        borderRadius: 16,
        borderWidth: 1,
        paddingHorizontal: 12,
        paddingVertical: 4,
        gap: 8,
    },
    searchInput: {
        flex: 1,
        fontSize: 14,
        fontWeight: '600',
        paddingVertical: Platform.OS === 'ios' ? 8 : 4,
        textAlignVertical: 'center',
        includeFontPadding: false,
    },
    sendBtn: {
        width: 32,
        height: 32,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    promptChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 12,
        borderWidth: 1,
    },
    promptChipText: {
        fontSize: 12,
        fontWeight: '700',
    },
    loadingBox: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 40,
        gap: 12,
    },
    loadingText: {
        fontSize: 13,
        fontWeight: '600',
    },
    answerCard: {
        borderRadius: 18,
        borderWidth: 1,
        padding: 16,
    },
    tierBadgeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
    },
    tierPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    tierPillText: {
        fontSize: 11,
        fontWeight: '800',
    },
    execTimeText: {
        fontSize: 11,
        fontWeight: '700',
    },
    answerText: {
        fontSize: 16,
        fontWeight: '800',
        lineHeight: 22,
    },
    statsRow: {
        flexDirection: 'row',
        gap: 8,
        marginTop: 12,
        paddingTop: 10,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: 'rgba(148, 163, 184, 0.25)',
    },
    statItem: {
        flex: 1,
        paddingVertical: 6,
        paddingHorizontal: 10,
        borderRadius: 10,
        alignItems: 'center',
    },
    statLabel: {
        fontSize: 9,
        fontWeight: '800',
        color: '#8b5cf6',
        letterSpacing: 0.5,
    },
    statValue: {
        fontSize: 13,
        fontWeight: '900',
        marginTop: 1,
    },
    sectionTitle: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.8,
        marginTop: 6,
    },
    txCard: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
    },
    catIconWrap: {
        width: 34,
        height: 34,
        borderRadius: 17,
        alignItems: 'center',
        justifyContent: 'center',
    },
    txTitle: {
        fontSize: 13,
        fontWeight: '800',
    },
    txMeta: {
        fontSize: 11,
        color: '#94a3b8',
        marginTop: 2,
    },
    txAmount: {
        fontSize: 14,
        fontWeight: '900',
    },
    followUpTitle: {
        fontSize: 11,
        fontWeight: '700',
    },
    followUpChip: {
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 8,
    },
    followUpChipText: {
        fontSize: 11,
        fontWeight: '700',
    },
    placeholderBox: {
        alignItems: 'center',
        paddingVertical: 20,
    },
    placeholderIcon: {
        width: 64,
        height: 64,
        borderRadius: 32,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 12,
    },
    placeholderTitle: {
        fontSize: 16,
        fontWeight: '900',
        textAlign: 'center',
    },
    placeholderSubtitle: {
        fontSize: 12,
        textAlign: 'center',
        marginTop: 4,
        lineHeight: 17,
        paddingHorizontal: 20,
    },
    examplesList: {
        width: '100%',
        marginTop: 20,
        gap: 8,
    },
    exampleItem: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
    },
    exampleBullet: {
        fontSize: 14,
        color: '#8b5cf6',
        fontWeight: '900',
    },
    exampleText: {
        fontSize: 12,
        flex: 1,
        lineHeight: 16,
    },
    footerRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 10,
        borderTopWidth: StyleSheet.hairlineWidth,
        marginHorizontal: 16,
    },
    footerText: {
        fontSize: 10,
        fontWeight: '600',
    },
});

