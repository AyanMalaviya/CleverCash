// src/screens/NotificationSettingsScreen.tsx
import React, { useState, useEffect, useMemo } from 'react';
import { StyleSheet, View, ScrollView, Alert, Linking, TouchableOpacity, Platform } from 'react-native';
import { Card, Text, Switch, Divider, Button, Portal, Modal, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import * as Clipboard from 'expo-clipboard';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { isBudgetAlertsEnabled, setBudgetAlertsEnabled } from '../services/BudgetAlertService';
import { isQuickActionsEnabled, setQuickActionsEnabled } from '../services/QuickActionService';
import {
    SalaryReminderConfig,
    DEFAULT_SALARY_REMINDER_CONFIG,
    getSalaryReminderConfig,
    saveSalaryReminderConfig,
    triggerTestSalaryNotification,
    getDayOrdinal,
    formatReminderTime,
} from '../services/NotificationService';
import {
    isUpdateNotificationsEnabled,
    setUpdateNotificationsEnabled,
    checkAppUpdate,
    triggerTestUpdateNotification,
} from '../services/UpdateService';
import {
    getCachedPushTokens,
    registerForPushNotificationsAsync,
    syncPushTokenWithBackend,
} from '../services/PushNotificationService';
import { AppIcon3D } from '../components/AppIcon3D';

const QUICK_PAYDAY_PRESETS = [1, 5, 7, 10, 15, 20, 25, 28, 30, 31];
const QUICK_TIME_PRESETS = [
    { label: '8:00 AM (Morning)', hour: 8, minute: 0 },
    { label: '9:00 AM (Default)', hour: 9, minute: 0 },
    { label: '1:00 PM (Afternoon)', hour: 13, minute: 0 },
    { label: '6:00 PM (Evening)', hour: 18, minute: 0 },
    { label: '8:00 PM (Night)', hour: 20, minute: 0 },
];
const QUICK_LABEL_PRESETS = ['Salary', 'Stipend', 'Pension', 'Allowance', 'Freelance'];

export default function NotificationSettingsScreen({ navigation }: any) {
    const insets = useSafeAreaInsets();
    const { colors, isDark } = useAppTheme();
    const { t } = useLanguage();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [budgetAlertsActive, setBudgetAlertsActive] = useState(true);
    const [quickActionsActive, setQuickActionsActive] = useState(false);
    const [salaryConfig, setSalaryConfig] = useState<SalaryReminderConfig>(DEFAULT_SALARY_REMINDER_CONFIG);
    const [updateAlertsActive, setUpdateAlertsActive] = useState(true);

    const [isTestingSalary, setIsTestingSalary] = useState(false);
    const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
    const [isTestingUpdate, setIsTestingUpdate] = useState(false);
    const [isTestingNotification, setIsTestingNotification] = useState(false);
    const [expoPushToken, setExpoPushToken] = useState<string | null>(null);
    const [fcmToken, setFcmToken] = useState<string | null>(null);
    const [isSyncingPush, setIsSyncingPush] = useState(false);

    // Customization Modal State
    const [isCustomizingSalary, setIsCustomizingSalary] = useState(false);
    const [draftDay, setDraftDay] = useState(1);
    const [draftHour, setDraftHour] = useState(9);
    const [draftMinute, setDraftMinute] = useState(0);
    const [draftTitle, setDraftTitle] = useState('Salary');
    const [showTimePicker, setShowTimePicker] = useState(false);

    useEffect(() => {
        const load = async () => {
            const [savedBudget, savedQuick, config, updateAlerts, tokens] = await Promise.all([
                isBudgetAlertsEnabled(),
                isQuickActionsEnabled(),
                getSalaryReminderConfig(),
                isUpdateNotificationsEnabled(),
                getCachedPushTokens(),
            ]);
            setBudgetAlertsActive(savedBudget);
            setQuickActionsActive(savedQuick);
            setSalaryConfig(config);
            setUpdateAlertsActive(updateAlerts);
            setExpoPushToken(tokens.expoPushToken);
            setFcmToken(tokens.fcmToken);
        };
        load();
    }, []);

    // ─── SALARY REMINDER HANDLERS ───────────────────────────────────────────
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
        const updated = await saveSalaryReminderConfig({ enabled: val });
        setSalaryConfig(updated);
    };

    const handleOpenCustomizeModal = () => {
        setDraftDay(salaryConfig.dayOfMonth);
        setDraftHour(salaryConfig.hour);
        setDraftMinute(salaryConfig.minute);
        setDraftTitle(salaryConfig.title || 'Salary');
        setIsCustomizingSalary(true);
    };

    const handleSaveCustomSalary = async () => {
        const finalTitle = draftTitle.trim() || 'Salary';
        const updated = await saveSalaryReminderConfig({
            enabled: true,
            dayOfMonth: draftDay,
            hour: draftHour,
            minute: draftMinute,
            title: finalTitle,
        });
        setSalaryConfig(updated);
        setIsCustomizingSalary(false);
        Alert.alert(
            "Payday Reminder Updated! 💰",
            `We will notify you every ${getDayOrdinal(updated.dayOfMonth)} of the month at ${formatReminderTime(updated.hour, updated.minute)} to log your ${updated.title.toLowerCase()}.`
        );
    };

    const handleLogSalaryNow = () => {
        const title = salaryConfig.title || 'Salary';
        navigation.navigate('AddTransaction', {
            prefilledType: 'INCOME',
            prefilledTitle: title,
            title,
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
            await triggerTestSalaryNotification(salaryConfig);
            Alert.alert(
                "Salary Alert Preview Sent! 💰",
                "Check your notification shade! You can tap '+ Log Salary' directly on the notification to quick-add your income."
            );
        } catch (e: any) {
            Alert.alert("Notification Error", e?.message || "Failed to trigger salary reminder.");
        } finally {
            setIsTestingSalary(false);
        }
    };

    // ─── APP UPDATE HANDLERS ────────────────────────────────────────────────
    const handleToggleUpdateAlerts = async (val: boolean) => {
        setUpdateAlertsActive(val);
        await setUpdateNotificationsEnabled(val);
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
                        "Notification permissions are disabled in system settings.",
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

    // ─── OTHER NOTIFICATION HANDLERS ────────────────────────────────────────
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
            'Your device push token has been copied to clipboard.'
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

    // Helper for timepicker date object
    const timePickerDate = useMemo(() => {
        const d = new Date();
        d.setHours(draftHour);
        d.setMinutes(draftMinute);
        d.setSeconds(0);
        return d;
    }, [draftHour, draftMinute]);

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
                            Customize payday dates, overspending limits, and update notifications
                        </Text>
                    </View>
                </View>
            </Card>

            {/* ─── 1. MONTHLY SALARY / INCOME REMINDER ─────────────────────── */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>MONTHLY SALARY / PAYDAY REMINDER</Text>
            </View>

            <Card style={styles.card}>
                <View style={styles.settingItemRow}>
                    <AppIcon3D name="cash" size="small" customColor="#10b981" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>
                            {salaryConfig.title || 'Salary'} Reminder
                        </Text>
                        <Text style={[styles.settingSubtitle, { color: salaryConfig.enabled ? colors.textSecondary : '#94a3b8' }]}>
                            {salaryConfig.enabled
                                ? `🔔 Scheduled: Every ${getDayOrdinal(salaryConfig.dayOfMonth)} at ${formatReminderTime(salaryConfig.hour, salaryConfig.minute)}`
                                : '○ Reminders disabled (Turn on to schedule)'}
                        </Text>
                    </View>
                    <Switch
                        value={salaryConfig.enabled}
                        onValueChange={handleToggleSalaryReminder}
                        color="#10b981"
                    />
                </View>

                <Divider style={styles.divider} />

                <View style={{ padding: 14 }}>
                    {/* Payday Schedule Badge / Info */}
                    <View style={[styles.configSummaryBox, { backgroundColor: isDark ? 'rgba(16, 185, 129, 0.12)' : '#ecfdf5', borderColor: isDark ? 'rgba(16, 185, 129, 0.3)' : '#a7f3d0' }]}>
                        <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: '#059669', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                                CURRENT PAYDAY SCHEDULE
                            </Text>
                            <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text, marginTop: 2 }}>
                                {getDayOrdinal(salaryConfig.dayOfMonth)} of Month • {formatReminderTime(salaryConfig.hour, salaryConfig.minute)}
                            </Text>
                            <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 1 }}>
                                Label: <Text style={{ fontWeight: '700', color: colors.text }}>{salaryConfig.title || 'Salary'}</Text>
                            </Text>
                        </View>
                        <Button
                            mode="contained-tonal"
                            icon="cog-outline"
                            onPress={handleOpenCustomizeModal}
                            buttonColor={isDark ? 'rgba(16, 185, 129, 0.25)' : '#d1fae5'}
                            textColor="#059669"
                            compact
                            style={{ borderRadius: 10 }}
                            contentStyle={{ height: 36 }}
                        >
                            Customize
                        </Button>
                    </View>

                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                        <Button
                            mode="contained"
                            icon="cash-plus"
                            onPress={handleLogSalaryNow}
                            buttonColor="#10b981"
                            textColor="#ffffff"
                            style={{ flex: 1.2, borderRadius: 12 }}
                            contentStyle={{ height: 42 }}
                        >
                            Log {salaryConfig.title || 'Salary'} Now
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

            {/* ─── 2. APP RELEASE & OTA UPDATE NOTIFICATIONS ────────────────── */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>APP UPDATE NOTIFICATIONS</Text>
            </View>

            <Card style={styles.card}>
                <View style={styles.settingItemRow}>
                    <AppIcon3D name="update" size="small" customColor="#6366f1" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('notifications.updateAlerts')}</Text>
                        <Text style={styles.settingSubtitle}>
                            {updateAlertsActive
                                ? 'Status bar alerts enabled for new versions & OTA updates'
                                : '○ Status bar alerts turned off'}
                        </Text>
                    </View>
                    <Switch
                        value={updateAlertsActive}
                        onValueChange={handleToggleUpdateAlerts}
                        color="#6366f1"
                    />
                </View>

                <Divider style={styles.divider} />

                <View style={{ padding: 14 }}>
                    <Text style={[styles.settingSubtitle, { marginBottom: 12, lineHeight: 18 }]}>
                        {updateAlertsActive
                            ? 'You will automatically receive an alert in your notification bar whenever an Over-The-Air or APK update is released.'
                            : 'Update notifications are muted. You can still check for updates manually below at any time.'}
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

            {/* ─── 3. BUDGET OVERSPENDING ALERTS ───────────────────────────── */}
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

            {/* ─── 4. NOTIFICATION SHADE LOGGING ───────────────────────────── */}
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

            {/* ─── 5. REMOTE PUSH NOTIFICATIONS (FCM / BACKEND) ─────────────── */}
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

            {/* ─── 6. LOCAL PREVIEW TEST ───────────────────────────────────── */}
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

            {/* ─── CUSTOMIZE SALARY REMINDER MODAL ─────────────────────────── */}
            <Portal>
                <Modal
                    visible={isCustomizingSalary}
                    onDismiss={() => setIsCustomizingSalary(false)}
                    contentContainerStyle={[styles.modalCard, { backgroundColor: colors.surface }]}
                >
                    <ScrollView showsVerticalScrollIndicator={false}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
                            <AppIcon3D name="cash" size="medium" customColor="#10b981" />
                            <View style={{ flex: 1, marginLeft: 12 }}>
                                <Text style={[styles.modalTitle, { color: colors.text }]}>
                                    Customize Payday Alert
                                </Text>
                                <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>
                                    Select your payday date, reminder time, and label
                                </Text>
                            </View>
                        </View>

                        <Divider style={{ marginVertical: 12 }} />

                        {/* 1. Day of Month Selection */}
                        <Text style={styles.modalSectionLabel}>
                            1. PAYDAY DATE (DAY OF MONTH): <Text style={{ color: '#10b981' }}>{getDayOrdinal(draftDay)}</Text>
                        </Text>
                        <Text style={[styles.settingSubtitle, { marginBottom: 8 }]}>
                            Tap your payday date below (1 to 31):
                        </Text>

                        {/* Popular Quick Presets */}
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                            {QUICK_PAYDAY_PRESETS.map((day) => {
                                const selected = draftDay === day;
                                return (
                                    <TouchableOpacity
                                        key={`quick-day-${day}`}
                                        onPress={() => setDraftDay(day)}
                                        activeOpacity={0.7}
                                        style={[
                                            styles.dayChip,
                                            selected
                                                ? { backgroundColor: '#10b981', borderColor: '#10b981' }
                                                : { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9', borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#e2e8f0' }
                                        ]}
                                    >
                                        <Text style={{ fontSize: 12, fontWeight: selected ? '800' : '600', color: selected ? '#ffffff' : colors.text }}>
                                            {getDayOrdinal(day)}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        {/* Full 31-Day Calendar Grid */}
                        <View style={[styles.allDaysGrid, { backgroundColor: isDark ? 'rgba(0,0,0,0.2)' : '#f8fafc', borderColor: isDark ? 'rgba(255,255,255,0.08)' : '#e2e8f0' }]}>
                            {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
                                const isSelected = draftDay === day;
                                return (
                                    <TouchableOpacity
                                        key={`grid-day-${day}`}
                                        onPress={() => setDraftDay(day)}
                                        activeOpacity={0.6}
                                        style={[
                                            styles.gridDayItem,
                                            isSelected && { backgroundColor: '#10b981' }
                                        ]}
                                    >
                                        <Text style={{ fontSize: 12, fontWeight: isSelected ? '800' : '500', color: isSelected ? '#ffffff' : colors.text }}>
                                            {day}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <Divider style={{ marginVertical: 14 }} />

                        {/* 2. Reminder Time Selection */}
                        <Text style={styles.modalSectionLabel}>
                            2. REMINDER TIME: <Text style={{ color: '#10b981' }}>{formatReminderTime(draftHour, draftMinute)}</Text>
                        </Text>
                        <Text style={[styles.settingSubtitle, { marginBottom: 8 }]}>
                            Choose when you would like to be alerted on your payday:
                        </Text>

                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                            {QUICK_TIME_PRESETS.map((tPreset, idx) => {
                                const selected = draftHour === tPreset.hour && draftMinute === tPreset.minute;
                                return (
                                    <TouchableOpacity
                                        key={`time-preset-${idx}`}
                                        onPress={() => {
                                            setDraftHour(tPreset.hour);
                                            setDraftMinute(tPreset.minute);
                                        }}
                                        activeOpacity={0.7}
                                        style={[
                                            styles.timeChip,
                                            selected
                                                ? { backgroundColor: '#10b981', borderColor: '#10b981' }
                                                : { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9', borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#e2e8f0' }
                                        ]}
                                    >
                                        <Text style={{ fontSize: 11.5, fontWeight: selected ? '800' : '600', color: selected ? '#ffffff' : colors.text }}>
                                            {tPreset.label}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <Button
                            mode="outlined"
                            icon="clock-edit-outline"
                            onPress={() => setShowTimePicker(true)}
                            textColor={colors.primary}
                            style={{ borderRadius: 10, borderColor: colors.primary, marginBottom: 6 }}
                        >
                            Custom Time ({formatReminderTime(draftHour, draftMinute)})
                        </Button>

                        {showTimePicker && (
                            <DateTimePicker
                                value={timePickerDate}
                                mode="time"
                                is24Hour={false}
                                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                                onChange={(_event, date) => {
                                    setShowTimePicker(false);
                                    if (date) {
                                        setDraftHour(date.getHours());
                                        setDraftMinute(date.getMinutes());
                                    }
                                }}
                            />
                        )}

                        <Divider style={{ marginVertical: 14 }} />

                        {/* 3. Income Label / Title */}
                        <Text style={styles.modalSectionLabel}>
                            3. INCOME LABEL: <Text style={{ color: '#10b981' }}>{draftTitle || 'Salary'}</Text>
                        </Text>
                        <Text style={[styles.settingSubtitle, { marginBottom: 8 }]}>
                            Customize the name used in your reminders and quick-entry:
                        </Text>

                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                            {QUICK_LABEL_PRESETS.map((lbl) => {
                                const selected = draftTitle.toLowerCase() === lbl.toLowerCase();
                                return (
                                    <TouchableOpacity
                                        key={`label-${lbl}`}
                                        onPress={() => setDraftTitle(lbl)}
                                        activeOpacity={0.7}
                                        style={[
                                            styles.dayChip,
                                            selected
                                                ? { backgroundColor: '#10b981', borderColor: '#10b981' }
                                                : { backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#f1f5f9', borderColor: isDark ? 'rgba(255,255,255,0.1)' : '#e2e8f0' }
                                        ]}
                                    >
                                        <Text style={{ fontSize: 12, fontWeight: selected ? '800' : '600', color: selected ? '#ffffff' : colors.text }}>
                                            {lbl}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <TextInput
                            mode="outlined"
                            value={draftTitle}
                            onChangeText={setDraftTitle}
                            placeholder="e.g. Salary, Monthly Payout, Stipend"
                            outlineStyle={{ borderRadius: 12 }}
                            style={{ backgroundColor: colors.surface, marginBottom: 16 }}
                            dense
                        />

                        {/* Action Buttons */}
                        <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                            <Button
                                mode="text"
                                onPress={() => setIsCustomizingSalary(false)}
                                textColor={colors.textSecondary}
                                style={{ flex: 1, borderRadius: 12 }}
                            >
                                Cancel
                            </Button>
                            <Button
                                mode="contained"
                                icon="check"
                                onPress={handleSaveCustomSalary}
                                buttonColor="#10b981"
                                textColor="#ffffff"
                                style={{ flex: 1.5, borderRadius: 12 }}
                            >
                                Save & Schedule
                            </Button>
                        </View>
                    </ScrollView>
                </Modal>
            </Portal>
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
    configSummaryBox: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
    },
    modalCard: {
        marginHorizontal: 20,
        padding: 20,
        borderRadius: 24,
        maxHeight: '85%',
    },
    modalTitle: {
        fontSize: 16,
        fontWeight: '800',
    },
    modalSubtitle: {
        fontSize: 11.5,
        marginTop: 2,
    },
    modalSectionLabel: {
        fontSize: 11,
        fontWeight: '800',
        color: colors.textSecondary,
        letterSpacing: 0.5,
        marginBottom: 4,
    },
    dayChip: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 10,
        borderWidth: 1,
    },
    timeChip: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 10,
        borderWidth: 1,
    },
    allDaysGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        padding: 8,
        borderRadius: 12,
        borderWidth: 1,
        justifyContent: 'space-between',
    },
    gridDayItem: {
        width: 34,
        height: 34,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
