// App.tsx
import React, { Component, ErrorInfo, ReactNode, useEffect, useState } from 'react';
import { StatusBar, View, ActivityIndicator, StyleSheet, Alert, Linking, AppState, AppStateStatus, TouchableOpacity } from 'react-native'; 
// --- FIXED IMPORT: Added processScheduledPayments ---
import { getScheduledPayments, setupDefaultCategories, getPendingApprovals, approvePendingPayment, processScheduledPayments } from './src/database/services';
import * as SplashScreen from 'expo-splash-screen';
import * as SystemUI from 'expo-system-ui';

// Keep native splash visible until theme is ready
SplashScreen.preventAutoHideAsync().catch(() => {});
SystemUI.setBackgroundColorAsync('#000000').catch(() => {});

import * as Notifications from 'expo-notifications';
import * as QuickActions from 'expo-quick-actions';
import { Platform } from 'react-native';
import { DatabaseProvider, useDatabase } from './src/context/DatabaseContext';
import AppNavigator, { navigate } from './src/navigation/AppNavigator';
import { PaperProvider, Text } from 'react-native-paper';
import { isAppLockEnabled, initializeSecuritySettings, enablePrivacyMode, disablePrivacyMode } from './src/services/SecurityLockService';
import { checkAndRunAutoBackup } from './src/services/AutoBackupService';
import AppLockOverlay from './src/components/AppLockOverlay';
import { AppStartupLoadingScreen } from './src/components/AppStartupLoadingScreen';
import { setupThemedAlert } from './src/services/ThemedAlertService';
import ThemedAlertModal from './src/components/ThemedAlertModal';
import { sendBugReportEmail } from './src/services/ErrorReporterService';

setupThemedAlert();

import { setupNotificationCategories, scheduleDelayNotification } from './src/services/NotificationService';
import { checkAppUpdate } from './src/services/UpdateService';
import {
    setupQuickActionCategories,
    publishQuickActionNotification,
    dismissQuickActionNotification,
    isQuickActionsEnabled,
    isNotificationWarningDisabled,
    setNotificationWarningDisabled,
} from './src/services/QuickActionService';
import * as Application from 'expo-application';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider, useAppTheme } from './src/context/ThemeContext';
import { CurrencyProvider } from './src/context/CurrencyContext';
import { LanguageProvider } from './src/context/LanguageContext';
import { formatCurrencyAmount } from './src/services/CurrencyService';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { subscribeToMyGroupNotifications } from './src/services/GroupService';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

interface PostHogErrorBoundaryProps {
    children: ReactNode;
}

interface PostHogErrorBoundaryState {
    hasError: boolean;
    error: Error | null;
}

class PostHogErrorBoundary extends Component<PostHogErrorBoundaryProps, PostHogErrorBoundaryState> {
    state: PostHogErrorBoundaryState = { hasError: false, error: null };

    static getDerivedStateFromError(error: Error): PostHogErrorBoundaryState {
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
            if (nextAppState === 'background' || nextAppState === 'inactive') {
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

                // 3. Important payment reminder alerts: if notifications are disabled and user has active bills, alert them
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

        // Check if app was opened by tapping a notification while closed
        Notifications.getLastNotificationResponseAsync().then((response) => {
            if (response) {
                const data = response.notification.request.content.data as any;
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
                } else if (data?.type === 'BUDGET_ALERT') {
                    navigate('ManageBudgets');
                }
            }
        });

        // 5. Notification action buttons listener (Quick actions & scheduled payment actions)
        const responseListener = Notifications.addNotificationResponseReceivedListener(async (response) => {
            const action = response.actionIdentifier;
            const data = response.notification.request.content.data as any;
            const notificationId = response.notification.request.identifier;

            // Handle Budget Alert notification tap
            if (data?.type === 'BUDGET_ALERT') {
                navigate('ManageBudgets');
                return;
            }

            // Handle Group Settlement Notification tap (navigates straight to settling balances)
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

            // Handle Quick Action Notification Buttons & tap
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

            if (!data || !data.title) return;

            if (action === 'ACCEPT') {
                await Notifications.dismissNotificationAsync(notificationId);
                
                try {
                    await processScheduledPayments();
                    const pending = await getPendingApprovals();
                    const match = pending.find(p => p.title === data.title && Number(p.amount) === Number(data.amount));
                    
                    if (match) {
                        await approvePendingPayment(match.id);
                        Alert.alert("Payment Logged! ✅", `Your payment for ${data.title} was successfully processed.`);
                    } 
                } catch (e) {
                    console.error("Auto-approve failed:", e);
                }

            } else if (action === 'DELAY_1H') {
                await Notifications.dismissNotificationAsync(notificationId);
                await scheduleDelayNotification(data.title, data.amount);
                Alert.alert("Reminder Set ⏰", `We'll remind you about ${data.title} in 1 hour.`);
            }
        });

        // 6. Native Phone Home Screen App Shortcuts (Launcher Long-Press Quick Actions)
        const setupHomeScreenShortcuts = async () => {
            try {
                // Ensure native Activity is fully attached on Android before invoking ShortcutManager
                setTimeout(async () => {
                    try {
                        await QuickActions.setItems([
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
                                icon: Platform.OS === 'ios' ? 'shuffle' : undefined,
                                params: { action: 'ADD_TRANSFER' },
                            },
                        ]);
                    } catch (innerErr) {
                        console.warn('QuickActions.setItems error:', innerErr);
                    }
                }, 400);
            } catch (err) {
                console.warn('Failed to register home screen launcher shortcuts:', err);
            }
        };
        setupHomeScreenShortcuts();

        // 7. Handle Native Launcher Shortcut Press (cold start or while running)
        const handleLauncherAction = (action: QuickActions.Action | null | undefined) => {
            if (!action) return;
            const actionId = (action.params?.action || action.id) as string;

            if (actionId === 'scan_upi' || actionId === 'SCAN_UPI') {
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
            <PostHogErrorBoundary>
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
            </PostHogErrorBoundary>
        </SafeAreaProvider>
    );
}

const styles = StyleSheet.create({
    centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#000000', padding: 20 },
    errorText: { color: '#B00020', fontWeight: 'bold', fontSize: 16 },
    loadingText: { marginTop: 16, fontSize: 16, color: '#666' }
});