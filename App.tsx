// App.tsx
import React, { Component, ErrorInfo, ReactNode, useEffect, useState, useRef } from 'react';
import { StatusBar, View, StyleSheet, Alert, Linking, AppState, AppStateStatus, TouchableOpacity, Platform } from 'react-native'; 
// --- FIXED IMPORT: Added processScheduledPayments ---
import { getScheduledPayments, setupDefaultCategories, getPendingApprovals, approvePendingPayment, processScheduledPayments } from './src/database/services';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';

import * as Notifications from 'expo-notifications';
import * as QuickActions from 'expo-quick-actions';
import * as Updates from 'expo-updates';
import { DatabaseProvider, useDatabase } from './src/context/DatabaseContext';
import AppNavigator, { navigate } from './src/navigation/AppNavigator';
import { PaperProvider, Text } from 'react-native-paper';
import { isAppLockEnabled, initializeSecuritySettings, enablePrivacyMode, disablePrivacyMode } from './src/services/SecurityLockService';
import { checkAndRunAutoBackup } from './src/services/AutoBackupService';
import AppLockOverlay from './src/components/AppLockOverlay';
import { AppStartupLoadingScreen } from './src/components/AppStartupLoadingScreen';
import { setupThemedAlert } from './src/services/ThemedAlertService';
import { ThemedAlertModal } from './src/components/ThemedAlertModal';
import { AutoRestoreModal } from './src/components/AutoRestoreModal';
import { sendBugReportEmail } from './src/services/ErrorReporterService';
import { setupNotificationCategories, scheduleDelayNotification, handlePaymentNotificationAction, scheduleMonthlySalaryReminder } from './src/services/NotificationService';
import {
    registerForPushNotificationsAsync,
    syncPushTokenWithBackend,
} from './src/services/PushNotificationService';
import { checkAppUpdate, openAppDownloadUrl } from './src/services/UpdateService';
import {
    setupQuickActionCategories,
    publishQuickActionNotification,
    dismissQuickActionNotification,
    isQuickActionsEnabled,
    isNotificationWarningDisabled,
    setNotificationWarningDisabled,
} from './src/services/QuickActionService';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider, useAppTheme } from './src/context/ThemeContext';
import { CurrencyProvider } from './src/context/CurrencyContext';
import { LanguageProvider } from './src/context/LanguageContext';
import { formatCurrencyAmount } from './src/services/CurrencyService';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { subscribeToMyGroupNotifications } from './src/services/GroupService';
import './src/services/AiModelService';
// Keep native splash visible until theme is ready
SplashScreen.preventAutoHideAsync().catch(() => {});
SystemUI.setBackgroundColorAsync('#000000').catch(() => {});
setupThemedAlert();

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

interface RootErrorBoundaryProps {
    children: ReactNode;
}

interface RootErrorBoundaryState {
    hasError: boolean;
    error: Error | null;
}

class RootErrorBoundary extends Component<RootErrorBoundaryProps, RootErrorBoundaryState> {
    state: RootErrorBoundaryState = { hasError: false, error: null };

    static getDerivedStateFromError(error: Error): RootErrorBoundaryState {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        console.error('App Boundary Error:', error, errorInfo);
    }

    render() {
        if (this.state.hasError) {
            return (
                <View style={styles.centerContainer}>
                    <Text style={styles.errorText}>Something went wrong.</Text>
                    <Text style={{ fontSize: 13, color: '#94a3b8', textAlign: 'center', marginHorizontal: 24, marginVertical: 8 }}>
                        An unexpected technical issue occurred. You can report this directly to our developer so it can be fixed.
                    </Text>
                    <TouchableOpacity
                        activeOpacity={0.8}
                        onPress={() => {
                            sendBugReportEmail({
                                error: this.state.error,
                                context: 'App Fatal Error',
                            });
                        }}
                        style={{
                            backgroundColor: '#6366f1',
                            paddingHorizontal: 20,
                            paddingVertical: 10,
                            borderRadius: 12,
                            marginTop: 12,
                        }}
                    >
                        <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 14 }}>Report Bug</Text>
                    </TouchableOpacity>
                </View>
            );
        }

        return this.props.children;
    }
}

