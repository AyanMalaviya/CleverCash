// src/screens/NotificationSettingsScreen.tsx
import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { StyleSheet, View, ScrollView, Alert, Linking, TouchableOpacity, Platform } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useFocusEffect, useRouter } from 'expo-router';
import { APP_ROUTES } from '../navigation/routes';
import { Text, Divider, Button, Portal, Modal, TextInput } from 'react-native-paper';
import { GlassSheenOverlay, NativeSwitch, RelatedScreenLink, getGlassCardStyle } from '../components/ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Notifications from 'expo-notifications';
import { NativeDateTimePicker } from '../components/ui/NativeDateTimePicker';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { isBudgetAlertsEnabled, setBudgetAlertsEnabled } from '../services/BudgetAlertService';
import { isQuickActionsEnabled, setQuickActionsEnabled } from '../services/QuickActionService';
import {
    SalaryReminderConfig,
    DEFAULT_SALARY_REMINDER_CONFIG,
    getSalaryReminderConfig,
    saveSalaryReminderConfig,
    getDayOrdinal,
    formatReminderTime,
    getScheduledPaymentAlertCount,
    openAndroidNotificationReliabilitySettings,
    syncScheduledPaymentNotifications,
    scheduleMonthlySalaryReminder,
    sendTestNotification,
} from '../services/NotificationService';
import { getScheduledPayments } from '../database/services';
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

