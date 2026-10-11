// src/screens/HelpScreen.tsx
import React, { useState, useMemo } from 'react';
import { View, StyleSheet, ScrollView, Modal, Image, Dimensions, SafeAreaView } from 'react-native';
import { Text, List, Divider, Button, Card, Chip } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme, AppColors } from '../context/ThemeContext';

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

export default function HelpScreen({ navigation }: any) {
    const { colors, isDark } = useAppTheme();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [isTutorialVisible, setIsTutorialVisible] = useState(false);
    const [currentStepIndex, setCurrentStepIndex] = useState(0);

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
            <ScrollView showsVerticalScrollIndicator={false}>
                
                <View style={styles.header}>
                    <Text variant="headlineMedium" style={{ fontWeight: 'bold', color: colors.text }}>Help Center</Text>
                    <Text variant="bodyMedium" style={{ color: colors.textSecondary, marginTop: 4 }}>Everything you need to master your finances.</Text>
                </View>

                {/* --- 1. THE VISUAL TUTORIAL TRIGGER (WITH COMING SOON LOGIC) --- */}
                <Card 
                    style={[styles.tutorialCard, !TUTORIAL_READY && { opacity: 0.7, elevation: 0, backgroundColor: isDark ? colors.surfaceElevated : '#f9f9f9' }]} 
                    onPress={() => { if (TUTORIAL_READY) setIsTutorialVisible(true); }}
                >
                    <Card.Content style={styles.tutorialCardContent}>
                        <View style={[styles.tutorialIconBg, !TUTORIAL_READY && { backgroundColor: isDark ? colors.surfaceVariant : '#e0e0e0' }]}>
                            <MaterialCommunityIcons name="cellphone-play" size={32} color={TUTORIAL_READY ? colors.primary : colors.textMuted} />
                        </View>
                        <View style={{ flex: 1, marginLeft: 16 }}>
                            <Text variant="titleMedium" style={{ fontWeight: 'bold', color: TUTORIAL_READY ? colors.text : colors.textSecondary }}>
                                Visual App Tour
                            </Text>
                            <Text variant="bodySmall" style={{ color: colors.textMuted, marginTop: 2 }}>
                                {TUTORIAL_READY 
                                    ? (currentStepIndex > 0 ? `Resume tour (Step ${currentStepIndex + 1})` : "A quick, screenshot-guided tour of the app's features.")
                                    : "We are putting the final touches on our interactive tour!"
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

                {/* --- 2. FAQ ACCORDIONS --- */}
                <Text variant="titleMedium" style={styles.sectionTitle}>Frequently Asked Questions</Text>
                
                <List.Section style={styles.accordionSection}>
                    
                    <List.Accordion 
                        title="How to add a transaction" 
                        left={props => <List.Icon {...props} icon="plus-circle-outline" color="#34c759" />}
                        titleStyle={{ fontWeight: '600', color: colors.text }}
                        style={{ backgroundColor: colors.card }}
                    >
                        <View style={styles.accordionContent}>
                            <Text style={styles.helpText}>{'1. Tap the big floating "+" button on the Dashboard.'}</Text>
                            <Text style={styles.helpText}>2. Choose whether it is an Income or Expense at the top.</Text>
                            <Text style={styles.helpText}>{'3. Enter the amount and a title (e.g., "Starbucks").'}</Text>
                            <Text style={styles.helpText}>4. Select an account. Our AI will automatically guess the category for you!</Text>
                        </View>
                    </List.Accordion>
                    <Divider style={{ backgroundColor: colors.divider }} />

                    <List.Accordion 
                        title="How to add a new account" 
                        left={props => <List.Icon {...props} icon="wallet-outline" color="#6200ee" />}
                        titleStyle={{ fontWeight: '600', color: colors.text }}
                        style={{ backgroundColor: colors.card }}
                    >
                        <View style={styles.accordionContent}>
                            <Text style={styles.helpText}>{'1. Go to the "Manage" or "Accounts" tab.'}</Text>
                            <Text style={styles.helpText}>{'2. Tap "Add Account".'}</Text>
                            <Text style={styles.helpText}>3. Choose a type (Bank, Cash, Credit, or IOU).</Text>
                            <Text style={styles.helpText}>4. Enter the current starting balance of that account to keep your records accurate.</Text>
                        </View>
                    </List.Accordion>
                    <Divider style={{ backgroundColor: colors.divider }} />

                    <List.Accordion 
                        title="How to transfer money" 
                        left={props => <List.Icon {...props} icon="swap-horizontal" color="#ff9800" />}
                        titleStyle={{ fontWeight: '600', color: colors.text }}
                        style={{ backgroundColor: colors.card }}
                    >
                        <View style={styles.accordionContent}>
                            <Text style={styles.helpText}>Use a Transfer when moving money between your own accounts (like withdrawing ATM cash from your Bank).</Text>
                            <Text style={styles.helpText}>{'1. Tap the "Transfer" button on the Dashboard.'}</Text>
                            <Text style={styles.helpText}>{'2. Select the "From" account and the "To" account.'}</Text>
                            <Text style={styles.helpText}>{'3. Enter the amount. This automatically deducts from one and adds to the other without treating it as a true "Expense" in your analytics!'}</Text>
                        </View>
                    </List.Accordion>
                    <Divider style={{ backgroundColor: colors.divider }} />

                    <List.Accordion 
                        title="How to filter analytics data" 
                        left={props => <List.Icon {...props} icon="filter-variant" color="#03dac6" />}
                        titleStyle={{ fontWeight: '600', color: colors.text }}
                        style={{ backgroundColor: colors.card }}
                    >
                        <View style={styles.accordionContent}>
                            <Text style={styles.helpText}>1. Navigate to the Analytics screen.</Text>
                            <Text style={styles.helpText}>{'2. Tap the input box under "Analyze the last X days".'}</Text>
                            <Text style={styles.helpText}>3. Type any number (like 7, 30, or 365) to instantly generate charts strictly for that time period.</Text>
                        </View>
                    </List.Accordion>
                    <Divider style={{ backgroundColor: colors.divider }} />

                    <List.Accordion 
                        title="Managing, editing, or deleting" 
                        left={props => <List.Icon {...props} icon="pencil-outline" color="#ff3b30" />}
                        titleStyle={{ fontWeight: '600', color: colors.text }}
                        style={{ backgroundColor: colors.card }}
                    >
                        <View style={styles.accordionContent}>
                            <Text style={styles.helpText}>• <Text style={{ fontWeight: 'bold' }}>Transactions</Text>: Tap any transaction on the Dashboard ledger to open its details, then click Edit or the Trash Can icon.</Text>
                            <Text style={styles.helpText}>• <Text style={{ fontWeight: 'bold' }}>Accounts</Text>: Go to the Accounts management screen, tap an account, and edit its balance or delete it entirely.</Text>
                            <Text style={styles.helpText}>• <Text style={{ fontWeight: 'bold' }}>Categories</Text>: Go to Settings → Manage Categories to create custom colors, icons, or delete old ones.</Text>
                        </View>
                    </List.Accordion>

                </List.Section>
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
    header: { padding: 24, paddingBottom: 16 },
    
    tutorialCard: { marginHorizontal: 16, marginBottom: 24, backgroundColor: colors.card, borderRadius: 16, elevation: 2, borderWidth: isDark ? 1 : 0, borderColor: colors.cardBorder },
    tutorialCardContent: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
    tutorialIconBg: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    
    sectionTitle: { paddingHorizontal: 20, marginBottom: 8, fontWeight: 'bold', color: colors.textSecondary },
    accordionSection: { backgroundColor: colors.card, marginHorizontal: 16, borderRadius: 16, overflow: 'hidden', elevation: 1, borderWidth: isDark ? 1 : 0, borderColor: colors.cardBorder },
    accordionContent: { padding: 16, backgroundColor: colors.surfaceVariant, borderTopWidth: 1, borderTopColor: colors.border },
    helpText: { fontSize: 14, color: colors.textSecondary, marginBottom: 12, lineHeight: 22 },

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