const RootHarness = () => {
    const { isDbReady, error } = useDatabase();
    const { user } = useAuth();
    const [isLocked, setIsLocked] = useState(false);
    const processedNotificationResponses = useRef<Set<string>>(new Set());

    // Subscribe to group settlement notifications across groups
    useEffect(() => {
        if (!user?.uid) return;
        const unsub = subscribeToMyGroupNotifications(user.uid, async (notif) => {
            try {
                let title = 'Settlement Update 🤝';
                let body = `${notif.fromName} sent a settlement update in ${notif.groupName}. Tap to view.`;

                if (notif.type === 'SETTLEMENT_RECORDED') {
                    title = 'Action Required: Confirm Cash Receipt 🤝';
                    body = `${notif.fromName} recorded paying you ${formatCurrencyAmount(Number(notif.amount))} in ${notif.groupName}. Tap to verify and confirm receipt.`;
                } else if (notif.type === 'SETTLEMENT_CONFIRMED') {
                    title = 'Payment Confirmed! ✅';
                    body = `${notif.fromName} confirmed receiving your ${formatCurrencyAmount(Number(notif.amount))} payment in ${notif.groupName}. Debt cleared!`;
                } else if (notif.type === 'SETTLEMENT_DECLINED') {
                    title = 'Settlement Declined ❌';
                    body = `${notif.fromName} declined your ${formatCurrencyAmount(Number(notif.amount))} settlement in ${notif.groupName}. Tap to review details.`;
                } else if (notif.type === 'SETTLEMENT_REMINDER') {
                    title = 'Settlement Reminder 🔔';
                    body = `${notif.fromName} requested settlement of ${formatCurrencyAmount(Number(notif.amount))} in ${notif.groupName}. Tap to settle.`;
                }

                await Notifications.scheduleNotificationAsync({
                    content: {
                        title,
                        body,
                        data: {
                            type: 'OPEN_GROUP_SETTLEMENT',
                            groupId: notif.groupId,
                            groupName: notif.groupName,
                            amount: notif.amount,
                            fromName: notif.fromName,
                            toName: notif.toName,
                        },
                        sound: true,
                    },
                    trigger: null,
                });
            } catch (err) {
                console.warn('Failed to present group settlement notification:', err);
            }
        });
        return () => unsub();
    }, [user?.uid]);

    useEffect(() => {
        if (!isDbReady) return;

        // 1. Check for remote app updates from version.json
        checkAppUpdate(false);

        // 2. Initialize default categories, security & backup checks
        setupDefaultCategories();
        initializeSecuritySettings();
        checkAndRunAutoBackup();

        const checkInitialLock = async () => {
            const enabled = await isAppLockEnabled();
            if (enabled) {
                setIsLocked(true);
                await enablePrivacyMode();
            } else {
                setIsLocked(false);
                await disablePrivacyMode();
            }
        };
        checkInitialLock();

        const appStateSubscription = AppState.addEventListener('change', async (nextAppState: AppStateStatus) => {
            if (nextAppState === 'background') {
                const enabled = await isAppLockEnabled();
                if (enabled) {
                    setIsLocked(true);
                    await enablePrivacyMode();
                }
            } else if (nextAppState === 'active') {
                checkAndRunAutoBackup();
                const enabled = await isAppLockEnabled();
                if (enabled) {
                    await enablePrivacyMode();
                } else {
                    await disablePrivacyMode();
                }
            }
        });

        // 3. Deep link handler for custom schemes (clevercash://...)
        const handleIncomingUrl = async (urlStr: string | null) => {
            if (!urlStr) return;
            try {
                const clean = urlStr.replace(/^clevercash:\/\//i, '').replace(/^https?:\/\/[^/]+\//i, '');
                const [pathPart, queryPart] = clean.split('?');
                const path = (pathPart || '').toLowerCase().replace(/^\/+|\/+$/g, '');

                const searchParams: Record<string, string> = {};
                if (queryPart) {
                    queryPart.split('&').forEach((pair) => {
                        const [k, v] = pair.split('=');
                        if (k) searchParams[decodeURIComponent(k).toLowerCase()] = decodeURIComponent(v || '');
                    });
                }

                const amount = searchParams.amount;
                const title = searchParams.title;
                const typeParam = searchParams.type?.toUpperCase();

                if (path === 'scan' || path === 'scan-upi' || path === 'upi-scan' || path === 'scanner') {
                    navigate('Root', {
                        screen: 'MainTabs',
                        params: {
                            screen: 'Dashboard',
                            params: { openScanner: true, _t: Date.now() },
                        },
                    });
                    return;
                }

                if (path === 'ai' || path === 'ai-chat' || path === 'ask-ai' || path === 'chat') {
                    navigate('AiChat', searchParams.q ? { initialQuery: searchParams.q } : undefined);
                    return;
                }

                if (path === 'add' || path === 'add-transaction' || path === 'transaction') {
                    navigate('AddTransaction', {
                        amount,
                        title,
                        type: typeParam === 'INCOME' ? 'INCOME' : 'EXPENSE',
                    });
                } else if (path === 'transfer' || path === 'add-transfer') {
                    navigate('AddTransfer', {
                        amount,
                        title,
                    });
                } else if (path === 'groups') {
                    navigate('Root', {
                        screen: 'MainTabs',
                        params: {
                            screen: 'Groups',
                            params: searchParams.groupid ? { openGroupId: searchParams.groupid, openTab: 'balances' } : undefined,
                        },
                    });
                } else if (path === 'dashboard') {
                    navigate('Root', { screen: 'MainTabs', params: { screen: 'Dashboard' } });
                }
            } catch (err) {
                console.warn('Deep link handling error:', err);
            }
        };

        Linking.getInitialURL().then(handleIncomingUrl);
        const linkingSubscription = Linking.addEventListener('url', (event) => handleIncomingUrl(event.url));

        // 4. Notification setup: ensure important payment schedules & alarms are enabled by default
        const setupNotifications = async () => {
            try {
                await setupNotificationCategories();
                await setupQuickActionCategories();

                // 1. Request notification permissions so important payment alarms and reminders work by default
                const { status: existingStatus } = await Notifications.getPermissionsAsync();
                let finalStatus = existingStatus;
                
                if (existingStatus !== 'granted') {
                    const { status } = await Notifications.requestPermissionsAsync();
                    finalStatus = status;
                }

                // 2. Persistent lock-screen shortcuts (non-essential, off by default)
                const quickEnabled = await isQuickActionsEnabled();
                if (quickEnabled && finalStatus === 'granted') {
                    await publishQuickActionNotification();
                } else {
                    await dismissQuickActionNotification();
                }

                // 3. Register for remote push notifications (FCM & Expo push tokens for backend messaging)
                if (finalStatus === 'granted') {
                    registerForPushNotificationsAsync()
                        .then(() => syncPushTokenWithBackend())
                        .catch((pushErr) => {
                            console.warn('[App] Remote push token setup error:', pushErr);
                        });

                    scheduleMonthlySalaryReminder().catch((salaryErr) => {
                        console.warn('[App] Monthly salary reminder setup error:', salaryErr);
                    });
                }

                // 4. Important payment reminder alerts: if notifications are disabled and user has active bills, alert them
                if (finalStatus !== 'granted') {
                    const warningDisabled = await isNotificationWarningDisabled();
                    if (!warningDisabled) {
                        const schedules = await getScheduledPayments();
                        const hasActiveSchedules = schedules.some(s => s.is_active === 1);
                        
                        if (hasActiveSchedules) {
                            Alert.alert(
                                "Notifications Disabled ⚠️",
                                "You have scheduled payments, but app notifications are turned off. You can enable them in Settings to receive your payment reminders.",
                                [
                                    { text: "Ignore", style: "cancel" },
                                    {
                                        text: "Don't Ask Again",
                                        onPress: async () => {
                                            await setNotificationWarningDisabled(true);
                                        },
                                    },
                                    { text: "Open Settings", onPress: () => Linking.openSettings() },
                                ]
                            );
                        }
                    }
                }
            } catch (err) {
                console.warn('Notification setup failed:', err);
            }
        };
        
        setupNotifications();

        // Unified notification response handler (for both cold start and background/foreground taps)
        const handleIncomingNotificationResponse = async (response: Notifications.NotificationResponse) => {
            if (!response || !response.notification) return;

            const responseId = response.notification.request.identifier;
            const action = response.actionIdentifier;
            const data = response.notification.request.content.data as any;
            const dedupeKey = `${responseId}_${action}`;

            // Prevent double-processing if both getLastNotificationResponseAsync and addNotificationResponseReceivedListener fire
            if (processedNotificationResponses.current.has(dedupeKey)) {
                return;
            }
            processedNotificationResponses.current.add(dedupeKey);
            if (processedNotificationResponses.current.size > 50) {
                const first = processedNotificationResponses.current.values().next().value;
                if (first) processedNotificationResponses.current.delete(first);
            }

            // 1. Remote push navigation or external link
            if (data?.url && typeof data.url === 'string') {
                Linking.openURL(data.url).catch(() => {});
                return;
            }
            if (data?.screen && typeof data.screen === 'string') {
                navigate(data.screen, data.params);
                return;
            }
            if (data?.type === 'ANNOUNCEMENT') {
                Alert.alert(
                    response.notification.request.content.title || 'Announcement',
                    response.notification.request.content.body || ''
                );
                return;
            }

            // 2. Budget Alert notification tap
            if (data?.type === 'BUDGET_ALERT') {
                navigate('ManageBudgets');
                return;
            }

            // 3. Group Settlement Notification tap (navigates straight to settling balances)
            if (data?.type === 'OPEN_GROUP_SETTLEMENT') {
                navigate('Root', {
                    screen: 'MainTabs',
                    params: {
                        screen: 'Groups',
                        params: {
                            openGroupId: data.groupId,
                            openTab: 'balances',
                        },
                    },
                });
                return;
            }

            // 4. Quick Action Notification Buttons & launcher shortcuts
            if (action === 'SCAN_UPI') {
                navigate('Root', {
                    screen: 'MainTabs',
                    params: {
                        screen: 'Dashboard',
                        params: { openScanner: true, _t: Date.now() },
                    },
                });
                return;
            }
            if (action === 'ADD_EXPENSE') {
                navigate('AddTransaction', { prefilledType: 'EXPENSE' });
                return;
            }
            if (action === 'ADD_INCOME') {
                navigate('AddTransaction', { prefilledType: 'INCOME' });
                return;
            }
            if (action === 'ADD_TRANSFER') {
                navigate('AddTransfer');
                return;
            }
            if (data?.type === 'QUICK_ACTION_SHORTCUT') {
                navigate('AddTransaction', { prefilledType: 'EXPENSE' });
                return;
            }

            // 5. Scheduled Payment Quick Action Buttons (ACCEPT, DELAY_1H) & notification tap
            if (action === 'ACCEPT' || action === 'DELAY_1H' || data?.type === 'SCHEDULED_PAYMENT') {
                if (action === 'ACCEPT' || action === 'DELAY_1H') {
                    const result = await handlePaymentNotificationAction(action, data, responseId);
                    if (result.handled && result.success) {
                        if (action === 'ACCEPT') {
                            Alert.alert("Payment Logged! ✅", `Your payment for ${data.title} was successfully processed.`);
                        } else if (action === 'DELAY_1H') {
                            Alert.alert("Reminder Snoozed ⏰", `We will remind you about ${data.title} in 1 hour.`);
                        }
                    } else if (result.handled && !result.success && result.message) {
                        Alert.alert("Notice", result.message);
                    }
                    navigate('Root', {
                        screen: 'MainTabs',
                        params: { screen: 'Dashboard', params: { _refresh: Date.now() } }
                    });
                    return;
                } else {
                    // Regular tap on scheduled payment notification body -> navigate to Dashboard
                    navigate('Root', {
                        screen: 'MainTabs',
                        params: { screen: 'Dashboard', params: { _refresh: Date.now() } }
                    });
                    return;
                }
            }

            // 6. Monthly Salary Reminder Notification & Action
            if (action === 'ADD_SALARY' || data?.type === 'SALARY_REMINDER') {
                navigate('AddTransaction', {
                    prefilledType: 'INCOME',
                    prefilledTitle: 'Salary',
                    title: 'Salary',
                    type: 'INCOME',
                });
                return;
            }

            // 7. App Release & Over-The-Air Update Notification
            if (action === 'UPDATE_NOW' || data?.type === 'APP_UPDATE') {
                if (data?.isOTA) {
                    Alert.alert(
                        'Instant Update Ready! 🚀',
                        'Restart CleverCash to apply the downloaded Over-The-Air update?',
                        [
                            { text: 'Later', style: 'cancel' },
                            {
                                text: 'Restart Now',
                                onPress: async () => {
                                    try {
                                        await Updates.reloadAsync();
                                    } catch (e: any) {
                                        Alert.alert('Restart Failed', e?.message || 'Please close and reopen the app to apply the update.');
                                    }
                                },
                            },
                        ]
                    );
                } else if (data?.downloadUrl) {
                    Alert.alert(
                        `CleverCash Update (v${data.version || ''}) 🚀`,
                        'A new version of CleverCash is available. Download and update now?',
                        [
                            { text: 'Later', style: 'cancel' },
                            {
                                text: 'Download Now',
                                onPress: () => openAppDownloadUrl(data.downloadUrl),
                            },
                        ]
                    );
                }
                return;
            }

            if (!data || !data.title) return;
        };

        // Check if app was opened by tapping a notification while closed (cold boot)
        Notifications.getLastNotificationResponseAsync().then((response) => {
            if (response) {
                handleIncomingNotificationResponse(response);
            }
        });

        // 5. Notification action buttons listener (warm boot / background / foreground)
        const responseListener = Notifications.addNotificationResponseReceivedListener(handleIncomingNotificationResponse);

        // 6. Native Phone Home Screen App Shortcuts (Launcher Long-Press Quick Actions)
        const setupHomeScreenShortcuts = async () => {
            // On Android, launcher shortcuts (scan_upi, add_expense, add_transfer) are statically
            // defined in res/xml/shortcuts.xml via the withAndroidShortcuts plugin.
            // Android's ShortcutManager rejects manipulating manifest shortcut IDs via dynamic APIs.
            if (Platform.OS === 'android') {
                return;
            }

            try {
                const supported = await QuickActions.isSupported();
                if (supported) {
                    await QuickActions.setItems([
                        {
                            id: 'ai_chat',
                            title: 'Ask AI',
                            subtitle: 'Offline financial assistant',
                            icon: 'sparkles',
                            params: { action: 'ASK_AI' },
                        },
                        {
                            id: 'scan_upi',
                            title: 'Scan UPI QR',
                            subtitle: 'Point camera at any QR code',
                            icon: 'upi_icon',
                            params: { action: 'SCAN_UPI' },
                        },
                        {
                            id: 'add_expense',
                            title: 'Add Expense',
                            subtitle: 'Log daily spending',
                            icon: 'add_expense_icon',
                            params: { action: 'ADD_EXPENSE' },
                        },
                        {
                            id: 'add_transfer',
                            title: 'Transfer',
                            subtitle: 'Between accounts',
                            icon: 'shuffle',
                            params: { action: 'ADD_TRANSFER' },
                        },
                    ]);
                }
            } catch {
                // Silently ignore if not supported or restricted by system
            }
        };
        setupHomeScreenShortcuts();

        // 7. Handle Native Launcher Shortcut Press (cold start or while running)
        const handleLauncherAction = (action: QuickActions.Action | null | undefined) => {
            if (!action) return;
            const actionId = (action.params?.action || action.id) as string;

            if (actionId === 'ai_chat' || actionId === 'ASK_AI' || actionId === 'ask_ai') {
                navigate('AiChat');
            } else if (actionId === 'scan_upi' || actionId === 'SCAN_UPI') {
                navigate('Root', {
                    screen: 'MainTabs',
                    params: {
                        screen: 'Dashboard',
                        params: { openScanner: true, _t: Date.now() },
                    },
                });
            } else if (actionId === 'add_expense' || actionId === 'ADD_EXPENSE') {
                navigate('AddTransaction', { prefilledType: 'EXPENSE' });
            } else if (actionId === 'add_transfer' || actionId === 'ADD_TRANSFER') {
                navigate('AddTransfer');
            }
        };

        if (QuickActions.initial) {
            handleLauncherAction(QuickActions.initial);
        }
        const quickActionSub = QuickActions.addListener(handleLauncherAction);

        return () => {
            linkingSubscription.remove();
            responseListener.remove();
            appStateSubscription.remove();
            quickActionSub.remove();
        };
    }, [isDbReady]);

    if (error || !isDbReady) {
        return <AppStartupLoadingScreen error={error} />;
    }

    return (
        <>
            {isLocked && <AppLockOverlay onUnlock={() => setIsLocked(false)} />}
            <AppNavigator />
        </>
    );
};

function AppRoot() {
    const { paperTheme, isDark, colors, isThemeLoaded } = useAppTheme();

    useEffect(() => {
        if (isThemeLoaded) {
            SplashScreen.hideAsync().catch(() => {});
        }
    }, [isThemeLoaded]);

    useEffect(() => {
        const timer = setTimeout(() => {
            SplashScreen.hideAsync().catch(() => {});
        }, 3000);
        return () => clearTimeout(timer);
    }, []);

    return (
        <PaperProvider theme={paperTheme}>
            <View style={{ flex: 1, backgroundColor: colors.background }}>
                <RootHarness />
                <ThemedAlertModal />
                <AutoRestoreModal />
                <StatusBar
                    barStyle={isDark ? 'light-content' : 'dark-content'}
                    backgroundColor={colors.headerBg}
                />
            </View>
        </PaperProvider>
    );
}

export default function App() {
    return (
        <SafeAreaProvider style={{ flex: 1, backgroundColor: '#000000' }}>
            <RootErrorBoundary>
                <ThemeProvider>
                    <CurrencyProvider>
                        <LanguageProvider>
                            <DatabaseProvider>
                            <AuthProvider>
                                <AppRoot />
                            </AuthProvider>
                            </DatabaseProvider>
                        </LanguageProvider>
                    </CurrencyProvider>
                </ThemeProvider>
            </RootErrorBoundary>
        </SafeAreaProvider>
    );
}

const styles = StyleSheet.create({
    centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000000', padding: 20 },
    errorText: { color: '#B00020', fontWeight: 'bold', fontSize: 16 },
});