export default function NotificationSettingsScreen() {
    const isMountedRef = useRef(true);
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { t } = useLanguage();
    const styles = useMemo(() => createStyles(colors, isDark, frostedGlass), [colors, isDark, frostedGlass]);

    const [isLoaded, setIsLoaded] = useState(false);
    const [budgetAlertsActive, setBudgetAlertsActive] = useState(true);
    const [quickActionsActive, setQuickActionsActive] = useState(false);
    const [salaryConfig, setSalaryConfig] = useState<SalaryReminderConfig>(DEFAULT_SALARY_REMINDER_CONFIG);
    const [permissionGranted, setPermissionGranted] = useState(true);
    const [activeSchedulesCount, setActiveSchedulesCount] = useState(0);
    const [armedAlertsCount, setArmedAlertsCount] = useState(0);

    const { isRunning: isSavingSetting, run: runNotifMutation } = useAsyncAction({
        busyMessage: 'Updating notification settings...',
    });
    const { isRunning: isSendingTest, run: runSendTest } = useAsyncAction({
        busyMessage: 'Sending test notification...',
    });

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    // Customization Modal State
    const [isCustomizingSalary, setIsCustomizingSalary] = useState(false);
    const [draftDay, setDraftDay] = useState(1);
    const [draftHour, setDraftHour] = useState(9);
    const [draftMinute, setDraftMinute] = useState(0);
    const [draftTitle, setDraftTitle] = useState('Salary');
    const [showTimePicker, setShowTimePicker] = useState(false);

    const loadNotificationState = useCallback(async (isActiveCheck?: () => boolean) => {
        try {
            const [savedBudget, savedQuick, config, perm, schedules, alertCount] = await Promise.all([
                isBudgetAlertsEnabled(),
                isQuickActionsEnabled(),
                getSalaryReminderConfig(),
                Notifications.getPermissionsAsync(),
                getScheduledPayments(),
                getScheduledPaymentAlertCount(),
            ]);
            if ((isActiveCheck && !isActiveCheck()) || !isMountedRef.current) return;
            setBudgetAlertsActive(savedBudget);
            setQuickActionsActive(savedQuick);
            setSalaryConfig(config);
            setPermissionGranted(perm.status === 'granted');
            setActiveSchedulesCount(schedules.filter((s) => s.is_active === 1).length);
            setArmedAlertsCount(alertCount);
        } catch {
            // Preserve defaults on permission/storage lookup failure
        } finally {
            if ((!isActiveCheck || isActiveCheck()) && isMountedRef.current) {
                setIsLoaded(true);
            }
        }
    }, []);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            loadNotificationState(() => isActive);
            return () => {
                isActive = false;
            };
        }, [loadNotificationState])
    );

    const ensurePermissionOrPrompt = async (): Promise<boolean> => {
        const perm = await Notifications.getPermissionsAsync();
        let status = perm.status;
        if (status !== 'granted') {
            const req = await Notifications.requestPermissionsAsync();
            status = req.status;
        }
        const granted = status === 'granted';
        if (isMountedRef.current) setPermissionGranted(granted);
        if (!granted) {
            if (isMountedRef.current) {
                Alert.alert(
                    'Enable Notifications',
                    "Notification permissions are disabled in system settings. Tap 'Open Settings' to enable notifications for CleverCash.",
                    [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Open Settings', onPress: () => Linking.openSettings().catch(() => {}) },
                    ]
                );
            }
            return false;
        }
        return true;
    };

    // ─── SALARY REMINDER HANDLERS ───────────────────────────────────────────
    const handleToggleSalaryReminder = (val: boolean) => {
        void runNotifMutation(async () => {
            if (val && !(await ensurePermissionOrPrompt())) {
                return;
            }
            const updated = await saveSalaryReminderConfig({ enabled: val });
            if (isMountedRef.current) setSalaryConfig(updated);
        });
    };

    const handleOpenCustomizeModal = () => {
        setDraftDay(salaryConfig.dayOfMonth);
        setDraftHour(salaryConfig.hour);
        setDraftMinute(salaryConfig.minute);
        setDraftTitle(salaryConfig.title || 'Salary');
        setIsCustomizingSalary(true);
    };

    const handleSaveCustomSalary = () => {
        void runNotifMutation(async () => {
            if (!(await ensurePermissionOrPrompt())) {
                return;
            }
            const finalTitle = draftTitle.trim() || 'Salary';
            const updated = await saveSalaryReminderConfig({
                enabled: true,
                dayOfMonth: draftDay,
                hour: draftHour,
                minute: draftMinute,
                title: finalTitle,
            });
            if (!isMountedRef.current) return;
            setSalaryConfig(updated);
            setIsCustomizingSalary(false);
            Alert.alert(
                'Payday Reminder Updated! 💰',
                `We will notify you every ${getDayOrdinal(updated.dayOfMonth)} of the month at ${formatReminderTime(updated.hour, updated.minute)} to log your ${updated.title.toLowerCase()}.`
            );
        });
    };

    const handleLogSalaryNow = () => {
        const title = salaryConfig.title || 'Salary';
        router.push({
            pathname: APP_ROUTES.ADD_TRANSACTION,
            params: {
                prefilledType: 'INCOME',
                prefilledTitle: title,
                title,
                type: 'INCOME',
            },
        });
    };

    // ─── OTHER NOTIFICATION HANDLERS ────────────────────────────────────────
    const handleToggleBudgetAlerts = (val: boolean) => {
        void runNotifMutation(async () => {
            if (val && !(await ensurePermissionOrPrompt())) {
                return;
            }
            if (isMountedRef.current) setBudgetAlertsActive(val);
            await setBudgetAlertsEnabled(val);
        });
    };

    const handleToggleQuickActions = (val: boolean) => {
        void runNotifMutation(async () => {
            if (val && !(await ensurePermissionOrPrompt())) {
                return;
            }
            if (isMountedRef.current) setQuickActionsActive(val);
            await setQuickActionsEnabled(val);
        });
    };

    const handleSendTestNotification = () => {
        void runSendTest(async () => {
            await ensurePermissionOrPrompt();
            const result = await sendTestNotification();
            if (!isMountedRef.current) return;
            Alert.alert(
                result.deliveredOsBanner ? 'Test Notification Sent' : 'Logged to Notifications',
                result.deliveredOsBanner
                    ? 'Check your notification shade and the Notifications tab inside Activity (red badge).'
                    : 'Device notification banner is blocked, so the alert was added directly to Activity -> Notifications.',
                [
                    { text: 'OK', style: 'cancel' },
                    {
                        text: 'Open Notifications',
                        onPress: () =>
                            router.push({
                                pathname: APP_ROUTES.ACTIVITY,
                                params: { initialTab: 'NOTIFICATIONS', _t: String(Date.now()) },
                            }),
                    },
                ]
            );
        });
    };

    const handleEnableSystemPermission = () => {
        void runNotifMutation(async () => {
            const granted = await ensurePermissionOrPrompt();
            if (granted && isMountedRef.current) {
                await Promise.all([
                    syncScheduledPaymentNotifications().catch(() => {}),
                    scheduleMonthlySalaryReminder(true).catch(() => {}),
                ]);
                await loadNotificationState();
            }
        });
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
            <View style={[styles.card, styles.heroCard, { backgroundColor: isDark ? (colors.background === '#000000' ? '#0f1320' : '#1b2030') : '#f4f8ff' }]}>
                <GlassSheenOverlay borderRadius={20} />
                <View style={styles.heroRow}>
                    <AppIcon3D name="bell" size="large" />
                    <View style={{ flex: 1, marginLeft: 14 }}>
                        <Text style={[styles.heroTitle, { color: colors.text }]}>
                            Smart Alerts & Reminders
                        </Text>
                        <Text style={[styles.heroSubtitle, { color: colors.textSecondary }]}>
                            Customize scheduled payment reminders, payday dates, and budget warnings
                        </Text>
                    </View>
                </View>
            </View>

            {isLoaded && !permissionGranted && (
                <View style={[styles.card, { marginTop: 12, borderColor: '#f59e0b', backgroundColor: isDark ? '#1c160b' : '#fffbeb' }]}>
                    <GlassSheenOverlay borderRadius={18} variant="subtle" />
                    <View style={{ padding: 14 }}>
                        <Text style={[styles.settingTitle, { color: isDark ? '#fbbf24' : '#b45309' }]}>
                            Device Notifications Disabled
                        </Text>
                        <Text style={[styles.settingSubtitle, { marginTop: 4, marginBottom: 10 }]}>
                            Allow CleverCash notifications in Android settings to receive scheduled payment alarms and budget warnings.
                        </Text>
                        <Button
                            mode="contained"
                            icon="bell-check-outline"
                            loading={isSavingSetting}
                            disabled={isSavingSetting}
                            onPress={handleEnableSystemPermission}
                            buttonColor="#d97706"
                            textColor="#ffffff"
                            style={{ borderRadius: 10 }}
                        >
                            {isSavingSetting ? 'Checking...' : 'Enable Notifications'}
                        </Button>
                    </View>
                </View>
            )}

            {/* ─── 1. MONTHLY SALARY / INCOME REMINDER ─────────────────────── */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>MONTHLY SALARY / PAYDAY REMINDER</Text>
            </View>

            <View style={styles.card}>
                <GlassSheenOverlay borderRadius={18} variant="subtle" />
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
                    <NativeSwitch
                        value={salaryConfig.enabled}
                        onValueChange={handleToggleSalaryReminder}
                        color="#10b981"
                        disabled={!isLoaded || isSavingSetting}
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

                    <Button
                        mode="contained"
                        icon="cash-plus"
                        onPress={handleLogSalaryNow}
                        buttonColor="#10b981"
                        textColor="#ffffff"
                        style={{ borderRadius: 12, marginTop: 12 }}
                        contentStyle={{ height: 42 }}
                    >
                        Log {salaryConfig.title || 'Salary'} Now
                    </Button>
                </View>
            </View>

            {/* ─── 2. SCHEDULED PAYMENT REMINDERS ──────────────────────────── */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('notifications.paymentReminders')}</Text>
            </View>

            <View style={styles.card}>
                <GlassSheenOverlay borderRadius={18} variant="subtle" />
                <View style={styles.settingItemRow}>
                    <AppIcon3D name="calendar" size="small" customColor={colors.primary} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('notifications.paymentReminders')}</Text>
                        <Text style={styles.settingSubtitle}>
                            {!isLoaded
                                ? 'Loading scheduled payment alert status...'
                                : activeSchedulesCount === 0
                                    ? 'No active recurring or upcoming payment schedules'
                                    : `${activeSchedulesCount} active schedule${activeSchedulesCount === 1 ? '' : 's'} • ${armedAlertsCount} upcoming alert${armedAlertsCount === 1 ? '' : 's'} armed`}
                        </Text>
                    </View>
                </View>
                <Divider style={styles.divider} />
                <View style={{ padding: 14 }}>
                    <Button
                        mode="contained-tonal"
                        icon="calendar-clock"
                        onPress={() => router.push(APP_ROUTES.MANAGE_SCHEDULES)}
                        buttonColor={isDark ? colors.surfaceVariant : '#eef2ff'}
                        textColor={colors.primary}
                        style={{ borderRadius: 12 }}
                    >
                        Manage Scheduled Payments
                    </Button>
                </View>

                {Platform.OS === 'android' && (
                    <>
                        <Divider style={styles.divider} />
                        <View style={{ padding: 14 }}>
                            <Text style={[styles.settingTitle, { fontSize: 13 }]}>
                                Android Alarm & Background Reliability
                            </Text>
                            <Text style={[styles.settingSubtitle, { marginTop: 3, marginBottom: 10 }]}>
                                Allow Exact Alarms & Unrestricted Battery usage so scheduled reminders fire on time and notification actions (Pay Now / Skip) work even when the app is closed.
                            </Text>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                                <Button
                                    testID="android-exact-alarm-settings-btn"
                                    mode="outlined"
                                    icon="alarm-check"
                                    compact
                                    onPress={() => {
                                        void openAndroidNotificationReliabilitySettings('alarms');
                                    }}
                                    style={{ borderRadius: 10, borderColor: colors.border }}
                                    labelStyle={{ fontSize: 11.5 }}
                                >
                                    Exact Alarms
                                </Button>
                                <Button
                                    testID="android-battery-settings-btn"
                                    mode="outlined"
                                    icon="battery-heart-variant"
                                    compact
                                    onPress={() => {
                                        void openAndroidNotificationReliabilitySettings('battery');
                                    }}
                                    style={{ borderRadius: 10, borderColor: colors.border }}
                                    labelStyle={{ fontSize: 11.5 }}
                                >
                                    Battery Settings
                                </Button>
                                <Button
                                    testID="android-notif-settings-btn"
                                    mode="outlined"
                                    icon="bell-cog-outline"
                                    compact
                                    onPress={() => {
                                        void openAndroidNotificationReliabilitySettings('notifications');
                                    }}
                                    style={{ borderRadius: 10, borderColor: colors.border }}
                                    labelStyle={{ fontSize: 11.5 }}
                                >
                                    System Notifications
                                </Button>
                            </View>
                        </View>
                    </>
                )}
            </View>

            {/* ─── 3. BUDGET OVERSPENDING ALERTS ───────────────────────────── */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('notifications.budgetAlerts')}</Text>
            </View>

            <View style={styles.card}>
                <GlassSheenOverlay borderRadius={18} variant="subtle" />
                <View style={styles.settingItemRow}>
                    <AppIcon3D name="budget" size="small" customColor={colors.success} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('notifications.budgetAlerts')}</Text>
                        <Text style={styles.settingSubtitle}>{t('notifications.budgetAlertsDesc')}</Text>
                    </View>
                    <NativeSwitch
                        value={budgetAlertsActive}
                        onValueChange={handleToggleBudgetAlerts}
                        color={colors.primary}
                        disabled={!isLoaded || isSavingSetting}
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
                <Divider style={styles.divider} />
                <View style={{ padding: 12 }}>
                    <RelatedScreenLink
                        testID="notification-settings-budgets-link"
                        icon="chart-pie"
                        prompt="Looking to configure spending caps?"
                        actionLabel="Category Budgets"
                        onPress={() => router.push(APP_ROUTES.MANAGE_BUDGETS)}
                    />
                </View>
            </View>

            {/* ─── 4. NOTIFICATION SHADE LOGGING ───────────────────────────── */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>NOTIFICATION SHADE LOGGING</Text>
            </View>

            <View style={styles.card}>
                <GlassSheenOverlay borderRadius={18} variant="subtle" />
                <View style={styles.settingItemRow}>
                    <AppIcon3D name="credit" size="small" customColor={colors.primary} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('notifications.quickActions')}</Text>
                        <Text style={styles.settingSubtitle}>{t('notifications.quickActionsDesc')}</Text>
                    </View>
                    <NativeSwitch
                        value={quickActionsActive}
                        onValueChange={handleToggleQuickActions}
                        color={colors.primary}
                        disabled={!isLoaded || isSavingSetting}
                    />
                </View>
                <Divider style={styles.divider} />
                <View style={{ padding: 14, flexDirection: 'row', gap: 10 }}>
                    <Button
                        mode="outlined"
                        icon="bell-ring-outline"
                        loading={isSendingTest}
                        onPress={handleSendTestNotification}
                        textColor={colors.primary}
                        style={{ flex: 1, borderRadius: 12, borderColor: colors.primary }}
                    >
                        {isSendingTest ? 'Sending...' : 'Test Notification'}
                    </Button>
                </View>
            </View>

            {/* ─── CUSTOMIZE SALARY REMINDER MODAL ─────────────────────────── */}
            <Portal>
                <Modal
                    visible={isCustomizingSalary}
                    onDismiss={() => { if (!isSavingSetting) setIsCustomizingSalary(false); }}
                    contentContainerStyle={[styles.modalCard, { backgroundColor: colors.surface }]}
                >
                    <KeyboardAwareScrollView
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                        bottomOffset={Platform.OS === 'ios' ? 24 : 36}
                    >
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
                            <NativeDateTimePicker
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
                                onDismiss={() => setShowTimePicker(false)}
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
                                disabled={isSavingSetting}
                                onPress={() => setIsCustomizingSalary(false)}
                                textColor={colors.textSecondary}
                                style={{ flex: 1, borderRadius: 12 }}
                            >
                                Cancel
                            </Button>
                            <Button
                                mode="contained"
                                icon="check"
                                loading={isSavingSetting}
                                disabled={isSavingSetting}
                                onPress={handleSaveCustomSalary}
                                buttonColor="#10b981"
                                textColor="#ffffff"
                                style={{ flex: 1.5, borderRadius: 12 }}
                            >
                                {isSavingSetting ? 'Saving...' : 'Save & Schedule'}
                            </Button>
                        </View>
                    </KeyboardAwareScrollView>
                </Modal>
            </Portal>
        </ScrollView>
    );
}

const createStyles = (colors: AppColors, isDark: boolean, frostedGlass = true) => StyleSheet.create({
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
        ...getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 18, elevated: 'medium' }),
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
