// src/screens/HelpScreen.tsx
import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
    View,
    StyleSheet,
    ScrollView,
    TouchableOpacity,
    TextInput,
    Linking,
    Alert,
    Modal,
    Platform,
    Pressable,
} from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { Text, Divider, Button, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { getLocalizedFaqSections, FaqSection, FaqQuestion, DetailedStep } from '../data/helpFaqData';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { AppIcon3D } from '../components/AppIcon3D';
import { GlassSheenOverlay, KeyboardModalContainer, getGlassCardStyle } from '../components/ui';
import { APP_ROUTES } from '../navigation/routes';
import {
    askGeminiHelp,
    clearUserGeminiApiKey,
    GeminiHelpStatus,
    getGeminiHelpStatus,
    MAX_DAILY_HELP_QUERIES,
    MAX_HELP_PROMPT_CHARS,
    saveUserGeminiApiKey,
} from '../services/HelpAiService';

// ─── Sub-component: Step Item with Collapsible Details ─────────────
interface StepItemProps {
    step: DetailedStep;
    colors: AppColors;
    isDark: boolean;
    styles: ReturnType<typeof createStyles>;
    t: (key: any) => string;
}

const StepItem = React.memo(function StepItem({ step, colors, isDark, styles, t }: StepItemProps) {
    const [isStepExpanded, setIsStepExpanded] = useState(false);
    const hasDetails = !!(step.detailedWalkthrough?.length || step.note || step.tip || step.example);

    return (
        <View style={styles.stepContainer}>
            {/* Step Header */}
            <View style={styles.stepHeaderRow}>
                <View style={[styles.stepNumberBadge, { backgroundColor: colors.primary }]}>
                    <Text style={styles.stepNumberText}>{step.stepNumber}</Text>
                </View>
                <View style={styles.stepHeaderTextWrapper}>
                    <Text style={styles.stepTitle}>{step.title}</Text>
                    <Text style={styles.stepSummary}>{step.summary}</Text>
                </View>
            </View>

            {/* Toggle Dropdown for Walkthrough, Notes & Tips (Closed by Default) */}
            {hasDetails && (
                <View style={styles.stepDetailsWrapper}>
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => setIsStepExpanded(!isStepExpanded)}
                        style={[styles.stepDropdownBtn, isStepExpanded && styles.stepDropdownBtnActive]}
                    >
                        <MaterialCommunityIcons 
                            name={isStepExpanded ? "chevron-up" : "chevron-down"} 
                            size={16} 
                            color={colors.primary} 
                            style={{ marginRight: 6 }}
                        />
                        <Text style={styles.stepDropdownBtnText}>
                            {isStepExpanded ? t('help.hideDetails') : t('help.showDetails')}
                        </Text>
                    </TouchableOpacity>

                    {isStepExpanded && (
                        <View style={styles.stepDetailsCard}>
                            {/* Detailed Walkthrough */}
                            {step.detailedWalkthrough && step.detailedWalkthrough.length > 0 && (
                                <View style={styles.stepSectionBlock}>
                                    <Text style={styles.stepSectionHeader}>{t('help.detailedSteps')}</Text>
                                    {step.detailedWalkthrough.map((point, idx) => (
                                        <View key={idx} style={styles.bulletRow}>
                                            <MaterialCommunityIcons 
                                                name="check-circle" 
                                                size={15} 
                                                color={colors.success} 
                                                style={{ marginTop: 2, marginRight: 8 }} 
                                            />
                                            <Text style={styles.bulletText}>{point}</Text>
                                        </View>
                                    ))}
                                </View>
                            )}

                            {/* Real-life Scenario Example */}
                            {step.example && (
                                <View style={[styles.calloutCard, styles.exampleCallout]}>
                                    <View style={styles.calloutHeaderRow}>
                                        <MaterialCommunityIcons 
                                            name="calculator-variant-outline" 
                                            size={16} 
                                            color={isDark ? '#38bdf8' : '#0284c7'} 
                                            style={{ marginRight: 6 }} 
                                        />
                                        <Text style={[styles.calloutHeaderTitle, { color: isDark ? '#38bdf8' : '#0369a1' }]}>{t('help.exampleScenario')}</Text>
                                    </View>
                                    <Text style={styles.calloutBodyText}>{step.example}</Text>
                                </View>
                            )}

                            {/* Important Note */}
                            {step.note && (
                                <View style={[styles.calloutCard, styles.noteCallout]}>
                                    <View style={styles.calloutHeaderRow}>
                                        <MaterialCommunityIcons 
                                            name="alert-circle-outline" 
                                            size={16} 
                                            color={isDark ? '#fb923c' : '#ea580c'} 
                                            style={{ marginRight: 6 }} 
                                        />
                                        <Text style={[styles.calloutHeaderTitle, { color: isDark ? '#fb923c' : '#c2410c' }]}>{t('help.importantNote')}</Text>
                                    </View>
                                    <Text style={styles.calloutBodyText}>{step.note}</Text>
                                </View>
                            )}

                            {/* Pro Tip */}
                            {step.tip && (
                                <View style={[styles.calloutCard, styles.tipCallout]}>
                                    <View style={styles.calloutHeaderRow}>
                                        <MaterialCommunityIcons 
                                            name="lightbulb-on-outline" 
                                            size={16} 
                                            color={colors.primary} 
                                            style={{ marginRight: 6 }} 
                                        />
                                        <Text style={[styles.calloutHeaderTitle, { color: colors.primary }]}>{t('help.proTip')}</Text>
                                    </View>
                                    <Text style={styles.calloutBodyText}>{step.tip}</Text>
                                </View>
                            )}
                        </View>
                    )}
                </View>
            )}

            </View>
    );
});

// ─── Sub-component: Question Accordion Card ────────────────────────
interface QuestionItemProps {
    question: FaqQuestion;
    colors: AppColors;
    isDark: boolean;
    styles: ReturnType<typeof createStyles>;
    isExpanded: boolean;
    onToggle: (questionId: string) => void;
    t: (key: any) => string;
}

