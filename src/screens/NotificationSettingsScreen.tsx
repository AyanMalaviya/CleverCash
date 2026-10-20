// src/screens/NotificationSettingsScreen.tsx
import React, { useState, useEffect, useMemo } from 'react';
import { StyleSheet, View, ScrollView, Alert } from 'react-native';
import { Card, Text, Switch, Divider, Button } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { isBudgetAlertsEnabled, setBudgetAlertsEnabled } from '../services/BudgetAlertService';
import { isQuickActionsEnabled, setQuickActionsEnabled } from '../services/QuickActionService';
import { AppIcon3D } from '../components/AppIcon3D';

export default function NotificationSettingsScreen({ navigation }: any) {
    const insets = useSafeAreaInsets();
    const { colors, isDark } = useAppTheme();
    const { t } = useLanguage();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [budgetAlertsActive, setBudgetAlertsActive] = useState(true);
    const [quickActionsActive, setQuickActionsActive] = useState(false);
    const [isTestingNotification, setIsTestingNotification] = useState(false);

    useEffect(() => {
        const load = async () => {
            const [savedBudget, savedQuick] = await Promise.all([
                isBudgetAlertsEnabled(),
                isQuickActionsEnabled(),
            ]);
            setBudgetAlertsActive(savedBudget);
            setQuickActionsActive(savedQuick);
        };
        load();
    }, []);

    const handleToggleBudgetAlerts = async (val: boolean) => {
        setBudgetAlertsActive(val);
        await setBudgetAlertsEnabled(val);
    };

    const handleToggleQuickActions = async (val: boolean) => {
        setQuickActionsActive(val);
        await setQuickActionsEnabled(val);
    };

    const handleTestNotification = async () => {
        try {
            setIsTestingNotification(true);
            const { status } = await Notifications.getPermissionsAsync();
            if (status !== 'granted') {
                const req = await Notifications.requestPermissionsAsync();
                if (req.status !== 'granted') {
                    Alert.alert(
                        "Permission Required", 
                        "Notification permissions are disabled on your device. Please enable notifications in Android Settings for CleverCash."
                    );
                    setIsTestingNotification(false);
                    return;
                }
            }

            await Notifications.scheduleNotificationAsync({
                content: {
                    title: "🔔 CleverCash Sample Alert",
                    body: "Notifications and sound alerts are working properly on your phone!",
                    data: { test: true },
                    sound: true,
                },
                trigger: null,
            });

            Alert.alert("Sample Notification Sent", "A test notification was sent. Check your notification panel to see how it looks!");
        } catch (e: any) {
            Alert.alert("Notification Error", e?.message || "Failed to trigger test notification.");
        } finally {
            setIsTestingNotification(false);
        }
    };

    return (
        <ScrollView
            style={styles.container}
            contentContainerStyle={[styles.contentContainer, { paddingBottom: insets.bottom + 40 }]}
            showsVerticalScrollIndicator={false}
        >
            {/* Hero / Overview Card */}
            <Card style={[styles.card, styles.heroCard, { backgroundColor: isDark ? colors.surfaceVariant : '#eff6ff' }]}>
                <View style={styles.heroRow}>
                    <AppIcon3D name="bell" size="large" />
                    <View style={{ flex: 1, marginLeft: 14 }}>
                        <Text style={[styles.heroTitle, { color: colors.text }]}>
                            Smart Alerts & Reminders
                        </Text>
                        <Text style={[styles.heroSubtitle, { color: colors.textSecondary }]}>
                            Stay on top of monthly budgets and scheduled payment reminders
                        </Text>
                    </View>
                </View>
            </Card>

            {/* Budget Overspending Alerts */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('notifications.budgetAlerts')}</Text>
            </View>

            <Card style={styles.card}>
                <View style={styles.settingItemRow}>
                    <AppIcon3D name="budget" size="small" customColor={colors.success} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('notifications.budgetAlerts')}</Text>
                        <Text style={styles.settingSubtitle}>{t('notifications.budgetAlertsDesc')}</Text>
                    </View>
                    <Switch
                        value={budgetAlertsActive}
                        onValueChange={handleToggleBudgetAlerts}
                        color={colors.primary}
                    />
                </View>

                <Divider style={styles.divider} />

                <View style={styles.settingItemRow}>
                    <AppIcon3D name="alert" size="small" customColor="#d97706" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>Threshold Indicators</Text>
                        <Text style={styles.settingSubtitle}>
                            • 80% spent: Amber caution warning{"\n"}
                            • 100% exceeded: Red overspending alert
                        </Text>
                    </View>
                </View>
            </Card>

            {/* Quick Access Notification Bar */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>NOTIFICATION SHADE LOGGING</Text>
            </View>

            <Card style={styles.card}>
                <View style={styles.settingItemRow}>
                    <AppIcon3D name="credit" size="small" customColor={colors.primary} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('notifications.quickActions')}</Text>
                        <Text style={styles.settingSubtitle}>{t('notifications.quickActionsDesc')}</Text>
                    </View>
                    <Switch
                        value={quickActionsActive}
                        onValueChange={handleToggleQuickActions}
                        color={colors.primary}
                    />
                </View>
            </Card>

            {/* Notification Preview & Test */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>NOTIFICATION PREVIEW</Text>
            </View>

            <Card style={styles.card}>
                <View style={{ padding: 16 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                        <View style={{ marginRight: 10 }}>
                            <AppIcon3D name="bell" size="small" customColor={colors.success} />
                        </View>
                        <Text style={styles.settingTitle}>Test Alerts on This Device</Text>
                    </View>
                    <Text style={[styles.settingSubtitle, { marginBottom: 16, lineHeight: 20 }]}>
                        Send a sample notification to your device to preview how alerts and sounds will appear when you receive budget limit warnings and payment reminders.
                    </Text>
                    <Button
                        mode="contained"
                        icon="bell-ring"
                        loading={isTestingNotification}
                        disabled={isTestingNotification}
                        onPress={handleTestNotification}
                        buttonColor={colors.primary}
                        textColor={colors.onPrimary}
                        style={{ borderRadius: 12 }}
                    >
                        Send Sample Notification
                    </Button>
                </View>
            </Card>
        </ScrollView>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    contentContainer: {
        paddingTop: 12,
    },
    heroCard: {
        marginHorizontal: 16,
        padding: 16,
        borderRadius: 20,
    },
    heroRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    heroIconBox: {
        width: 50,
        height: 50,
        borderRadius: 25,
        alignItems: 'center',
        justifyContent: 'center',
    },
    heroTitle: {
        fontSize: 16,
        fontWeight: '800',
    },
    heroSubtitle: {
        fontSize: 12,
        marginTop: 3,
        lineHeight: 16,
    },
    sectionHeaderArea: {
        paddingHorizontal: 20,
        paddingTop: 18,
        paddingBottom: 8,
    },
    sectionHeaderText: {
        color: colors.textSecondary,
        fontWeight: 'bold',
        fontSize: 11,
        textTransform: 'uppercase',
        letterSpacing: 1,
    },
    card: {
        marginHorizontal: 16,
        borderRadius: 18,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: isDark ? colors.border : '#e2e8f0',
        elevation: 1,
        overflow: 'hidden',
    },
    settingItemRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    iconBox: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    settingTitle: {
        fontSize: 14,
        fontWeight: '700',
        color: colors.text,
    },
    settingSubtitle: {
        fontSize: 11.5,
        color: colors.textSecondary,
        marginTop: 2,
        lineHeight: 15,
    },
    divider: {
        marginHorizontal: 16,
        backgroundColor: isDark ? colors.border : '#f1f5f9',
    },
});

