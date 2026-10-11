// src/screens/HelpScreen.tsx
import React, { useState, useMemo, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Modal, Image, Dimensions, SafeAreaView, TouchableOpacity } from 'react-native';
import { Text, Divider, Button, Card, Chip, TextInput as PaperInput } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { HELP_FAQ_SECTIONS, FaqSection, FaqQuestion, DetailedStep } from '../data/helpFaqData';

const { width, height } = Dimensions.get('window');

// --- TOGGLE THIS TO TRUE WHEN YOUR SCREENSHOTS ARE READY ---
const TUTORIAL_READY = false;

const tutorialSteps = [
    {
        image: "https://via.placeholder.com/400x800.png?text=Dashboard+Screenshot",
        screenRoute: "Dashboard"
    },
    {
        image: "https://via.placeholder.com/400x800.png?text=Add+Transaction",
        screenRoute: "AddTransaction"
    },
    {
        image: "https://via.placeholder.com/400x800.png?text=Analytics+Screen",
        screenRoute: "Analytics"
    }
];

// --- Sub-component: Step with nested dropdown for details & notes ---
interface StepItemProps {
    step: DetailedStep;
    colors: AppColors;
    isDark: boolean;
    styles: ReturnType<typeof createStyles>;
}

const StepItem = React.memo(function StepItem({ step, colors, isDark, styles }: StepItemProps) {
    const [isStepExpanded, setIsStepExpanded] = useState(false);
    const hasDetails = !!(step.detailedWalkthrough?.length || step.note || step.tip || step.example);

    return (
        <View style={styles.stepContainer}>
            {/* Step Header */}
            <View style={styles.stepHeaderRow}>
                <View style={styles.stepNumberBadge}>
                    <Text style={styles.stepNumberText}>{step.stepNumber}</Text>
                </View>
                <View style={{ flex: 1, paddingLeft: 10 }}>
                    <Text style={styles.stepTitle}>{step.title}</Text>
                    <Text style={styles.stepSummary}>{step.summary}</Text>
                </View>
            </View>

            {/* Toggle Dropdown for Detailed Walkthrough, Notes & Tips */}
            {hasDetails && (
                <View style={{ marginTop: 8, paddingLeft: 34 }}>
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
                            {isStepExpanded ? "Hide Detailed Steps & Tips" : "Show Detailed Steps & Tips"}
                        </Text>
                    </TouchableOpacity>

                    {isStepExpanded && (
                        <View style={styles.stepDetailsCard}>
                            {/* Detailed Walkthrough */}
                            {step.detailedWalkthrough && step.detailedWalkthrough.length > 0 && (
                                <View style={styles.stepSectionBlock}>
                                    <Text style={styles.stepSectionHeader}>Detailed Walkthrough:</Text>
                                    {step.detailedWalkthrough.map((point, idx) => (
                                        <View key={idx} style={styles.bulletRow}>
                                            <MaterialCommunityIcons name="check-circle-outline" size={14} color={colors.success} style={{ marginTop: 3, marginRight: 6 }} />
                                            <Text style={styles.bulletText}>{point}</Text>
                                        </View>
                                    ))}
                                </View>
                            )}

                            {/* Real-life Example */}
                            {step.example && (
                                <View style={styles.exampleBox}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                                        <MaterialCommunityIcons name="calculator-variant-outline" size={16} color={isDark ? '#38bdf8' : '#0284c7'} style={{ marginRight: 6 }} />
                                        <Text style={styles.exampleHeader}>Example Scenario</Text>
                                    </View>
                                    <Text style={styles.exampleText}>{step.example}</Text>
                                </View>
                            )}

                            {/* Important Note / Caution */}
                            {step.note && (
                                <View style={styles.noteBox}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                                        <MaterialCommunityIcons name="alert-circle-outline" size={16} color={isDark ? '#fb923c' : '#ea580c'} style={{ marginRight: 6 }} />
                                        <Text style={styles.noteHeader}>Important Note</Text>
                                    </View>
                                    <Text style={styles.noteText}>{step.note}</Text>
                                </View>
                            )}

                            {/* Pro-Tip */}
                            {step.tip && (
                                <View style={styles.tipBox}>
                                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                                        <MaterialCommunityIcons name="lightbulb-on-outline" size={16} color={colors.primary} style={{ marginRight: 6 }} />
                                        <Text style={styles.tipHeader}>Pro Tip</Text>
                                    </View>
                                    <Text style={styles.tipText}>{step.tip}</Text>
                                </View>
                            )}
                        </View>
                    )}
                </View>
            )}
        </View>
    );
});