const QuestionItem = React.memo(function QuestionItem({
    question,
    colors,
    isDark,
    styles,
    isExpanded,
    onToggle,
    t,
}: QuestionItemProps) {
    const handlePress = useCallback(() => {
        onToggle(question.id);
    }, [onToggle, question.id]);

    return (
        <View style={[styles.questionCard, isExpanded && styles.questionCardExpanded]}>
            <TouchableOpacity 
                activeOpacity={0.7} 
                onPress={handlePress}
                style={styles.questionHeader}
            >
                <View style={{ flex: 1, paddingRight: 10 }}>
                    {question.badge && (
                        <View style={styles.badgePill}>
                            <Text style={styles.badgePillText}>{question.badge}</Text>
                        </View>
                    )}
                    <Text style={styles.questionTitle}>{question.question}</Text>
                </View>
                <View style={[styles.questionChevronBox, isExpanded && styles.questionChevronBoxActive]}>
                    <MaterialCommunityIcons 
                        name={isExpanded ? "chevron-up" : "chevron-down"} 
                        size={20} 
                        color={isExpanded ? colors.primary : colors.textSecondary} 
                    />
                </View>
            </TouchableOpacity>

            {isExpanded && (
                <View style={styles.questionContent}>
                    {/* Summary Callout */}
                    <View style={styles.summaryCallout}>
                        <MaterialCommunityIcons 
                            name="information-outline" 
                            size={18} 
                            color={colors.primary} 
                            style={{ marginRight: 8, marginTop: 1 }} 
                        />
                        <Text style={styles.summaryCalloutText}>{question.summary}</Text>
                    </View>

                    {/* Step-by-Step Walkthrough */}
                    <Text style={styles.stepsSectionLabel}>{t('help.stepByStep')}</Text>
                    {question.steps.map((step) => (
                        <StepItem 
                            key={step.id} 
                            step={step} 
                            colors={colors} 
                            isDark={isDark} 
                            styles={styles} 
                            t={t}
                        />
                    ))}

                    {/* Additional Notes */}
                    {question.additionalNotes && question.additionalNotes.length > 0 && (
                        <View style={styles.additionalNotesBox}>
                            <Text style={styles.additionalNotesLabel}>{t('help.additionalInfo')}</Text>
                            {question.additionalNotes.map((note, nIdx) => (
                                <Text key={nIdx} style={styles.additionalNoteText}>• {note}</Text>
                            ))}
                        </View>
                    )}
                </View>
            )}
        </View>
    );
});

// ─── Helper: Human-Friendly Section Short Titles ─────────────────
const getSectionShortTitle = (sectionId: string, fullTitle: string, lang: string) => {
    switch (sectionId) {
        case 'definitions': return lang === 'hi' ? 'शब्दावली' : lang === 'gu' ? 'શબ્દાવલી' : 'Definitions';
        case 'iou': return lang === 'hi' ? 'ऋण और उधारी' : lang === 'gu' ? 'લેવડ-દેવડ' : 'IOU & Debts';
        case 'accounts': return lang === 'hi' ? 'खाते' : lang === 'gu' ? 'ખાતાઓ' : 'Accounts';
        case 'transactions': return lang === 'hi' ? 'लेनदेन' : lang === 'gu' ? 'ટ્રાન્ઝેક્શન' : 'Transactions';
        case 'analytics': return lang === 'hi' ? 'एनालिटिक्स' : lang === 'gu' ? 'એનાલિટિક્સ' : 'Analytics';
        case 'backup': return lang === 'hi' ? 'बैकअप और क्लाउड' : lang === 'gu' ? 'બેકઅપ અને ક્લાઉડ' : 'Backup & Cloud';
        case 'security': return lang === 'hi' ? 'सुरक्षा और पिन' : lang === 'gu' ? 'સુરક્ષા અને પિન' : 'Security & PIN';
        case 'split-groups': return 'CleverSplit';
        case 'budgets': return lang === 'hi' ? 'बजट' : lang === 'gu' ? 'બજેટ' : 'Budgets';
        case 'schedules': return lang === 'hi' ? 'शेड्यूल' : lang === 'gu' ? 'શેડ્યૂલ' : 'Schedules';
        case 'notifications': return lang === 'hi' ? 'अलर्ट' : lang === 'gu' ? 'એલર્ટ' : 'Alerts';
        case 'currency': return lang === 'hi' ? 'मुद्रा' : lang === 'gu' ? 'ચલણ' : 'Currency';
        case 'receipts': return lang === 'hi' ? 'रसीदें' : lang === 'gu' ? 'રસીદો' : 'Receipts';
        case 'privacy-terms': return lang === 'hi' ? 'गोपनीयता' : lang === 'gu' ? 'ગોપનીયતા' : 'Privacy & Terms';
        default: return fullTitle.split(' ')[0];
    }
};

