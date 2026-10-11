// App.tsx
import React, { Component, ErrorInfo, ReactNode, useEffect, useState } from 'react';
import { StatusBar, View, ActivityIndicator, StyleSheet, Alert, Linking, AppState, AppStateStatus } from 'react-native'; 
// --- FIXED IMPORT: Added processScheduledPayments ---
import { getScheduledPayments, setupDefaultCategories, getPendingApprovals, approvePendingPayment, processScheduledPayments } from './src/database/services';
import * as Notifications from 'expo-notifications';
import { DatabaseProvider, useDatabase } from './src/context/DatabaseContext';
import AppNavigator from './src/navigation/AppNavigator';
import { PaperProvider, Text, MD3LightTheme } from 'react-native-paper';
import { isAppLockEnabled, initializeSecuritySettings } from './src/services/SecurityLockService';
import { checkAndRunAutoBackup } from './src/services/AutoBackupService';
import AppLockOverlay from './src/components/AppLockOverlay';
import { posthog } from './src/config/posthog';

import { setupNotificationCategories, scheduleDelayNotification } from './src/services/NotificationService';
import * as Application from 'expo-application';

import { ThemeProvider, useAppTheme } from './src/context/ThemeContext';
import { AuthProvider } from './src/context/AuthContext';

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
}

class PostHogErrorBoundary extends Component<PostHogErrorBoundaryProps, PostHogErrorBoundaryState> {
    state: PostHogErrorBoundaryState = { hasError: false };

    static getDerivedStateFromError(): PostHogErrorBoundaryState {
        return { hasError: true };
    }

    componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        // --- POSTHOG FIX: Use capture with $exception ---
        posthog?.capture('$exception', {
            error_message: error.message,
            component_stack: errorInfo.componentStack ?? null,
        });
    }

    render() {
        if (this.state.hasError) {
            return (
                <View style={styles.centerContainer}>
                    <Text style={styles.errorText}>Something went wrong. Please restart the app.</Text>
                </View>
            );
        }

        return this.props.children;
    }
}

const checkForUpdates = async () => {
    try {
        const response = await fetch('https://ayanmalaviya.github.io/clevercash.prod/version.json');
        const data = await response.json();
        const currentVersion = Application.nativeApplicationVersion || '1.0.0';
        
        if (data.latestVersion.localeCompare(currentVersion, undefined, { numeric: true }) > 0) {
            Alert.alert(
                "Update Available! 🚀",
                `Version ${data.latestVersion} is ready. You are currently on ${currentVersion}.\n\nWhat's new: ${data.releaseNotes}`,
                [
                    { text: "Later", style: "cancel" },
                    { text: "Update Now", onPress: () => Linking.openURL(data.downloadUrl) }
                ]
            );
        }
    } catch (error) {
        console.log("Silent fail: Could not check for updates", error);
    }
};

const RootHarness = () => {
    const { isDbReady, error } = useDatabase();
    const [isLocked, setIsLocked] = useState(false);

    useEffect(() => {
        if (!isDbReady) return;

        checkForUpdates();
        setupDefaultCategories();
        initializeSecuritySettings();
        checkAndRunAutoBackup();

        const checkInitialLock = async () => {
            const enabled = await isAppLockEnabled();
            if (enabled) setIsLocked(true);
        };
        checkInitialLock();

        const appStateSubscription = AppState.addEventListener('change', async (nextAppState: AppStateStatus) => {
            if (nextAppState === 'background' || nextAppState === 'inactive') {
                const enabled = await isAppLockEnabled();
                if (enabled) setIsLocked(true);
            } else if (nextAppState === 'active') {
                checkAndRunAutoBackup();
            }
        });

        const setupNotifications = async () => {
            try {
                const { status: existingStatus } = await Notifications.getPermissionsAsync();
                let finalStatus = existingStatus;
                
                if (existingStatus !== 'granted') {
                    const { status } = await Notifications.requestPermissionsAsync();
                    finalStatus = status;
                }
                
                if (finalStatus !== 'granted') {
                    const schedules = await getScheduledPayments();
                    const hasActiveSchedules = schedules.some(s => s.is_active === 1);
                    
                    if (hasActiveSchedules) {
                        Alert.alert(
                            "Notifications Disabled ⚠️",
                            "You have scheduled payments, but your app notifications are turned off. You must enable them in Settings to receive your payment reminders!",
                            [
                                { text: "Ignore", style: "cancel" },
                                { text: "Open Settings", onPress: () => Linking.openSettings() }
                            ]
                        );
                    }
                } else {
                    await setupNotificationCategories();
                }
            } catch (err) {
                console.warn('Notification permission request failed:', err);
            }
        };
        
        setupNotifications();

        // --- FIXED NOTIFICATION LISTENER ---
        const responseListener = Notifications.addNotificationResponseReceivedListener(async (response) => {
            const action = response.actionIdentifier;
            const data = response.notification.request.content.data as { type?: string; title: string; amount: number };
            const notificationId = response.notification.request.identifier;

            if (!data || !data.title) return;

            if (action === 'ACCEPT') {
                await Notifications.dismissNotificationAsync(notificationId);
                
                try {
                    // 1. THE MISSING LINK: Force due schedules into the Pending Approvals table first!
                    await processScheduledPayments();
                    
                    // 2. Now fetch them
                    const pending = await getPendingApprovals();
                    
                    // 3. Match flexibly using Number() to prevent string/float mismatch errors
                    const match = pending.find(p => p.title === data.title && Number(p.amount) === Number(data.amount));
                    
                    if (match) {
                        // 4. Auto-approve it without a prompt!
                        await approvePendingPayment(match.id);
                        
                        // Just show a quick success message so they know it worked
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

        return () => {
            responseListener.remove();
            appStateSubscription.remove(); 
        };
    }, [isDbReady]);

    if (error) {
        return (
            <View style={styles.centerContainer}>
                <Text style={styles.errorText}>Critical Error: {error.message}</Text>
            </View>
        );
    }

    if (!isDbReady) {
        return (
            <View style={styles.centerContainer}>
                <ActivityIndicator size="large" color="#6200ee" />
                <Text style={styles.loadingText}>Initializing local database...</Text>
            </View>
        );
    }

    return (
        <>
            {isLocked && <AppLockOverlay onUnlock={() => setIsLocked(false)} />}
            <AppNavigator />
        </>
    );
};

function AppRoot() {
    const { paperTheme, isDark, colors } = useAppTheme();

    return (
        <PaperProvider theme={paperTheme}>
            <RootHarness />
            <StatusBar
                barStyle={isDark ? 'light-content' : 'dark-content'}
                backgroundColor={colors.headerBg}
            />
        </PaperProvider>
    );
}

export default function App() {
    return (
        <PostHogErrorBoundary>
            <ThemeProvider>
                <DatabaseProvider>
                    <AuthProvider>
                        <AppRoot />
                    </AuthProvider>
                </DatabaseProvider>
            </ThemeProvider>
        </PostHogErrorBoundary>
    );
}

const styles = StyleSheet.create({
    centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f5f5f5', padding: 20 },
    errorText: { color: '#B00020', fontWeight: 'bold', fontSize: 16 },
    loadingText: { marginTop: 16, fontSize: 16, color: '#666' }
});