// --- Sub-component: Question Accordion Card ---
interface QuestionItemProps {
    question: FaqQuestion;
    colors: AppColors;
    isDark: boolean;
    styles: ReturnType<typeof createStyles>;
    isExpanded: boolean;
    onToggle: () => void;
}

const QuestionItem = React.memo(function QuestionItem({
    question,
    colors,
    isDark,
    styles,
    isExpanded,
    onToggle,
}: QuestionItemProps) {
    return (
        <View style={[styles.questionCard, isExpanded && styles.questionCardExpanded]}>
            <TouchableOpacity 
                activeOpacity={0.7} 
                onPress={onToggle}
                style={styles.questionHeader}
            >
                <View style={{ flex: 1, paddingRight: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
                        {question.badge && (
                            <Chip 
                                compact 
                                style={[styles.questionBadge, { backgroundColor: isDark ? colors.surfaceVariant : '#f0f4ff' }]}
                                textStyle={{ fontSize: 10, fontWeight: '700', color: colors.primary }}
                            >
                                {question.badge}
                            </Chip>
                        )}
                    </View>
                    <Text style={styles.questionTitle}>{question.question}</Text>
                </View>
                <MaterialCommunityIcons 
                    name={isExpanded ? "chevron-up" : "chevron-down"} 
                    size={22} 
                    color={colors.textSecondary} 
                />
            </TouchableOpacity>

            {isExpanded && (
                <View style={styles.questionContent}>
                    {/* Summary Callout */}
                    <View style={styles.summaryCallout}>
                        <MaterialCommunityIcons name="information-outline" size={18} color={colors.primary} style={{ marginRight: 8, marginTop: 1 }} />
                        <Text style={styles.summaryCalloutText}>{question.summary}</Text>
                    </View>

                    {/* Step-by-Step Walkthrough */}
                    <Text style={styles.stepsSectionLabel}>Step-by-Step Guide:</Text>
                    {question.steps.map((step) => (
                        <StepItem 
                            key={step.id} 
                            step={step} 
                            colors={colors} 
                            isDark={isDark} 
                            styles={styles} 
                        />
                    ))}

                    {/* Additional Notes if any */}
                    {question.additionalNotes && question.additionalNotes.length > 0 && (
                        <View style={styles.additionalNotesBox}>
                            <Text style={styles.additionalNotesLabel}>Additional Information:</Text>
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

// --- Main HelpScreen Component ---
export default function HelpScreen({ navigation }: any) {
    const { colors, isDark } = useAppTheme();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [isTutorialVisible, setIsTutorialVisible] = useState(false);
    const [currentStepIndex, setCurrentStepIndex] = useState(0);

    // Search and filter states
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedSectionFilter, setSelectedSectionFilter] = useState<string>('ALL');

    // Section expanded state (default first section expanded)
    const [expandedSections, setExpandedSections] = useState<Set<string>>(new Set(['iou']));
    
    // Question expanded state
    const [expandedQuestions, setExpandedQuestions] = useState<Set<string>>(new Set(['iou-concept']));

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

    // Filtered sections and questions logic
    const filteredSections = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();

        return HELP_FAQ_SECTIONS.map((section) => {
            if (selectedSectionFilter !== 'ALL' && section.id !== selectedSectionFilter) {
                return null;
            }

            if (!query) {
                return section;
            }

            const sectionMatches = section.title.toLowerCase().includes(query) || section.description.toLowerCase().includes(query);

            const matchedQuestions = section.questions.filter((q) => {
                const qMatches = q.question.toLowerCase().includes(query) || q.summary.toLowerCase().includes(query) || q.badge?.toLowerCase().includes(query);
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
                    questions: sectionMatches ? section.questions : matchedQuestions
                };
            }

            return null;
        }).filter(Boolean) as FaqSection[];
    }, [searchQuery, selectedSectionFilter]);

    // Expand all matching when searching
    const handleSearchChange = (text: string) => {
        setSearchQuery(text);
        if (text.trim().length > 1) {
            // Expand all matched sections and questions automatically for convenience
            const matchedSecIds = new Set<string>();
            const matchedQIds = new Set<string>();
            const qLower = text.trim().toLowerCase();

            HELP_FAQ_SECTIONS.forEach((s) => {
                s.questions.forEach((q) => {
                    const match = q.question.toLowerCase().includes(qLower) || 
                        q.summary.toLowerCase().includes(qLower) ||
                        q.steps.some(st => st.title.toLowerCase().includes(qLower) || st.summary.toLowerCase().includes(qLower));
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
    };

    const handleNextStep = () => {
        if (currentStepIndex < tutorialSteps.length - 1) {
            setCurrentStepIndex(currentStepIndex + 1);
        } else {
            setIsTutorialVisible(false); 
            setCurrentStepIndex(0);
        }
    };

    const handleSkip = () => {
        setIsTutorialVisible(false);
    };

    const handleTryItNow = () => {
        setIsTutorialVisible(false);
        setTimeout(() => {
            navigation.navigate(tutorialSteps[currentStepIndex].screenRoute);
        }, 150);
    };

    return (
        <SafeAreaView style={styles.container}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                
                {/* Header Area */}
                <View style={styles.header}>
                    <Text variant="headlineMedium" style={{ fontWeight: 'bold', color: colors.text }}>Help Center</Text>
                    <Text variant="bodyMedium" style={{ color: colors.textSecondary, marginTop: 4 }}>
                        Everything you need to master your personal finances & IOU debts.
                    </Text>
                </View>

                {/* Search Bar */}
                <View style={styles.searchContainer}>
                    <PaperInput
                        placeholder="Search features, IOU, backups, etc..."
                        placeholderTextColor={colors.textMuted}
                        value={searchQuery}
                        onChangeText={handleSearchChange}
                        mode="outlined"
                        dense
                        left={<PaperInput.Icon icon="magnify" color={colors.textMuted} />}
                        right={searchQuery ? <PaperInput.Icon icon="close-circle-outline" onPress={() => handleSearchChange('')} color={colors.textMuted} /> : undefined}
                        outlineColor={colors.border}
                        activeOutlineColor={colors.primary}
                        style={styles.searchInput}
                        textColor={colors.text}
                    />
                </View>

                {/* Quick Section Filter Chips */}
                <ScrollView 
                    horizontal 
                    showsHorizontalScrollIndicator={false} 
                    contentContainerStyle={styles.filterChipScroll}
                >
                    <Chip
                        selected={selectedSectionFilter === 'ALL'}
                        onPress={() => setSelectedSectionFilter('ALL')}
                        style={[styles.filterChip, selectedSectionFilter === 'ALL' && styles.filterChipSelected]}
                        textStyle={[styles.filterChipText, selectedSectionFilter === 'ALL' && styles.filterChipTextSelected]}
                    >
                        All Topics
                    </Chip>
                    {HELP_FAQ_SECTIONS.map((sec) => {
                        const isSelected = selectedSectionFilter === sec.id;
                        return (
                            <Chip
                                key={sec.id}
                                selected={isSelected}
                                onPress={() => {
                                    setSelectedSectionFilter(sec.id);
                                    setExpandedSections(new Set([sec.id]));
                                }}
                                style={[styles.filterChip, isSelected && styles.filterChipSelected]}
                                textStyle={[styles.filterChipText, isSelected && styles.filterChipTextSelected]}
                                icon={() => <MaterialCommunityIcons name={sec.icon as any} size={14} color={isSelected ? colors.onPrimary : sec.color} />}
                            >
                                {sec.title.split(' ')[0]}
                            </Chip>
                        );
                    })}
                </ScrollView>

                {/* Visual Tutorial Card */}
                <Card 
                    style={[styles.tutorialCard, !TUTORIAL_READY && { opacity: 0.7, elevation: 0, backgroundColor: isDark ? colors.surfaceElevated : '#f9f9f9' }]} 
                    onPress={() => { if (TUTORIAL_READY) setIsTutorialVisible(true); }}
                >
                    <Card.Content style={styles.tutorialCardContent}>
                        <View style={[styles.tutorialIconBg, !TUTORIAL_READY && { backgroundColor: isDark ? colors.surfaceVariant : '#e0e0e0' }]}>
                            <MaterialCommunityIcons name="cellphone-play" size={30} color={TUTORIAL_READY ? colors.primary : colors.textMuted} />
                        </View>
                        <View style={{ flex: 1, marginLeft: 14 }}>
                            <Text variant="titleMedium" style={{ fontWeight: 'bold', color: TUTORIAL_READY ? colors.text : colors.textSecondary }}>
                                Visual App Tour
                            </Text>
                            <Text variant="bodySmall" style={{ color: colors.textMuted, marginTop: 2 }}>
                                {TUTORIAL_READY 
                                    ? (currentStepIndex > 0 ? `Resume tour (Step ${currentStepIndex + 1})` : "A quick, screenshot-guided tour of the app's features.")
                                    : "Interactive screenshot tour is in preparation!"
                                }
                            </Text>
                        </View>
                        
                        {TUTORIAL_READY ? (
                            <MaterialCommunityIcons name="chevron-right" size={24} color={colors.textMuted} />
                        ) : (
                            <Chip style={{ backgroundColor: colors.chipBg, borderRadius: 8 }} textStyle={{ fontSize: 10, color: colors.chipText, fontWeight: 'bold' }} compact>
                                SOON
                            </Chip>
                        )}
                    </Card.Content>
                </Card>

                {/* FAQ Sections Header */}
                <View style={styles.sectionHeaderRow}>
                    <Text variant="titleMedium" style={styles.sectionTitle}>
                        {searchQuery ? `Search Results (${filteredSections.reduce((acc, s) => acc + s.questions.length, 0)} questions)` : "Feature Guides & FAQs"}
                    </Text>
                </View>

                {/* Broader Sections List */}
                {filteredSections.length === 0 ? (
                    <View style={styles.noResultsBox}>
                        <MaterialCommunityIcons name="text-search" size={40} color={colors.textMuted} style={{ marginBottom: 10 }} />
                        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>No help topics found</Text>
                        <Text style={{ color: colors.textSecondary, textAlign: 'center', marginTop: 4 }}>
                            Try searching for something else like &quot;IOU&quot;, &quot;lend&quot;, &quot;borrow&quot;, &quot;backup&quot;, or &quot;transfer&quot;.
                        </Text>
                    </View>
                ) : (
                    filteredSections.map((section) => {
                        const isSectionExpanded = expandedSections.has(section.id);
                        return (
                            <View key={section.id} style={styles.sectionCard}>
                                {/* Section Header Accordion Trigger */}
                                <TouchableOpacity 
                                    activeOpacity={0.7}
                                    onPress={() => toggleSection(section.id)}
                                    style={styles.sectionCardHeader}
                                >
                                    <View style={[styles.sectionIconBox, { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : `${section.color}15` }]}>
                                        <MaterialCommunityIcons name={section.icon as any} size={24} color={section.color} />
                                    </View>
                                    <View style={{ flex: 1, paddingHorizontal: 12 }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                            <Text style={styles.sectionCardTitle}>{section.title}</Text>
                                        </View>
                                        <Text style={styles.sectionCardDesc} numberOfLines={isSectionExpanded ? undefined : 2}>
                                            {section.description}
                                        </Text>
                                    </View>
                                    <View style={{ alignItems: 'center' }}>
                                        <View style={[styles.questionCountBadge, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9' }]}>
                                            <Text style={styles.questionCountText}>{section.questions.length}</Text>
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
                                        <Divider style={{ backgroundColor: colors.divider, marginBottom: 12 }} />
                                        {section.questions.map((question) => (
                                            <QuestionItem
                                                key={question.id}
                                                question={question}
                                                colors={colors}
                                                isDark={isDark}
                                                styles={styles}
                                                isExpanded={expandedQuestions.has(question.id)}
                                                onToggle={() => toggleQuestion(question.id)}
                                            />
                                        ))}
                                    </View>
                                )}
                            </View>
                        );
                    })
                )}

                <View style={{ height: 60 }} />
            </ScrollView>

            {/* --- FULL SCREEN TUTORIAL MODAL --- */}
            {TUTORIAL_READY && (
                <Modal
                    visible={isTutorialVisible}
                    animationType="slide"
                    transparent={false}
                    onRequestClose={handleSkip}
                >
                    <View style={styles.modalContainer}>
                        
                        <View style={styles.modalHeader}>
                            <View style={styles.progressRow}>
                                {tutorialSteps.map((_, idx) => (
                                    <View key={idx} style={[styles.progressDot, currentStepIndex === idx && styles.progressDotActive]} />
                                ))}
                            </View>
                            <Button mode="text" textColor={colors.textSecondary} onPress={handleSkip}>Close</Button>
                        </View>

                        <View style={styles.imageContainer}>
                            <Image 
                                source={{ uri: tutorialSteps[currentStepIndex].image }} 
                                style={styles.tutorialImage}
                                resizeMode="contain"
                            />
                        </View>

                        <View style={styles.bottomBar}>
                            <Button 
                                mode="outlined" 
                                onPress={handleTryItNow} 
                                style={[styles.actionBtn, { borderColor: colors.border }]}
                                textColor={colors.text}
                            >
                                Try it now
                            </Button>
                            
                            <Button 
                                mode="contained" 
                                onPress={handleNextStep} 
                                style={styles.actionBtn}
                                buttonColor={colors.primary}
                                textColor={colors.onPrimary}
                            >
                                {currentStepIndex === tutorialSteps.length - 1 ? "Finish" : "Next"}
                            </Button>
                        </View>

                    </View>
                </Modal>
            )}

        </SafeAreaView>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 12 },
    
    searchContainer: { paddingHorizontal: 16, marginBottom: 12 },
    searchInput: { backgroundColor: colors.surfaceVariant, borderRadius: 12, fontSize: 14 },
    
    filterChipScroll: { paddingHorizontal: 16, paddingBottom: 16, gap: 8 },
    filterChip: { backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, height: 34 },
    filterChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
    filterChipText: { fontSize: 12, color: colors.textSecondary },
    filterChipTextSelected: { color: colors.onPrimary, fontWeight: '700' },

    tutorialCard: { marginHorizontal: 16, marginBottom: 20, backgroundColor: colors.card, borderRadius: 16, elevation: 1, borderWidth: isDark ? 1 : 0, borderColor: colors.cardBorder },
    tutorialCardContent: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
    tutorialIconBg: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    
    sectionHeaderRow: { paddingHorizontal: 20, marginBottom: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    sectionTitle: { fontWeight: '700', color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.8, fontSize: 12 },

    sectionCard: { marginHorizontal: 16, marginBottom: 14, backgroundColor: colors.card, borderRadius: 16, elevation: 1, borderWidth: isDark ? 1 : 0, borderColor: colors.cardBorder, overflow: 'hidden' },
    sectionCardHeader: { flexDirection: 'row', alignItems: 'center', padding: 14 },
    sectionIconBox: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    sectionCardTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
    sectionCardDesc: { fontSize: 12, color: colors.textSecondary, marginTop: 2, lineHeight: 16 },
    questionCountBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 12 },
    questionCountText: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
    sectionCardBody: { paddingHorizontal: 14, paddingBottom: 14 },

    questionCard: { backgroundColor: colors.surfaceVariant, borderRadius: 12, marginBottom: 10, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' },
    questionCardExpanded: { borderColor: colors.primary, borderWidth: 1.5 },
    questionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
    questionBadge: { height: 22, alignSelf: 'flex-start', marginBottom: 2 },
    questionTitle: { fontSize: 14, fontWeight: '700', color: colors.text, lineHeight: 20 },
    questionContent: { paddingHorizontal: 12, paddingBottom: 14 },

    summaryCallout: { flexDirection: 'row', backgroundColor: isDark ? 'rgba(99, 102, 241, 0.12)' : '#f0f4ff', padding: 10, borderRadius: 10, borderWidth: 1, borderColor: isDark ? 'rgba(99, 102, 241, 0.25)' : '#dbeafe', marginBottom: 14 },
    summaryCalloutText: { flex: 1, fontSize: 12.5, color: colors.text, lineHeight: 18 },

    stepsSectionLabel: { fontSize: 12, fontWeight: '700', color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 },

    stepContainer: { marginBottom: 12 },
    stepHeaderRow: { flexDirection: 'row', alignItems: 'flex-start' },
    stepNumberBadge: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
    stepNumberText: { color: colors.onPrimary, fontSize: 12, fontWeight: 'bold' },
    stepTitle: { fontSize: 13, fontWeight: '700', color: colors.text },
    stepSummary: { fontSize: 12, color: colors.textSecondary, marginTop: 2, lineHeight: 17 },

    stepDropdownBtn: { flexDirection: 'row', alignItems: 'center', paddingVertical: 5, paddingHorizontal: 10, borderRadius: 8, backgroundColor: isDark ? colors.surface : '#fff', borderWidth: 1, borderColor: colors.border, alignSelf: 'flex-start', marginTop: 4 },
    stepDropdownBtnActive: { borderColor: colors.primary, backgroundColor: isDark ? 'rgba(99, 102, 241, 0.15)' : '#f5f3ff' },
    stepDropdownBtnText: { fontSize: 11, fontWeight: '600', color: colors.primary },

    stepDetailsCard: { marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: isDark ? colors.surface : '#ffffff', borderWidth: 1, borderColor: colors.border },
    stepSectionBlock: { marginBottom: 8 },
    stepSectionHeader: { fontSize: 11, fontWeight: '700', color: colors.textSecondary, marginBottom: 4 },
    bulletRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 4 },
    bulletText: { flex: 1, fontSize: 12, color: colors.text, lineHeight: 17 },

    exampleBox: { backgroundColor: isDark ? 'rgba(56, 189, 248, 0.1)' : '#f0f9ff', padding: 8, borderRadius: 8, borderWidth: 1, borderColor: isDark ? '#0284c7' : '#bae6fd', marginTop: 6 },
    exampleHeader: { fontSize: 11, fontWeight: '700', color: isDark ? '#38bdf8' : '#0369a1' },
    exampleText: { fontSize: 11.5, color: colors.text, lineHeight: 16 },

    noteBox: { backgroundColor: isDark ? 'rgba(251, 146, 60, 0.1)' : '#fff7ed', padding: 8, borderRadius: 8, borderWidth: 1, borderColor: isDark ? '#ea580c' : '#fed7aa', marginTop: 6 },
    noteHeader: { fontSize: 11, fontWeight: '700', color: isDark ? '#fb923c' : '#c2410c' },
    noteText: { fontSize: 11.5, color: colors.text, lineHeight: 16 },

    tipBox: { backgroundColor: isDark ? 'rgba(99, 102, 241, 0.1)' : '#f5f3ff', padding: 8, borderRadius: 8, borderWidth: 1, borderColor: isDark ? '#6366f1' : '#ddd6fe', marginTop: 6 },
    tipHeader: { fontSize: 11, fontWeight: '700', color: colors.primary },
    tipText: { fontSize: 11.5, color: colors.text, lineHeight: 16 },

    additionalNotesBox: { marginTop: 8, padding: 10, borderRadius: 8, backgroundColor: isDark ? colors.surface : '#fafafa', borderWidth: 1, borderColor: colors.border },
    additionalNotesLabel: { fontSize: 11, fontWeight: '700', color: colors.textSecondary, marginBottom: 4 },
    additionalNoteText: { fontSize: 11.5, color: colors.textSecondary, lineHeight: 17, marginBottom: 2 },

    noResultsBox: { padding: 32, alignItems: 'center', justifyContent: 'center' },

    modalContainer: { flex: 1, backgroundColor: colors.background }, 
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 50, paddingBottom: 10, zIndex: 10 },
    
    progressRow: { flexDirection: 'row', gap: 8 },
    progressDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: isDark ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.2)' },
    progressDotActive: { width: 24, backgroundColor: colors.primary },
    
    imageContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
    tutorialImage: { width: width, height: height * 0.75 },
    
    bottomBar: { 
        flexDirection: 'row', 
        justifyContent: 'space-between', 
        padding: 24, 
        paddingBottom: 40,
        backgroundColor: colors.surfaceVariant,
        borderTopWidth: 1,
        borderTopColor: colors.border
    },
    actionBtn: { flex: 0.48, paddingVertical: 4, borderRadius: 12 }
});