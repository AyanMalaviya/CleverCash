// src/screens/NotificationSettingsScreen.tsx
import React, { useState, useEffect, useMemo } from 'react';
import { StyleSheet, View, ScrollView, Alert, Linking } from 'react-native';
import { Card, Text, Switch, Divider, Button } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import * as Clipboard from 'expo-clipboard';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { isBudgetAlertsEnabled, setBudgetAlertsEnabled } from '../services/BudgetAlertService';
import { isQuickActionsEnabled, setQuickActionsEnabled } from '../services/QuickActionService';
import {
    isSalaryReminderEnabled,
    setSalaryReminderEnabled,
    triggerTestSalaryNotification,
} from '../services/NotificationService';
import {
    checkAppUpdate,
    triggerTestUpdateNotification,
} from '../services/UpdateService';
import {
    getCachedPushTokens,
    registerForPushNotificationsAsync,
    syncPushTokenWithBackend,
} from '../services/PushNotificationService';
import { AppIcon3D } from '../components/AppIcon3D';

export default function NotificationSettingsScreen({ navigation }: any) {
    const insets = useSafeAreaInsets();
    const { colors, isDark } = useAppTheme();
    const { t } = useLanguage();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [budgetAlertsActive, setBudgetAlertsActive] = useState(true);
    const [quickActionsActive, setQuickActionsActive] = useState(false);
    const [salaryReminderActive, setSalaryReminderActive] = useState(true);
    const [isTestingSalary, setIsTestingSalary] = useState(false);
    const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
    const [isTestingUpdate, setIsTestingUpdate] = useState(false);
    const [isTestingNotification, setIsTestingNotification] = useState(false);
    const [expoPushToken, setExpoPushToken] = useState<string | null>(null);
    const [fcmToken, setFcmToken] = useState<string | null>(null);
    const [isSyncingPush, setIsSyncingPush] = useState(false);

    useEffect(() => {
        const load = async () => {
            const [savedBudget, savedQuick, savedSalary, tokens] = await Promise.all([
                isBudgetAlertsEnabled(),
                isQuickActionsEnabled(),
                isSalaryReminderEnabled(),
                getCachedPushTokens(),
            ]);
            setBudgetAlertsActive(savedBudget);
            setQuickActionsActive(savedQuick);
            setSalaryReminderActive(savedSalary);
            setExpoPushToken(tokens.expoPushToken);
            setFcmToken(tokens.fcmToken);
        };
        load();
    }, []);

    const handleToggleSalaryReminder = async (val: boolean) => {
        if (val) {
            const perm = await Notifications.getPermissionsAsync();
            let status = perm.status;
            if (status !== 'granted') {
                const req = await Notifications.requestPermissionsAsync();
                status = req.status;
            }
            if (status !== 'granted') {
                Alert.alert(
                    "Enable Notifications",
                    "Notification permissions are disabled in system settings. Tap 'Open Settings' to enable notifications for CleverCash.",
                    [
                        { text: "Cancel", style: "cancel" },
                        { text: "Open Settings", onPress: () => Linking.openSettings().catch(() => {}) }
                    ]
                );
                return;
            }
        }
        setSalaryReminderActive(val);
        await setSalaryReminderEnabled(val);
    };

    const handleLogSalaryNow = () => {
        navigation.navigate('AddTransaction', {
            prefilledType: 'INCOME',
            prefilledTitle: 'Salary',
            title: 'Salary',
            type: 'INCOME',
        });
    };

    const handleTestSalaryNotification = async () => {
        try {
            setIsTestingSalary(true);
            const perm = await Notifications.getPermissionsAsync();
            let status = perm.status;
            if (status !== 'granted') {
                const req = await Notifications.requestPermissionsAsync();
                status = req.status;
                if (status !== 'granted') {
                    Alert.alert(
                        "Permission Required",
                        "Notification permissions are disabled for CleverCash in system settings. Tap 'Open Settings' to enable them.",
                        [
                            { text: "Cancel", style: "cancel" },
                            { text: "Open Settings", onPress: () => Linking.openSettings().catch(() => {}) }
                        ]
                    );
                    return;
                }
            }
            await triggerTestSalaryNotification();
            Alert.alert(
                "Salary Alert Preview Sent! 💰",
                "Check your notification shade! You can tap '+ Log Salary' directly on the notification to quick-add your salary."
            );
        } catch (e: any) {
            Alert.alert("Notification Error", e?.message || "Failed to trigger salary reminder.");
        } finally {
            setIsTestingSalary(false);
        }
    };

    const handleCheckForUpdates = async () => {
        try {
            setIsCheckingUpdate(true);
            await checkAppUpdate(true);
        } finally {
            setIsCheckingUpdate(false);
        }
    };

    const handleTestUpdateNotification = async () => {
        try {
            setIsTestingUpdate(true);
            const perm = await Notifications.getPermissionsAsync();
            let status = perm.status;
            if (status !== 'granted') {
                const req = await Notifications.requestPermissionsAsync();
                status = req.status;
                if (status !== 'granted') {
                    Alert.alert(
                        "Permission Required",
                        "Notification permissions are disabled for CleverCash in system settings. Tap 'Open Settings' to enable them.",
                        [
                            { text: "Cancel", style: "cancel" },
                            { text: "Open Settings", onPress: () => Linking.openSettings().catch(() => {}) }
                        ]
                    );
                    return;
                }
            }
            await triggerTestUpdateNotification();
            Alert.alert(
                "Update Alert Preview Sent! 🚀",
                "Check your notification panel to see how new version release notifications appear."
            );
        } catch (e: any) {
            Alert.alert("Notification Error", e?.message || "Failed to trigger update notification.");
        } finally {
            setIsTestingUpdate(false);
        }
    };

    const handleToggleBudgetAlerts = async (val: boolean) => {
        if (val) {
            const perm = await Notifications.getPermissionsAsync();
            let status = perm.status;
            if (status !== 'granted') {
                const req = await Notifications.requestPermissionsAsync();
                status = req.status;
            }
            if (status !== 'granted') {
                Alert.alert(
                    "Enable Notifications",
                    "Notification permissions are disabled in system settings. Tap 'Open Settings' to enable notifications for CleverCash.",
                    [
                        { text: "Cancel", style: "cancel" },
                        { text: "Open Settings", onPress: () => Linking.openSettings().catch(() => {}) }
                    ]
                );
                return;
            }
        }
        setBudgetAlertsActive(val);
        await setBudgetAlertsEnabled(val);
    };

    const handleToggleQuickActions = async (val: boolean) => {
        setQuickActionsActive(val);
        await setQuickActionsEnabled(val);
    };

    const handleCopyPushToken = async () => {
        const tokenToCopy = expoPushToken || fcmToken;
        if (!tokenToCopy) {
            Alert.alert(
                'No Push Token Found',
                'Please tap "Sync Push Service" to register your device token first.'
            );
            return;
        }
        await Clipboard.setStringAsync(tokenToCopy);
        Alert.alert(
            'Push Token Copied! 📋',
            'Your device push token has been copied to clipboard. You can paste it into backend scripts or the Expo Push tool to send notifications to this phone.'
        );
    };

    const handleSyncPushRegistration = async () => {
        setIsSyncingPush(true);
        try {
            const reg = await registerForPushNotificationsAsync();
            if (reg.success) {
                await syncPushTokenWithBackend();
                setExpoPushToken(reg.expoPushToken);
                setFcmToken(reg.fcmToken);
                Alert.alert(
                    'Push Service Active! ✅',
                    'Your device token has been successfully registered and synced with the backend cloud.'
                );
            } else {
                Alert.alert(
                    'Push Registration Incomplete',
                    reg.error || 'Please grant notification permissions in Android settings.'
                );
            }
        } catch (err: any) {
            Alert.alert('Error', err?.message || 'Failed to sync push token.');
        } finally {
            setIsSyncingPush(false);
        }
    };

    const handleTestNotification = async () => {
        try {
            setIsTestingNotification(true);
            const perm = await Notifications.getPermissionsAsync();
            let status = perm.status;
            if (status !== 'granted') {
                const req = await Notifications.requestPermissionsAsync();
                status = req.status;
                if (status !== 'granted') {
                    Alert.alert(
                        "Permission Required", 
                        "Notification permissions are disabled for CleverCash in system settings. Tap 'Open Settings' to enable them.",
                        [
                            { text: "Cancel", style: "cancel" },
                            { text: "Open Settings", onPress: () => Linking.openSettings().catch(() => {}) }
                        ]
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

            {/* Monthly Salary Reminder (1st of Month) */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>MONTHLY SALARY REMINDER</Text>
            </View>

            <Card style={styles.card}>
                <View style={styles.settingItemRow}>
                    <AppIcon3D name="cash" size="small" customColor="#10b981" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('notifications.salaryReminder')}</Text>
                        <Text style={styles.settingSubtitle}>{t('notifications.salaryReminderDesc')}</Text>
                    </View>
                    <Switch
                        value={salaryReminderActive}
                        onValueChange={handleToggleSalaryReminder}
                        color="#10b981"
                    />
                </View>

                <Divider style={styles.divider} />

                <View style={{ padding: 14 }}>
                    <Text style={[styles.settingSubtitle, { marginBottom: 12, lineHeight: 18 }]}>
                        ⚡ Quick Function: Received your salary or bonus? Tap below to record your income immediately, or test the notification preview.
                    </Text>

                    <View style={{ flexDirection: 'row', gap: 10 }}>
                        <Button
                            mode="contained"
                            icon="plus-circle"
                            onPress={handleLogSalaryNow}
                            buttonColor="#10b981"
                            textColor="#ffffff"
                            style={{ flex: 1.2, borderRadius: 12 }}
                            contentStyle={{ height: 42 }}
                        >
                            {t('notifications.logSalaryNow')}
                        </Button>
                        <Button
                            mode="outlined"
                            icon="bell-ring-outline"
                            loading={isTestingSalary}
                            disabled={isTestingSalary}
                            onPress={handleTestSalaryNotification}
                            textColor="#10b981"
                            style={{ flex: 1, borderRadius: 12, borderColor: '#10b981' }}
                            contentStyle={{ height: 42 }}
                        >
                            {t('notifications.previewSalary')}
                        </Button>
                    </View>
                </View>
            </Card>

            {/* App Release & Over-The-Air Update Notifications */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>APP UPDATE NOTIFICATIONS</Text>
            </View>

            <Card style={styles.card}>
                <View style={styles.settingItemRow}>
                    <AppIcon3D name="update" size="small" customColor="#6366f1" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('notifications.updateAlerts')}</Text>
                        <Text style={styles.settingSubtitle}>{t('notifications.updateAlertsDesc')}</Text>
                    </View>
                    <View style={{ backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : 'rgba(99, 102, 241, 0.1)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#6366f1' }}>Active</Text>
                    </View>
                </View>

                <Divider style={styles.divider} />

                <View style={{ padding: 14 }}>
                    <Text style={[styles.settingSubtitle, { marginBottom: 12, lineHeight: 18 }]}>
                        You will automatically receive an alert in your notification bar whenever an Over-The-Air or APK update is released.
                    </Text>

                    <View style={{ flexDirection: 'row', gap: 10 }}>
                        <Button
                            mode="contained-tonal"
                            icon="refresh"
                            loading={isCheckingUpdate}
                            disabled={isCheckingUpdate}
                            onPress={handleCheckForUpdates}
                            buttonColor={isDark ? 'rgba(99, 102, 241, 0.2)' : 'rgba(99, 102, 241, 0.15)'}
                            textColor="#6366f1"
                            style={{ flex: 1.2, borderRadius: 12 }}
                            contentStyle={{ height: 42 }}
                        >
                            Check Updates
                        </Button>
                        <Button
                            mode="outlined"
                            icon="bell-ring-outline"
                            loading={isTestingUpdate}
                            disabled={isTestingUpdate}
                            onPress={handleTestUpdateNotification}
                            textColor="#6366f1"
                            style={{ flex: 1, borderRadius: 12, borderColor: '#6366f1' }}
                            contentStyle={{ height: 42 }}
                        >
                            Preview Alert
                        </Button>
                    </View>
                </View>
            </Card>

            {/* Remote Push Notifications (FCM / Backend) */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>REMOTE PUSH NOTIFICATIONS (FCM / BACKEND)</Text>
            </View>

            <Card style={styles.card}>
                <View style={{ padding: 16 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                        <View style={{ marginRight: 10 }}>
                            <AppIcon3D name="bell" size="small" customColor="#8b5cf6" />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.settingTitle}>Backend Cloud Notifications (FCM v1)</Text>
                            <Text style={{ fontSize: 11, color: expoPushToken ? '#10b981' : '#f59e0b', fontWeight: '700', marginTop: 2 }}>
                                {expoPushToken ? '● Push Service Connected & Active' : '○ Push Token Not Yet Synced'}
                            </Text>
                        </View>
                    </View>

                    <Text style={[styles.settingSubtitle, { marginBottom: 14, lineHeight: 18 }]}>
                        CleverCash supports backend-driven push notifications via Firebase Cloud Messaging (FCM v1) and Expo EAS. You can receive official announcements, group split updates, and reminders even when the app is completely closed.
                    </Text>

                    {expoPushToken ? (
                        <View style={{ backgroundColor: isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)', padding: 10, borderRadius: 10, marginBottom: 14, borderWidth: 1, borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.08)' }}>
                            <Text style={{ fontSize: 10, color: colors.textSecondary, marginBottom: 4, fontWeight: '700' }}>
                                EXPO PUSH TOKEN:
                            </Text>
                            <Text numberOfLines={2} ellipsizeMode="middle" style={{ fontSize: 11, fontFamily: 'monospace', color: colors.text }}>
                                {expoPushToken}
                            </Text>
                        </View>
                    ) : null}

                    <View style={{ flexDirection: 'row', gap: 10 }}>
                        <Button
                            mode="outlined"
                            icon="content-copy"
                            onPress={handleCopyPushToken}
                            textColor={colors.primary}
                            style={{ flex: 1, borderRadius: 12, borderColor: colors.primary }}
                        >
                            Copy Token
                        </Button>
                        <Button
                            mode="contained-tonal"
                            icon="sync"
                            loading={isSyncingPush}
                            disabled={isSyncingPush}
                            onPress={handleSyncPushRegistration}
                            buttonColor={isDark ? 'rgba(139, 92, 246, 0.2)' : 'rgba(139, 92, 246, 0.15)'}
                            textColor="#8b5cf6"
                            style={{ flex: 1, borderRadius: 12 }}
                        >
                            Sync Push
                        </Button>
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
                <Text style={styles.sectionHeaderText}>LOCAL PREVIEW TEST</Text>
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