// ─── Main HelpScreen Component ─────────────────────────────────────
export default function HelpScreen() {
    const router = useRouter();
    const localParams = useLocalSearchParams<{ initialSection?: string }>();
    const navigation = useNavigation();
    const { t, currentLanguage, setLanguage, languageOptions } = useLanguage();
    const { colors, isDark, frostedGlass } = useAppTheme();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    const [languageModalVisible, setLanguageModalVisible] = useState(false);

    const activeLang = useMemo(
        () => languageOptions.find((l) => l.code === currentLanguage) || languageOptions[0],
        [languageOptions, currentLanguage]
    );

    const faqSections = useMemo(() => getLocalizedFaqSections(currentLanguage), [currentLanguage]);

    // Set header right with language switcher
    React.useEffect(() => {
        navigation.setOptions({
            headerTitle: t('help.title'),
            headerRight: () => (
                <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => setLanguageModalVisible(true)}
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 12,
                        marginRight: 12,
                        borderWidth: 1,
                        borderColor: isDark ? colors.border : '#cbd5e1',
                        gap: 4,
                    }}
                >
                    <Text style={{ fontSize: 14 }}>{activeLang.flag}</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.headerText }}>
                        {activeLang.nativeName}
                    </Text>
                    <MaterialCommunityIcons name="menu-down" size={16} color={colors.headerText} />
                </TouchableOpacity>
            ),
        });
    }, [navigation, t, activeLang, colors, isDark]);

    const initialSection = localParams.initialSection || 'ALL';

    // Search and filter states
    const [searchQuery, setSearchQuery] = useState('');
    const [searchKey, setSearchKey] = useState(0);
    const [selectedSectionFilter, setSelectedSectionFilter] = useState<string>(initialSection);

    // Gemini AI Help state (only active when a key/proxy exists; strictly quota & prompt capped)
    const [aiStatus, setAiStatus] = useState<GeminiHelpStatus>({
        configured: false,
        source: 'none',
        remainingToday: MAX_DAILY_HELP_QUERIES,
        dailyLimit: MAX_DAILY_HELP_QUERIES,
        usedToday: 0,
        cooldownSecondsLeft: 0,
    });
    const isMountedRef = useRef(true);
    const [aiStatusLoading, setAiStatusLoading] = useState(true);
    const [aiPrompt, setAiPrompt] = useState('');
    const [aiAnswer, setAiAnswer] = useState<string | null>(null);
    const [aiFromCache, setAiFromCache] = useState(false);
    const [aiError, setAiError] = useState<string | null>(null);
    const [keyModalVisible, setKeyModalVisible] = useState(false);
    const [draftApiKey, setDraftApiKey] = useState('');

    const { isRunning: aiLoading, run: runAskAi } = useAsyncAction({
        busyMessage: 'Asking Gemini AI...',
    });
    const { isRunning: isUpdatingKey, run: runKeyMutation } = useAsyncAction({
        busyMessage: 'Updating Gemini API key...',
    });
    const { run: runChangeLanguage } = useAsyncAction({
        busyMessage: 'Updating language...',
    });

    useEffect(() => {
        isMountedRef.current = true;
        let active = true;
        getGeminiHelpStatus()
            .then((status) => {
                if (active && isMountedRef.current) setAiStatus(status);
            })
            .catch(() => {})
            .finally(() => {
                if (active && isMountedRef.current) setAiStatusLoading(false);
            });
        return () => {
            active = false;
            isMountedRef.current = false;
        };
    }, []);

    const refreshAiStatus = useCallback(async () => {
        const status = await getGeminiHelpStatus();
        if (isMountedRef.current) setAiStatus(status);
    }, []);

    const handleAskGemini = useCallback(() => {
        if (aiStatus.remainingToday <= 0) return;
        void runAskAi(async () => {
            if (isMountedRef.current) setAiError(null);
            const res = await askGeminiHelp(aiPrompt, currentLanguage);
            if (!isMountedRef.current) return;
            if (res.ok && res.answer) {
                setAiAnswer(res.answer);
                setAiFromCache(Boolean(res.fromCache));
            } else if (res.error) {
                setAiError(res.error);
            }
            await refreshAiStatus();
        });
    }, [aiPrompt, aiStatus.remainingToday, currentLanguage, refreshAiStatus, runAskAi]);

    const handleSaveUserKey = useCallback(() => {
        if (!draftApiKey.trim()) return;
        void runKeyMutation(async () => {
            await saveUserGeminiApiKey(draftApiKey);
            if (!isMountedRef.current) return;
            setDraftApiKey('');
            setKeyModalVisible(false);
            setAiError(null);
            await refreshAiStatus();
        });
    }, [draftApiKey, refreshAiStatus, runKeyMutation]);

    const handleRemoveUserKey = useCallback(() => {
        void runKeyMutation(async () => {
            await clearUserGeminiApiKey();
            if (!isMountedRef.current) return;
            setDraftApiKey('');
            setKeyModalVisible(false);
            setAiAnswer(null);
            setAiError(null);
            await refreshAiStatus();
        });
    }, [refreshAiStatus, runKeyMutation]);

    // Section and question expanded state — initialSection expanded if specified
    const [expandedSections, setExpandedSections] = useState<Set<string>>(
        initialSection !== 'ALL' ? new Set([initialSection]) : new Set()
    );
    const [expandedQuestions, setExpandedQuestions] = useState<Set<string>>(new Set());

    const toggleSection = useCallback((sectionId: string) => {
        setExpandedSections((prev) => {
            const next = new Set(prev);
            if (next.has(sectionId)) {
                next.delete(sectionId);
            } else {
                next.add(sectionId);
            }
            return next;
        });
    }, []);

    const toggleQuestion = useCallback((questionId: string) => {
        setExpandedQuestions((prev) => {
            const next = new Set(prev);
            if (next.has(questionId)) {
                next.delete(questionId);
            } else {
                next.add(questionId);
            }
            return next;
        });
    }, []);

    const handleContactSupport = useCallback(() => {
        const email = 'ayanmalaviya111@gmail.com';
        const subject = encodeURIComponent('CleverCash Support & Feedback');
        const body = encodeURIComponent(
            'Hi CleverCash Support,\n\nI would like assistance / share feedback regarding CleverCash:\n\n- Message:\n\n\nThanks!'
        );
        const mailUrl = `mailto:${email}?subject=${subject}&body=${body}`;

        Linking.openURL(mailUrl).catch(() => {
            Alert.alert(
                t('help.contactSupport'),
                t('help.emailClientError'),
                [{ text: 'OK' }]
            );
        });
    }, [t]);

    // Filtered sections and questions logic
    const filteredSections = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();

        return faqSections.map((section) => {
            if (selectedSectionFilter !== 'ALL' && section.id !== selectedSectionFilter) {
                return null;
            }

            if (!query) {
                return section;
            }

            const sectionMatches = 
                section.title.toLowerCase().includes(query) || 
                section.description.toLowerCase().includes(query);

            const matchedQuestions = section.questions.filter((q) => {
                const qMatches = 
                    q.question.toLowerCase().includes(query) || 
                    q.summary.toLowerCase().includes(query) || 
                    q.badge?.toLowerCase().includes(query);

                const stepMatches = q.steps.some((s) => 
                    s.title.toLowerCase().includes(query) || 
                    s.summary.toLowerCase().includes(query) || 
                    s.detailedWalkthrough?.some(w => w.toLowerCase().includes(query)) ||
                    s.note?.toLowerCase().includes(query) ||
                    s.example?.toLowerCase().includes(query)
                );
                return qMatches || stepMatches;
            });

            if (sectionMatches || matchedQuestions.length > 0) {
                return {
                    ...section,
                    questions: sectionMatches ? section.questions : matchedQuestions,
                };
            }

            return null;
        }).filter(Boolean) as FaqSection[];
    }, [faqSections, searchQuery, selectedSectionFilter]);

    // Handle search input changes
    const handleSearchChange = useCallback((text: string) => {
        setSearchQuery(text);
        if (text.trim().length > 1) {
            // Auto-expand matching sections & questions during active search for quick reading
            const matchedSecIds = new Set<string>();
            const matchedQIds = new Set<string>();
            const qLower = text.trim().toLowerCase();

            faqSections.forEach((s) => {
                s.questions.forEach((q) => {
                    const match = 
                        q.question.toLowerCase().includes(qLower) || 
                        q.summary.toLowerCase().includes(qLower) ||
                        q.steps.some(st => 
                            st.title.toLowerCase().includes(qLower) || 
                            st.summary.toLowerCase().includes(qLower)
                        );
                    if (match) {
                        matchedSecIds.add(s.id);
                        matchedQIds.add(q.id);
                    }
                });
            });

            if (matchedSecIds.size > 0) {
                setExpandedSections(matchedSecIds);
                setExpandedQuestions(matchedQIds);
            }
        }
    }, [faqSections]);

    const totalQuestionsCount = useMemo(() => {
        return filteredSections.reduce((acc, s) => acc + s.questions.length, 0);
    }, [filteredSections]);

    return (
        <View style={styles.container}>
            <KeyboardAwareScrollView 
                showsVerticalScrollIndicator={false} 
                keyboardShouldPersistTaps="handled"
                bottomOffset={Platform.OS === 'ios' ? 24 : 36}
                contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(insets.bottom, 24) + 40 }]}
            >
                {/* ── Search Bar ── */}
                <View style={styles.searchSection}>
                    <View style={styles.searchBox}>
                        <MaterialCommunityIcons 
                            name="magnify" 
                            size={22} 
                            color={colors.textMuted} 
                            style={{ marginRight: 8 }} 
                        />
                        <TextInput
                            key={`help-search-${searchKey}`}
                            style={styles.searchInput}
                            placeholder={t('help.searchPlaceholder')}
                            placeholderTextColor={colors.textMuted}
                            defaultValue={searchQuery}
                            onChangeText={handleSearchChange}
                            returnKeyType="search"
                            autoCorrect={false}
                            spellCheck={false}
                        />
                        {searchQuery.length > 0 && (
                            <TouchableOpacity 
                                onPress={() => { handleSearchChange(''); setSearchKey(k => k + 1); }} 
                                style={{ padding: 4 }}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                                <MaterialCommunityIcons 
                                    name="close-circle" 
                                    size={18} 
                                    color={colors.textMuted} 
                                />
                            </TouchableOpacity>
                        )}
                    </View>
                </View>

                {/* ── Gemini AI Help Assistant (Only active if Gemini key/proxy configured; daily & prompt limited) ── */}
                <View style={styles.aiCard}>
                    <GlassSheenOverlay borderRadius={16} variant="subtle" />
                    <View style={styles.aiHeaderRow}>
                        <View style={styles.aiTitleGroup}>
                            <View style={styles.aiIconCircle}>
                                <MaterialCommunityIcons name="creation" size={16} color={colors.primary} />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.aiTitle}>
                                    {aiStatusLoading ? 'Checking AI Help...' : aiStatus.configured ? 'AI Help Assistant' : 'Offline Smart Guides'}
                                </Text>
                                <Text style={styles.aiSubtitle}>
                                    {aiStatusLoading
                                        ? 'Loading Gemini configuration and daily quota...'
                                        : aiStatus.configured
                                            ? `${aiStatus.remainingToday}/${aiStatus.dailyLimit} prompts left today • Max ${MAX_HELP_PROMPT_CHARS} chars`
                                            : 'Instant offline FAQ search • Connect a Gemini key to enable Q&A'}
                                </Text>
                            </View>
                        </View>

                        {!aiStatusLoading && (aiStatus.source === 'none' || aiStatus.source === 'user') && (
                            <TouchableOpacity
                                testID="help-ai-key-btn"
                                activeOpacity={0.75}
                                onPress={() => setKeyModalVisible(true)}
                                style={styles.aiKeyPill}
                            >
                                <MaterialCommunityIcons name="key-variant" size={13} color={colors.primary} />
                                <Text style={styles.aiKeyPillText}>
                                    {aiStatus.source === 'user' ? 'Key' : 'Add Key'}
                                </Text>
                            </TouchableOpacity>
                        )}
                    </View>

                    {aiStatus.configured && (
                        <>
                            <View style={styles.aiInputRow}>
                                <TextInput
                                    testID="help-ai-input"
                                    style={styles.aiInput}
                                    value={aiPrompt}
                                    onChangeText={(txt) => setAiPrompt(txt.slice(0, MAX_HELP_PROMPT_CHARS))}
                                    placeholder="Ask a short CleverCash question..."
                                    placeholderTextColor={colors.textMuted}
                                    maxLength={MAX_HELP_PROMPT_CHARS}
                                    multiline={false}
                                    returnKeyType="send"
                                    onSubmitEditing={handleAskGemini}
                                    editable={!aiLoading}
                                />
                                <TouchableOpacity
                                    testID="help-ai-send-btn"
                                    activeOpacity={0.8}
                                    disabled={aiStatus.remainingToday <= 0}
                                    onPress={handleAskGemini}
                                    style={[
                                        styles.aiSendBtn,
                                        (aiLoading || aiStatus.remainingToday <= 0) && { opacity: 0.55 },
                                    ]}
                                >
                                    {aiLoading ? (
                                        <ActivityIndicator size={15} color="#ffffff" />
                                    ) : (
                                        <MaterialCommunityIcons name="send" size={15} color="#ffffff" />
                                    )}
                                </TouchableOpacity>
                            </View>

                            <View style={styles.aiMetaBar}>
                                <Text style={styles.aiCharCount}>
                                    {aiPrompt.length}/{MAX_HELP_PROMPT_CHARS}
                                </Text>
                                {aiAnswer && (
                                    <TouchableOpacity
                                        onPress={() => {
                                            setAiAnswer(null);
                                            setAiError(null);
                                        }}
                                    >
                                        <Text style={[styles.aiCharCount, { color: colors.primary, fontWeight: '700' }]}>
                                            Clear Answer
                                        </Text>
                                    </TouchableOpacity>
                                )}
                            </View>

                            {aiError && (
                                <Text style={styles.aiErrorText}>{aiError}</Text>
                            )}

                            {aiAnswer && (
                                <View testID="help-ai-answer-box" style={styles.aiAnswerBox}>
                                    <View style={styles.aiAnswerBadgeRow}>
                                        <Text style={styles.aiAnswerBadge}>
                                            {aiFromCache ? 'CACHED RESPONSE (0 QUOTA USED)' : 'GEMINI AI HELP'}
                                        </Text>
                                    </View>
                                    <Text style={styles.aiAnswerText}>{aiAnswer}</Text>
                                </View>
                            )}
                        </>
                    )}
                </View>

                {/* ── Topic Filter Chips ── */}
                <ScrollView 
                    horizontal 
                    showsHorizontalScrollIndicator={false} 
                    contentContainerStyle={styles.filterChipScroll}
                >
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => setSelectedSectionFilter('ALL')}
                        style={[
                            styles.filterPill, 
                            selectedSectionFilter === 'ALL' && styles.filterPillActive
                        ]}
                    >
                        <MaterialCommunityIcons 
                            name="view-grid-outline" 
                            size={15} 
                            color={selectedSectionFilter === 'ALL' ? colors.onPrimary : (isDark ? colors.text : colors.textSecondary)} 
                            style={{ marginRight: 6 }}
                        />
                        <Text style={[
                            styles.filterPillText, 
                            selectedSectionFilter === 'ALL' && styles.filterPillTextActive
                        ]}>
                            {t('help.allTopics')}
                        </Text>
                    </TouchableOpacity>

                    {faqSections.map((sec) => {
                        const isSelected = selectedSectionFilter === sec.id;
                        return (
                            <TouchableOpacity
                                key={sec.id}
                                activeOpacity={0.7}
                                onPress={() => {
                                    setSelectedSectionFilter(sec.id);
                                }}
                                style={[
                                    styles.filterPill, 
                                    isSelected && styles.filterPillActive
                                ]}
                            >
                                <MaterialCommunityIcons 
                                    name={sec.icon as any} 
                                    size={15} 
                                    color={isSelected ? colors.onPrimary : sec.color} 
                                    style={{ marginRight: 6 }}
                                />
                                <Text style={[
                                    styles.filterPillText, 
                                    isSelected && styles.filterPillTextActive
                                ]}>
                                    {getSectionShortTitle(sec.id, sec.title, currentLanguage)}
                                </Text>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>

                {/* ── Section Header Bar ── */}
                <View style={styles.sectionHeaderRow}>
                    <Text style={styles.sectionTitle}>
                        {searchQuery 
                            ? `${t('help.searchResults')} (${totalQuestionsCount} ${totalQuestionsCount === 1 ? t('help.questionCountSingle') : t('help.questionsCount')})` 
                            : t('help.categoriesAndGuides')
                        }
                    </Text>
                    {!searchQuery && (
                        <Text style={styles.sectionSubtitle}>
                            {t('help.tapToViewGuides')}
                        </Text>
                    )}
                </View>

                {/* ── Sections & FAQ Accordions ── */}
                {filteredSections.length === 0 ? (
                    <View style={styles.noResultsBox}>
                        <AppIcon3D name="help" size="large" />
                        <Text style={[styles.noResultsTitle, { marginTop: 12 }]}>{t('help.noTopicsFound')}</Text>
                        <Text style={styles.noResultsDesc}>
                            {t('help.noTopicsDesc')}
                        </Text>
                        <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={() => { handleSearchChange(''); setSearchKey(k => k + 1); }}
                            style={styles.clearSearchBtn}
                        >
                            <Text style={styles.clearSearchBtnText}>{t('help.clearSearch')}</Text>
                        </TouchableOpacity>
                    </View>
                ) : (
                    filteredSections.map((section) => {
                        const isSectionExpanded = expandedSections.has(section.id);
                        return (
                            <View key={section.id} style={styles.sectionCard}>
                                <GlassSheenOverlay borderRadius={16} variant="subtle" />
                                {/* Section Header Accordion Trigger */}
                                <TouchableOpacity 
                                    activeOpacity={0.7}
                                    onPress={() => toggleSection(section.id)}
                                    style={[
                                        styles.sectionCardHeader,
                                        isSectionExpanded && styles.sectionCardHeaderExpanded
                                    ]}
                                >
                                    <View style={{ marginRight: 12 }}>
                                        <AppIcon3D 
                                            name={section.icon as any} 
                                            size="small" 
                                            customColor={section.color} 
                                        />
                                    </View>
                                    <View style={styles.sectionCardTextWrapper}>
                                        <Text style={styles.sectionCardTitle}>{section.title}</Text>
                                        <Text 
                                            style={styles.sectionCardDesc} 
                                            numberOfLines={isSectionExpanded ? undefined : 2}
                                        >
                                            {section.description}
                                        </Text>
                                    </View>
                                    <View style={styles.sectionCardRight}>
                                        <View style={styles.questionCountBadge}>
                                            <Text style={styles.questionCountText}>
                                                {section.questions.length}
                                            </Text>
                                        </View>
                                        <MaterialCommunityIcons 
                                            name={isSectionExpanded ? "chevron-up" : "chevron-down"} 
                                            size={20} 
                                            color={colors.textMuted} 
                                            style={{ marginTop: 4 }}
                                        />
                                    </View>
                                </TouchableOpacity>

                                {/* Questions inside this Section */}
                                {isSectionExpanded && (
                                    <View style={styles.sectionCardBody}>
                                        <Divider style={styles.sectionDivider} />
                                        {section.id === 'privacy-terms' && (
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                onPress={() => router.push(APP_ROUTES.PRIVACY_TERMS)}
                                                style={[styles.fullDocumentBanner, { backgroundColor: isDark ? 'rgba(20, 184, 166, 0.15)' : '#ccfbf1', borderColor: isDark ? '#14b8a6' : '#99f6e4' }]}
                                            >
                                                <MaterialCommunityIcons name="shield-check" size={20} color="#0d9488" style={{ marginRight: 10 }} />
                                                <View style={{ flex: 1 }}>
                                                    <Text style={[styles.fullDocumentBannerTitle, { color: isDark ? '#2dd4bf' : '#0f766e' }]}>
                                                        {t('help.openPrivacyTermsBanner')}
                                                    </Text>
                                                    <Text style={[styles.fullDocumentBannerSub, { color: isDark ? '#99f6e4' : '#115e59' }]}>
                                                        {t('help.openPrivacyTermsSub')}
                                                    </Text>
                                                </View>
                                                <MaterialCommunityIcons name="arrow-right" size={18} color="#0d9488" />
                                            </TouchableOpacity>
                                        )}
                                        {section.questions.map((question) => (
                                            <QuestionItem
                                                key={question.id}
                                                question={question}
                                                colors={colors}
                                                isDark={isDark}
                                                styles={styles}
                                                isExpanded={expandedQuestions.has(question.id)}
                                                onToggle={toggleQuestion}
                                                t={t}
                                            />
                                        ))}
                                    </View>
                                )}
                            </View>
                        );
                    })
                )}

                {/* ── Contact Support / Help Card ── */}
                <View style={styles.contactSupportCard}>
                    <View style={styles.contactHeaderRow}>
                        <View style={[styles.contactIconBg, { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#eef2ff' }]}>
                            <MaterialCommunityIcons 
                                name="lifebuoy" 
                                size={22} 
                                color={colors.primary} 
                            />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.contactCardTitle}>{t('help.needHelpQuestion')}</Text>
                            <Text style={styles.contactCardDesc}>
                                {t('help.needHelpDesc')}
                            </Text>
                        </View>
                    </View>
                    <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={handleContactSupport}
                        style={[styles.contactEmailBtn, { backgroundColor: colors.primary }]}
                    >
                        <MaterialCommunityIcons name="email-fast-outline" size={18} color={colors.onPrimary} style={{ marginRight: 8 }} />
                        <Text style={[styles.contactEmailBtnText, { color: colors.onPrimary }]}>{t('help.contactSupportTeam')}</Text>
                    </TouchableOpacity>
                </View>

                {/* ── Help / Privacy Footer Card ── */}
                <View style={styles.supportFooterCard}>
                    <View style={styles.supportFooterRow}>
                        <View style={styles.supportFooterIconBg}>
                            <MaterialCommunityIcons 
                                name="shield-check-outline" 
                                size={22} 
                                color={colors.success} 
                            />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.supportFooterTitle}>{t('help.offlinePrivateTitle')}</Text>
                            <Text style={styles.supportFooterDesc}>
                                {t('help.offlinePrivateDesc')}
                            </Text>
                        </View>
                    </View>
                    <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => router.push(APP_ROUTES.PRIVACY_TERMS)}
                        style={[styles.privacyTermsLinkBtn, { borderColor: colors.border, backgroundColor: isDark ? colors.surface : '#ffffff' }]}
                    >
                        <MaterialCommunityIcons name="file-document-outline" size={16} color={colors.primary} style={{ marginRight: 6 }} />
                        <Text style={[styles.privacyTermsLinkBtnText, { color: colors.primary }]}>
                            {t('help.viewPrivacyTermsBtn')}
                        </Text>
                        <MaterialCommunityIcons name="chevron-right" size={16} color={colors.primary} style={{ marginLeft: 'auto' }} />
                    </TouchableOpacity>
                </View>

                <View style={{ height: 40 }} />
            </KeyboardAwareScrollView>

            {/* ── Language Picker Modal in Help Centre ── */}
            <Modal
                visible={languageModalVisible}
                transparent
                animationType="fade"
                onRequestClose={() => setLanguageModalVisible(false)}
            >
                <Pressable style={styles.modalBackdrop} onPress={() => setLanguageModalVisible(false)} />
                <View style={[styles.langModalContent, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 16 }}>
                        <MaterialCommunityIcons name="translate" size={22} color={colors.primary} style={{ marginRight: 8 }} />
                        <Text style={[styles.langModalTitle, { color: colors.text }]}>
                            {t('settings.selectLanguage')}
                        </Text>
                    </View>
                    {languageOptions.map((opt) => {
                        const isSelected = currentLanguage === opt.code;
                        return (
                            <TouchableOpacity
                                key={opt.code}
                                activeOpacity={0.7}
                                style={[
                                    styles.langOptionRow,
                                    { backgroundColor: isSelected ? (isDark ? colors.surfaceVariant : '#f0f4ff') : 'transparent', borderColor: isSelected ? colors.primary : colors.border },
                                ]}
                                onPress={() => {
                                    void runChangeLanguage(async () => {
                                        await setLanguage(opt.code);
                                        if (isMountedRef.current) setLanguageModalVisible(false);
                                    });
                                }}
                            >
                                <Text style={{ fontSize: 24, marginRight: 12 }}>{opt.flag}</Text>
                                <View style={{ flex: 1 }}>
                                    <Text style={[styles.langOptionName, { color: colors.text, fontWeight: isSelected ? '700' : '500' }]}>
                                        {opt.nativeName}
                                    </Text>
                                    <Text style={{ fontSize: 12, color: colors.textSecondary }}>{opt.name}</Text>
                                </View>
                                {isSelected && (
                                    <MaterialCommunityIcons name="check-circle" size={20} color={colors.primary} />
                                )}
                            </TouchableOpacity>
                        );
                    })}

                    {/* Suggest developer to add your language */}
                    <View style={{ marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: colors.border, alignItems: 'center' }}>
                        <Text style={{ fontSize: 11, color: colors.textSecondary, marginBottom: 4 }}>
                            {t('settings.missingLanguagePrompt')}
                        </Text>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: colors.text, marginBottom: 8 }}>
                            ayanmalaviya111@gmail.com
                        </Text>
                        <Button
                            mode="outlined"
                            icon="email-outline"
                            compact
                            textColor={colors.primary}
                            style={{ borderColor: colors.primary, borderRadius: 8 }}
                            onPress={() => {
                                const email = 'ayanmalaviya111@gmail.com';
                                const subject = encodeURIComponent('Language Suggestion for CleverCash');
                                const body = encodeURIComponent(
                                    'Hi Ayan,\n\nI would like to suggest adding a new language to CleverCash:\n\nLanguage Name: \nNative Script / Name: \nState / Country: \n\nThank you!'
                                );
                                const mailUrl = `mailto:${email}?subject=${subject}&body=${body}`;
                                Linking.openURL(mailUrl).catch(() => {
                                    Alert.alert(t('settings.suggestLanguageBtn') || 'Suggest Language', `Please email the developer directly at:\n${email}`);
                                });
                            }}
                        >
                            {t('settings.suggestLanguageBtn')}
                        </Button>
                    </View>
                </View>
            </Modal>

            {/* ── Optional Gemini API Key Modal (Encrypted SecureStore) ── */}
            <Modal
                visible={keyModalVisible}
                transparent
                animationType="fade"
                onRequestClose={() => { if (!isUpdatingKey) setKeyModalVisible(false); }}
            >
                <KeyboardModalContainer active={keyModalVisible} style={{ justifyContent: 'flex-end' }}>
                <Pressable style={styles.modalBackdrop} onPress={() => { if (!isUpdatingKey) setKeyModalVisible(false); }} />
                <View style={[styles.langModalContent, { position: 'relative', bottom: 0, left: 0, right: 0, marginHorizontal: 20, marginBottom: Math.max(insets.bottom, 24), backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 10, gap: 8 }}>
                        <MaterialCommunityIcons name="key-variant" size={20} color={colors.primary} />
                        <Text style={[styles.langModalTitle, { color: colors.text }]}>
                            Gemini API Key (Optional)
                        </Text>
                    </View>
                    <Text style={{ fontSize: 12, color: colors.textSecondary, lineHeight: 17, marginBottom: 12 }}>
                        Stored locally in encrypted device SecureStore. Limited to {MAX_DAILY_HELP_QUERIES} short prompts/day and cached answers to protect usage.
                    </Text>
                    <TextInput
                        value={draftApiKey}
                        onChangeText={setDraftApiKey}
                        placeholder="Paste Gemini API key (AIza...)"
                        placeholderTextColor={colors.textMuted}
                        secureTextEntry
                        autoCapitalize="none"
                        autoCorrect={false}
                        spellCheck={false}
                        style={[styles.aiInput, { flex: 0, width: '100%', height: 42, marginBottom: 12 }]}
                    />
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                        {aiStatus.source === 'user' && (
                            <Button
                                mode="outlined"
                                textColor={colors.error}
                                style={{ flex: 1, borderRadius: 10, borderColor: colors.error }}
                                loading={isUpdatingKey}
                                disabled={isUpdatingKey}
                                onPress={handleRemoveUserKey}
                            >
                                Remove Key
                            </Button>
                        )}
                        <Button
                            mode="text"
                            textColor={colors.textSecondary}
                            style={{ flex: 1, borderRadius: 10 }}
                            disabled={isUpdatingKey}
                            onPress={() => setKeyModalVisible(false)}
                        >
                            Cancel
                        </Button>
                        <Button
                            mode="contained"
                            buttonColor={colors.primary}
                            textColor={colors.onPrimary}
                            style={{ flex: 1.2, borderRadius: 10 }}
                            loading={isUpdatingKey}
                            onPress={handleSaveUserKey}
                            disabled={isUpdatingKey || !draftApiKey.trim()}
                        >
                            {isUpdatingKey ? 'Saving...' : 'Save Key'}
                        </Button>
                    </View>
                </View>
                </KeyboardModalContainer>
            </Modal>
        </View>
    );
}

// ─── Stylesheet ────────────────────────────────────────────────────
const createStyles = (colors: AppColors, isDark: boolean, frostedGlass = true) => StyleSheet.create({
    container: { 
        flex: 1, 
        backgroundColor: colors.background,
    },
    scrollContent: {
        paddingBottom: 24,
    },

    // Search Section
    searchSection: { 
        paddingHorizontal: 16, 
        paddingTop: 14, 
        paddingBottom: 10,
    },
    searchBox: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: colors.surfaceVariant,
        borderRadius: 14,
        paddingHorizontal: 12,
        height: 46,
        borderWidth: 1,
        borderColor: colors.border,
    },
    searchInput: { 
        flex: 1,
        fontSize: 14,
        color: colors.text,
        paddingVertical: 0,
    },

    // Filter Chips
    filterChipScroll: { 
        paddingHorizontal: 16, 
        paddingBottom: 12, 
        gap: 8,
    },
    filterPill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 7,
        borderRadius: 20,
        backgroundColor: isDark ? colors.surfaceElevated : colors.card,
        borderWidth: 1,
        borderColor: isDark ? 'rgba(255, 255, 255, 0.15)' : colors.border,
    },
    filterPillActive: {
        backgroundColor: colors.primary,
        borderColor: colors.primary,
    },
    filterPillText: {
        fontSize: 12,
        fontWeight: '600',
        color: isDark ? colors.text : colors.textSecondary,
    },
    filterPillTextActive: {
        color: colors.onPrimary,
        fontWeight: '800',
    },

    // Section Header Row
    sectionHeaderRow: { 
        paddingHorizontal: 16, 
        marginTop: 6,
        marginBottom: 10, 
        flexDirection: 'row', 
        alignItems: 'center', 
        justifyContent: 'space-between',
    },
    sectionTitle: { 
        fontWeight: '800', 
        color: colors.text, 
        fontSize: 14,
        letterSpacing: 0.2,
    },
    sectionSubtitle: {
        fontSize: 11,
        color: colors.textMuted,
        fontWeight: '500',
    },

    // Section Accordion Card
    sectionCard: { 
        marginHorizontal: 16, 
        marginBottom: 12, 
        ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 16, elevated: 'medium' }),
    },
    sectionCardHeader: { 
        flexDirection: 'row', 
        alignItems: 'center', 
        padding: 14,
    },
    sectionCardHeaderExpanded: {
        backgroundColor: isDark ? colors.surfaceVariant : '#f8f9ff',
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
    },
    sectionIconBox: { 
        width: 42, 
        height: 42, 
        borderRadius: 12, 
        alignItems: 'center', 
        justifyContent: 'center',
    },
    sectionCardTextWrapper: {
        flex: 1,
        paddingHorizontal: 12,
    },
    sectionCardTitle: { 
        fontSize: 14.5, 
        fontWeight: '800', 
        color: colors.text,
    },
    sectionCardDesc: { 
        fontSize: 11.5, 
        color: colors.textSecondary, 
        marginTop: 2, 
        lineHeight: 16,
    },
    sectionCardRight: { 
        alignItems: 'center',
    },
    questionCountBadge: { 
        paddingHorizontal: 7, 
        paddingVertical: 2, 
        borderRadius: 10,
        backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9',
    },
    questionCountText: { 
        fontSize: 11, 
        fontWeight: '700', 
        color: colors.textMuted,
    },
    sectionCardBody: { 
        paddingHorizontal: 12, 
        paddingBottom: 12, 
    },
    sectionDivider: {
        backgroundColor: colors.divider,
        marginBottom: 12,
    },

    // Question Accordion Card
    questionCard: { 
        backgroundColor: colors.surfaceVariant, 
        borderRadius: 12, 
        marginBottom: 10, 
        borderWidth: 1, 
        borderColor: colors.border, 
    },
    questionCardExpanded: { 
        borderColor: colors.primary, 
        borderWidth: 1.5, 
        backgroundColor: isDark ? colors.surface : '#ffffff',
    },
    questionHeader: { 
        flexDirection: 'row', 
        alignItems: 'center', 
        justifyContent: 'space-between', 
        padding: 12,
    },
    badgePill: {
        alignSelf: 'flex-start',
        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#e0e7ff',
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 6,
        marginBottom: 4,
    },
    badgePillText: {
        fontSize: 10,
        fontWeight: '800',
        color: colors.primary,
        letterSpacing: 0.2,
    },
    questionTitle: { 
        fontSize: 13.5, 
        fontWeight: '700', 
        color: colors.text, 
        lineHeight: 19,
    },
    questionChevronBox: {
        width: 28,
        height: 28,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
    },
    questionChevronBoxActive: {
        backgroundColor: isDark ? colors.surfaceVariant : '#f0f4ff',
    },
    questionContent: { 
        paddingHorizontal: 12, 
        paddingBottom: 14, 
    },

    // Summary Callout
    summaryCallout: { 
        flexDirection: 'row', 
        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.12)' : '#f0f4ff', 
        padding: 11, 
        borderRadius: 10, 
        borderWidth: 1, 
        borderColor: isDark ? 'rgba(99, 102, 241, 0.25)' : '#dbeafe', 
        marginBottom: 14,
    },
    summaryCalloutText: { 
        flex: 1, 
        fontSize: 12.5, 
        color: colors.text, 
        lineHeight: 18,
    },

    // Step-by-Step Guide
    stepsSectionLabel: { 
        fontSize: 11, 
        fontWeight: '800', 
        color: colors.textSecondary, 
        letterSpacing: 0.8, 
        marginBottom: 10,
    },
    stepContainer: { 
        marginBottom: 12,
    },
    stepHeaderRow: { 
        flexDirection: 'row', 
        alignItems: 'flex-start',
    },
    stepNumberBadge: { 
        width: 22, 
        height: 22, 
        borderRadius: 11, 
        alignItems: 'center', 
        justifyContent: 'center', 
        marginTop: 1,
    },
    stepNumberText: { 
        color: colors.onPrimary, 
        fontSize: 11, 
        fontWeight: '800',
    },
    stepHeaderTextWrapper: {
        flex: 1,
        paddingLeft: 10,
    },
    stepTitle: { 
        fontSize: 13, 
        fontWeight: '700', 
        color: colors.text,
    },
    stepSummary: { 
        fontSize: 12, 
        color: colors.textSecondary, 
        marginTop: 2, 
        lineHeight: 17,
    },

    // Step Details & Walkthrough
    stepDetailsWrapper: {
        marginTop: 6,
        paddingLeft: 32,
    },
    stepDropdownBtn: { 
        flexDirection: 'row', 
        alignItems: 'center', 
        paddingVertical: 5, 
        paddingHorizontal: 10, 
        borderRadius: 8, 
        backgroundColor: isDark ? colors.surface : '#ffffff', 
        borderWidth: 1, 
        borderColor: colors.border, 
        alignSelf: 'flex-start',
    },
    stepDropdownBtnActive: { 
        borderColor: colors.primary, 
        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#f5f3ff',
    },
    stepDropdownBtnText: { 
        fontSize: 11, 
        fontWeight: '700', 
        color: colors.primary,
    },
    stepDetailsCard: { 
        marginTop: 8, 
        padding: 10, 
        borderRadius: 10, 
        backgroundColor: isDark ? colors.surfaceVariant : '#f9fafb', 
        borderWidth: 1, 
        borderColor: colors.border,
    },
    stepSectionBlock: { 
        marginBottom: 8,
    },
    stepSectionHeader: { 
        fontSize: 11, 
        fontWeight: '800', 
        color: colors.textSecondary, 
        marginBottom: 6,
    },
    bulletRow: { 
        flexDirection: 'row', 
        alignItems: 'flex-start', 
        marginBottom: 4,
    },
    bulletText: { 
        flex: 1, 
        fontSize: 12, 
        color: colors.text, 
        lineHeight: 17,
    },

    // Callout Cards for Example, Note, Tip
    calloutCard: {
        padding: 9,
        borderRadius: 8,
        borderWidth: 1,
        marginTop: 6,
    },
    calloutHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 3,
    },
    calloutHeaderTitle: {
        fontSize: 11,
        fontWeight: '800',
    },
    calloutBodyText: {
        fontSize: 11.5,
        color: colors.text,
        lineHeight: 16,
    },
    exampleCallout: {
        backgroundColor: isDark ? 'rgba(56, 189, 248, 0.08)' : '#f0f9ff',
        borderColor: isDark ? '#0284c7' : '#bae6fd',
    },
    noteCallout: {
        backgroundColor: isDark ? 'rgba(251, 146, 60, 0.08)' : '#fff7ed',
        borderColor: isDark ? '#ea580c' : '#fed7aa',
    },
    tipCallout: {
        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.08)' : '#f5f3ff',
        borderColor: isDark ? '#6366f1' : '#ddd6fe',
    },

    // Additional Notes Box
    additionalNotesBox: { 
        marginTop: 8, 
        padding: 10, 
        borderRadius: 8, 
        backgroundColor: isDark ? colors.surface : '#fafafa', 
        borderWidth: 1, 
        borderColor: colors.border,
    },
    additionalNotesLabel: { 
        fontSize: 11, 
        fontWeight: '800', 
        color: colors.textSecondary, 
        marginBottom: 4,
    },
    additionalNoteText: { 
        fontSize: 11.5, 
        color: colors.textSecondary, 
        lineHeight: 17, 
        marginBottom: 2,
    },

    // Empty Search Results
    noResultsBox: { 
        marginHorizontal: 16,
        padding: 32, 
        alignItems: 'center', 
        justifyContent: 'center',
        backgroundColor: colors.card,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: colors.border,
    },
    noResultsIconBg: {
        width: 56,
        height: 56,
        borderRadius: 28,
        backgroundColor: colors.surfaceVariant,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 12,
    },
    noResultsTitle: { 
        color: colors.text, 
        fontWeight: '800', 
        fontSize: 16,
        marginBottom: 4,
    },
    noResultsDesc: { 
        color: colors.textSecondary, 
        textAlign: 'center', 
        fontSize: 12.5,
        lineHeight: 18,
        marginBottom: 16,
    },
    clearSearchBtn: {
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 10,
        backgroundColor: colors.primary,
    },
    clearSearchBtnText: {
        color: colors.onPrimary,
        fontWeight: '700',
        fontSize: 13,
    },

    // Contact Support Card
    contactSupportCard: {
        marginHorizontal: 16,
        marginTop: 18,
        marginBottom: 8,
        padding: 16,
        borderRadius: 16,
        backgroundColor: colors.surfaceVariant,
        borderWidth: 1,
        borderColor: colors.border,
    },
    contactHeaderRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
        marginBottom: 14,
    },
    contactIconBg: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },
    contactCardTitle: {
        fontSize: 14,
        fontWeight: '800',
        color: colors.text,
        marginBottom: 4,
    },
    contactCardDesc: {
        fontSize: 12,
        color: colors.textSecondary,
        lineHeight: 17,
    },
    contactEmailBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 12,
    },
    contactEmailBtnText: {
        color: colors.onPrimary,
        fontSize: 13,
        fontWeight: '800',
    },

    // Full Document Banner
    fullDocumentBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 12,
    },
    fullDocumentBannerTitle: {
        fontSize: 13,
        fontWeight: '800',
    },
    fullDocumentBannerSub: {
        fontSize: 11,
        marginTop: 2,
    },

    // Support Footer Card
    supportFooterCard: {
        marginHorizontal: 16,
        marginTop: 10,
        padding: 14,
        borderRadius: 14,
        backgroundColor: colors.surfaceVariant,
        borderWidth: 1,
        borderColor: colors.border,
    },
    supportFooterRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
    },
    supportFooterIconBg: {
        width: 38,
        height: 38,
        borderRadius: 19,
        backgroundColor: isDark ? 'rgba(34, 197, 94, 0.15)' : '#ecfdf5',
        alignItems: 'center',
        justifyContent: 'center',
    },
    supportFooterTitle: {
        fontSize: 12.5,
        fontWeight: '800',
        color: colors.text,
        marginBottom: 2,
    },
    supportFooterDesc: {
        fontSize: 11,
        color: colors.textSecondary,
        lineHeight: 15,
    },
    privacyTermsLinkBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 12,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 10,
        borderWidth: 1,
    },
    privacyTermsLinkBtnText: {
        fontSize: 12,
        fontWeight: '700',
    },
    modalBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0, 0, 0, 0.5)' },
    langModalContent: {
        position: 'absolute',
        bottom: 40,
        left: 20,
        right: 20,
        borderRadius: 20,
        borderWidth: 1,
        padding: 20,
        elevation: 10,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.25,
        shadowRadius: 10,
    },
    langModalTitle: { fontSize: 17, fontWeight: '800' },
    langOptionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        marginBottom: 8,
    },
    langOptionName: { fontSize: 15 },
    aiCard: {
        marginHorizontal: 16,
        marginBottom: 12,
        padding: 12,
        ...getGlassCardStyle(colors, isDark, frostedGlass, {
            borderRadius: 16,
            elevated: 'medium',
            borderColor: frostedGlass !== false ? undefined : (isDark ? 'rgba(99, 102, 241, 0.3)' : '#dbeafe'),
        }),
    },
    aiHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
    },
    aiTitleGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
        gap: 10,
    },
    aiIconCircle: {
        width: 30,
        height: 30,
        borderRadius: 9,
        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#eef2ff',
        alignItems: 'center',
        justifyContent: 'center',
    },
    aiTitle: {
        fontSize: 13,
        fontWeight: '800',
        color: colors.text,
    },
    aiSubtitle: {
        fontSize: 11,
        color: colors.textSecondary,
        marginTop: 1,
    },
    aiKeyPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 9,
        paddingVertical: 5,
        borderRadius: 999,
        backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#eef2ff',
        borderWidth: 1,
        borderColor: isDark ? 'rgba(99, 102, 241, 0.4)' : '#c7d2fe',
    },
    aiKeyPillText: {
        fontSize: 11,
        fontWeight: '700',
        color: colors.primary,
    },
    aiInputRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 10,
    },
    aiInput: {
        flex: 1,
        height: 40,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceVariant,
        paddingHorizontal: 11,
        fontSize: 12.5,
        color: colors.text,
    },
    aiSendBtn: {
        width: 40,
        height: 40,
        borderRadius: 10,
        backgroundColor: colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
    },
    aiMetaBar: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginTop: 5,
    },
    aiCharCount: {
        fontSize: 10.5,
        color: colors.textMuted,
    },
    aiErrorText: {
        fontSize: 11.5,
        color: colors.error,
        marginTop: 6,
    },
    aiAnswerBox: {
        marginTop: 8,
        padding: 10,
        borderRadius: 10,
        backgroundColor: isDark ? colors.surfaceVariant : '#f8faff',
        borderWidth: 1,
        borderColor: isDark ? colors.border : '#dbeafe',
    },
    aiAnswerBadgeRow: {
        flexDirection: 'row',
        marginBottom: 4,
    },
    aiAnswerBadge: {
        fontSize: 9.5,
        fontWeight: '800',
        color: colors.primary,
        letterSpacing: 0.4,
    },
    aiAnswerText: {
        fontSize: 12,
        color: colors.text,
        lineHeight: 17.5,
    },
});