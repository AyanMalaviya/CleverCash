import React, { Component, ErrorInfo, ReactNode, useEffect, useRef, useState } from 'react';
import { Alert, AppState, AppStateStatus, Linking, Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Text } from 'react-native-paper';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as QuickActions from 'expo-quick-actions';

import { captureTelemetryError } from '../config/posthog';
import { useAuth } from '../context/AuthContext';
import { useDatabase } from '../context/DatabaseContext';
import { getScheduledPayments, processScheduledPayments } from '../database/services';
import { APP_ROUTES, navigateToScreen } from '../navigation/routes';
import { checkAndRunAutoBackup } from '../services/AutoBackupService';
import { formatCurrencyAmount } from '../services/CurrencyService';
import { logNotificationAlert, markNotificationRead } from '../services/ActivityLogService';
import { sendBugReportEmail } from '../services/ErrorReporterService';
import { subscribeToMyGroupNotifications } from '../services/GroupService';
import {
    handlePaymentNotificationAction,
    scheduleMonthlySalaryReminder,
    setupNotificationCategories,
    syncScheduledPaymentNotifications,
} from '../services/NotificationService';
import { registerBackgroundNotificationTask } from '../services/NotificationBackgroundTask';
import {
    dismissQuickActionNotification,
    isQuickActionsEnabled,
    isNotificationWarningDisabled,
    publishQuickActionNotification,
    setNotificationWarningDisabled,
    setupQuickActionCategories,
} from '../services/QuickActionService';
import { disablePrivacyMode, enablePrivacyMode, initializeSecuritySettings, isAppLockEnabled } from '../services/SecurityLockService';
import { setupThemedAlert } from '../services/ThemedAlertService';
import { checkAppUpdate } from '../services/UpdateService';
import { cancelIdleTask, IdleTaskHandle, runIdleQueue, scheduleIdleTask } from '../utils/idleTask';
import AppLockOverlay from './AppLockOverlay';
import { AppStartupLoadingScreen } from './AppStartupLoadingScreen';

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

export class RootErrorBoundary extends Component<RootErrorBoundaryProps, RootErrorBoundaryState> {
    state: RootErrorBoundaryState = { hasError: false, error: null };

    static getDerivedStateFromError(error: Error): RootErrorBoundaryState {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        console.error('App Boundary Error:', error, errorInfo);
        captureTelemetryError(error, 'RootErrorBoundary', {
            componentStack: (errorInfo?.componentStack || '').slice(0, 500),
        });
    }

    render() {
        if (this.state.hasError) {
            return (
                <View style={styles.centerContainer}>
                    <Text style={styles.errorText}>Something went wrong.</Text>
                    <Text style={styles.errorSubtext}>
                        An unexpected technical issue occurred. You can retry loading or send a report to help fix it.
                    </Text>
                    <View style={styles.errorBtnRow}>
                        <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => this.setState({ hasError: false, error: null })}
                            style={[styles.errorActionBtn, { backgroundColor: '#10b981' }]}
                        >
                            <Text style={styles.errorActionBtnText}>Try Again</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={() => {
                                sendBugReportEmail({
                                    error: this.state.error,
                                    context: 'App Fatal Error',
                                });
                            }}
                            style={[styles.errorActionBtn, { backgroundColor: '#6366f1' }]}
                        >
                            <Text style={styles.errorActionBtnText}>Report Bug</Text>
                        </TouchableOpacity>
                    </View>
                </View>
            );
        }

        return this.props.children;
    }
}

export function RootHarness({
    children,
    fontsReady = true,
}: {
    children: ReactNode;
    fontsReady?: boolean;
}) {
    const {
        isDbReady,
        error,
        initProgress = 0.25,
        initStageText = 'Securing your offline vault...',
        retryInit,
    } = useDatabase();
    const { user } = useAuth();
    const [isLocked, setIsLocked] = useState(false);
    const [bootBarComplete, setBootBarComplete] = useState(false);
    const processedNotificationResponses = useRef<Set<string>>(new Set());

    const readyForApp = isDbReady && fontsReady && !error;
    const isUiMounted = readyForApp && bootBarComplete;
    const isUiMountedRef = useRef(false);
    const pendingNotificationResponseRef = useRef<Notifications.NotificationResponse | null>(null);
    const responseHandlerRef = useRef<((response: Notifications.NotificationResponse) => Promise<void>) | null>(null);

    useEffect(() => {
        if (!readyForApp) {
            return;
        }
        const timer = setTimeout(() => {
            setBootBarComplete(true);
        }, 450);
        return () => clearTimeout(timer);
    }, [readyForApp]);

    useEffect(() => {
        isUiMountedRef.current = isUiMounted;
        if (!isUiMounted) {
            return;
        }
        const handler = responseHandlerRef.current;
        if (!handler) {
            return;
        }
        const queued = pendingNotificationResponseRef.current;
        if (queued) {
            pendingNotificationResponseRef.current = null;
            void handler(queued);
            return;
        }
        Notifications.getLastNotificationResponseAsync()
            .then((response) => {
                if (response && isUiMountedRef.current) {
                    return responseHandlerRef.current?.(response);
                }
                return undefined;
            })
            .catch(() => {});
    }, [isUiMounted]);

    const handleRetryBoot = () => {
        setBootBarComplete(false);
        retryInit();
    };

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

                await setupNotificationCategories();

                const groupNotifDedupeKey = `group_${notif.groupId || 'g'}_${notif.id || notif.createdAt || title}_${notif.amount || 0}`;
                await logNotificationAlert({
                    action: String(notif.type || 'GROUP_SETTLEMENT'),
                    title,
                    details: body,
                    source: notif.groupName ? `Group: ${notif.groupName}` : 'CleverSplit',
                    dedupeKey: groupNotifDedupeKey,
                    metadata: {
                        type: 'OPEN_GROUP_SETTLEMENT',
                        groupId: notif.groupId,
                        groupName: notif.groupName,
                        amount: notif.amount,
                        fromName: notif.fromName,
                        toName: notif.toName,
                    },
                });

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
                            dedupeKey: groupNotifDedupeKey,
                        },
                        sound: true,
                    },
                    trigger: Platform.OS === 'android' ? { channelId: 'group-activity' } : null,
                });
            } catch (err) {
                console.warn('Failed to present group settlement notification:', err);
            }
        });
        return () => unsub();
    }, [user?.uid]);

    useEffect(() => {
        if (!isDbReady) return;

        const cancelStartupIdleQueue = runIdleQueue(
            [
                () => checkAppUpdate(false),
                () => checkAndRunAutoBackup(),
            ],
            { timeout: 1500 }
        );

        let resumeIdleHandle: IdleTaskHandle | null = null;
        let shortcutsIdleHandle: IdleTaskHandle | null = null;
        let notifSetupIdleHandle: IdleTaskHandle | null = null;

        const checkInitialLock = async () => {
            const initResult = await initializeSecuritySettings() as unknown;
            if (typeof initResult === 'boolean') {
                setIsLocked(initResult);
                return;
            }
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
                const enabled = await isAppLockEnabled();
                if (enabled) {
                    await enablePrivacyMode();
                } else {
                    await disablePrivacyMode();
                }
                cancelIdleTask(resumeIdleHandle);
                resumeIdleHandle = scheduleIdleTask(() => {
                    checkAndRunAutoBackup();
                    processScheduledPayments()
                        .then(() => syncScheduledPaymentNotifications())
                        .catch(() => {});
                }, { timeout: 1500 });
            }
        });

        const setupNotifications = async () => {
            try {
                await registerBackgroundNotificationTask();
                await setupNotificationCategories();
                await setupQuickActionCategories();

                const { status: existingStatus } = await Notifications.getPermissionsAsync();
                let finalStatus = existingStatus;

                if (existingStatus !== 'granted') {
                    const { status } = await Notifications.requestPermissionsAsync();
                    finalStatus = status;
                }

                const quickEnabled = await isQuickActionsEnabled();
                if (quickEnabled && finalStatus === 'granted') {
                    await publishQuickActionNotification();
                } else {
                    await dismissQuickActionNotification();
                }

                if (finalStatus === 'granted') {
                    processScheduledPayments()
                        .then(() => syncScheduledPaymentNotifications())
                        .catch((syncErr) => {
                            console.warn('[App] Scheduled payment sync error:', syncErr);
                        });

                    scheduleMonthlySalaryReminder().catch((salaryErr) => {
                        console.warn('[App] Monthly salary reminder setup error:', salaryErr);
                    });
                } else {
                    processScheduledPayments().catch(() => {});
                }

                if (finalStatus !== 'granted') {
                    const warningDisabled = await isNotificationWarningDisabled();
                    if (!warningDisabled) {
                        const schedules = await getScheduledPayments();
                        const hasActiveSchedules = schedules.some((s) => s.is_active === 1);

                        if (hasActiveSchedules) {
                            Alert.alert(
                                'Notifications Disabled ⚠️',
                                'You have scheduled payments, but app notifications are turned off. You can enable them in Settings to receive your payment reminders.',
                                [
                                    { text: 'Ignore', style: 'cancel' },
                                    {
                                        text: "Don't Ask Again",
                                        onPress: async () => {
                                            await setNotificationWarningDisabled(true);
                                        },
                                    },
                                    { text: 'Open Settings', onPress: () => Linking.openSettings() },
                                ]
                            );
                        }
                    }
                }
            } catch (err) {
                console.warn('Notification setup failed:', err);
            }
        };

        notifSetupIdleHandle = scheduleIdleTask(() => {
            setupNotifications();
        }, { timeout: 1200 });

        const handleIncomingNotificationResponse = async (response: Notifications.NotificationResponse) => {
            if (!response || !response.notification) return;

            if (!isUiMountedRef.current) {
                pendingNotificationResponseRef.current = response;
                return;
            }

            const responseId = response.notification.request.identifier;
            const action = response.actionIdentifier;
            const data = response.notification.request.content.data as Record<string, any> | undefined;
            const dedupeKey = `${responseId}_${action}`;

            if (processedNotificationResponses.current.has(dedupeKey)) {
                return;
            }
            processedNotificationResponses.current.add(dedupeKey);
            if (processedNotificationResponses.current.size > 50) {
                const first = processedNotificationResponses.current.values().next().value;
                if (first) processedNotificationResponses.current.delete(first);
            }

            Notifications.clearLastNotificationResponseAsync?.().catch(() => {});

            if (data?.activityLogId) {
                markNotificationRead(Number(data.activityLogId)).catch(() => {});
            }

            if (data?.type === 'TEST_NOTIFICATION') {
                router.push({
                    pathname: APP_ROUTES.ACTIVITY,
                    params: { initialTab: 'NOTIFICATIONS', _t: String(Date.now()) },
                });
                return;
            }

            if (action === 'ADD_SALARY' || data?.type === 'SALARY_REMINDER') {
                const salaryTitle =
                    typeof data?.prefilledTitle === 'string' && data.prefilledTitle.trim()
                        ? data.prefilledTitle.trim()
                        : 'Salary';
                router.push({
                    pathname: APP_ROUTES.ADD_TRANSACTION,
                    params: {
                        prefilledType: 'INCOME',
                        prefilledTitle: salaryTitle,
                        title: salaryTitle,
                        type: 'INCOME',
                    },
                });
                return;
            }
            if (data?.screen && typeof data.screen === 'string') {
                navigateToScreen(data.screen, data.params);
                return;
            }

            if (data?.type === 'BUDGET_ALERT') {
                router.push(APP_ROUTES.MANAGE_BUDGETS);
                return;
            }

            if (data?.type === 'OPEN_GROUP_SETTLEMENT') {
                router.push({
                    pathname: APP_ROUTES.GROUPS,
                    params: {
                        openGroupId: String(data.groupId ?? ''),
                        openTab: 'balances',
                    },
                });
                return;
            }

            if (action === 'SCAN_UPI') {
                router.push({
                    pathname: APP_ROUTES.DASHBOARD,
                    params: { openScanner: '1', _t: String(Date.now()) },
                });
                return;
            }
            if (action === 'ADD_EXPENSE') {
                router.push({
                    pathname: APP_ROUTES.ADD_TRANSACTION,
                    params: { prefilledType: 'EXPENSE' },
                });
                return;
            }
            if (action === 'ADD_INCOME') {
                router.push({
                    pathname: APP_ROUTES.ADD_TRANSACTION,
                    params: { prefilledType: 'INCOME' },
                });
                return;
            }
            if (action === 'ADD_TRANSFER') {
                router.push(APP_ROUTES.ADD_TRANSFER);
                return;
            }
            if (data?.type === 'QUICK_ACTION_SHORTCUT') {
                router.push({
                    pathname: APP_ROUTES.ADD_TRANSACTION,
                    params: { prefilledType: 'EXPENSE' },
                });
                return;
            }

            if (action === 'ACCEPT' || action === 'DELAY_1H' || action === 'REJECT' || data?.type === 'SCHEDULED_PAYMENT') {
                if ((action === 'ACCEPT' || action === 'DELAY_1H' || action === 'REJECT') && data) {
                    const result = await handlePaymentNotificationAction(action, data as any, responseId);
                    if (result.handled && result.success) {
                        if (action === 'ACCEPT') {
                            if (result.alreadyProcessed) {
                                Alert.alert(
                                    'Already Logged ✓',
                                    result.message || `Payment for ${data.title ?? 'scheduled payment'} was already processed.`
                                );
                            } else {
                                Alert.alert(
                                    'Payment Logged! ✅',
                                    `Your payment for ${data.title ?? 'scheduled payment'} was successfully processed.`
                                );
                            }
                        } else if (action === 'REJECT') {
                            Alert.alert(
                                'Payment Skipped ⏭️',
                                result.message || `Skipped scheduled occurrence for ${data.title ?? 'scheduled payment'}.`
                            );
                        } else if (action === 'DELAY_1H') {
                            Alert.alert('Reminder Snoozed ⏰', `We will remind you about ${data.title ?? 'scheduled payment'} in 1 hour.`);
                        }
                    } else if (result.handled && !result.success && result.message) {
                        Alert.alert('Notice', result.message);
                    }
                }
                router.replace({
                    pathname: APP_ROUTES.DASHBOARD,
                    params: { _refresh: String(Date.now()) },
                });
                return;
            }
        };

        responseHandlerRef.current = handleIncomingNotificationResponse;

        if (isUiMountedRef.current) {
            Notifications.getLastNotificationResponseAsync()
                .then((response) => {
                    if (response && isUiMountedRef.current) {
                        return handleIncomingNotificationResponse(response);
                    }
                    return undefined;
                })
                .catch(() => {});
        }

        const receivedListener = Notifications.addNotificationReceivedListener((notification) => {
            const content = notification?.request?.content;
            const data = (content?.data as Record<string, any> | undefined) || {};
            const notifType = data.type;

            if (
                notifType === 'QUICK_ACTION_SHORTCUT' ||
                notifType === 'PAYMENT_APPROVED_CONFIRMATION' ||
                notifType === 'PAYMENT_SKIPPED_CONFIRMATION' ||
                notifType === 'NOTIFICATION_SNOOZE_CONFIRMATION'
            ) {
                return;
            }

            if (notifType === 'SCHEDULED_PAYMENT') {
                const dueDayKey = new Date().toISOString().slice(0, 10);
                processScheduledPayments()
                    .then(() => syncScheduledPaymentNotifications())
                    .catch(() => {});
                logNotificationAlert({
                    action: 'PAYMENT_DUE',
                    title: content?.title ? String(content.title).replace(/^💸\s*/, '') : `Payment Due: ${data.title || 'Scheduled Payment'}`,
                    details: content?.body || undefined,
                    accountId: data.accountId ? Number(data.accountId) : null,
                    delta: data.amount ? (data.paymentType === 'INCOME' ? Number(data.amount) : -Number(data.amount)) : null,
                    source: 'Scheduled Payment',
                    dedupeKey: `payment_due_${data.scheduleId || data.pendingId || notification.request.identifier}_${dueDayKey}`,
                    metadata: {
                        type: 'SCHEDULED_PAYMENT',
                        scheduleId: data.scheduleId,
                        pendingId: data.pendingId,
                        title: data.title,
                        amount: data.amount,
                        paymentType: data.paymentType || 'EXPENSE',
                        accountId: data.accountId,
                        categoryId: data.categoryId ?? null,
                        dueDate: data.dueDate ?? new Date().toISOString(),
                    },
                }).catch(() => {});
                return;
            }

            if (notifType === 'SALARY_REMINDER') {
                const monthKey = new Date().toISOString().slice(0, 7);
                logNotificationAlert({
                    action: 'SALARY_REMINDER_DUE',
                    title: content?.title || 'Payday Reminder',
                    details: content?.body || 'Tap Log Salary to record your monthly income.',
                    source: 'Salary Reminder',
                    dedupeKey: `salary_due_${monthKey}`,
                    metadata: {
                        type: 'SALARY_REMINDER',
                        prefilledType: 'INCOME',
                        prefilledTitle: data.prefilledTitle || 'Salary',
                    },
                }).catch(() => {});
                scheduleMonthlySalaryReminder(true).catch(() => {});
                return;
            }

            if (content?.title) {
                logNotificationAlert({
                    action: String(notifType || 'SYSTEM_NOTIFICATION'),
                    title: String(content.title),
                    details: content.body || undefined,
                    source: 'Notification',
                    dedupeKey: typeof data.dedupeKey === 'string' ? data.dedupeKey : `notif_${notification.request.identifier}`,
                    metadata: data,
                }).catch(() => {});
            }
        });

        const responseListener = Notifications.addNotificationResponseReceivedListener(handleIncomingNotificationResponse);

        const setupHomeScreenShortcuts = async () => {
            if (Platform.OS === 'android') {
                return;
            }
            try {
                const supported = await QuickActions.isSupported();
                if (supported) {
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
                            icon: 'shuffle',
                            params: { action: 'ADD_TRANSFER' },
                        },
                    ]);
                }
            } catch {
                // Silently ignore if not supported or restricted by system
            }
        };
        shortcutsIdleHandle = scheduleIdleTask(() => {
            setupHomeScreenShortcuts();
        }, { timeout: 2000 });

        const handleLauncherAction = (action: QuickActions.Action | null | undefined) => {
            if (!action) return;
            const actionId = (action.params?.action || action.id) as string;

            if (actionId === 'scan_upi' || actionId === 'SCAN_UPI') {
                router.push({
                    pathname: APP_ROUTES.DASHBOARD,
                    params: { openScanner: '1', _t: String(Date.now()) },
                });
            } else if (actionId === 'add_expense' || actionId === 'ADD_EXPENSE') {
                router.push({
                    pathname: APP_ROUTES.ADD_TRANSACTION,
                    params: { prefilledType: 'EXPENSE' },
                });
            } else if (actionId === 'add_transfer' || actionId === 'ADD_TRANSFER') {
                router.push(APP_ROUTES.ADD_TRANSFER);
            }
        };

        if (QuickActions.initial) {
            handleLauncherAction(QuickActions.initial);
        }
        const quickActionSub = QuickActions.addListener(handleLauncherAction);

        return () => {
            responseHandlerRef.current = null;
            cancelStartupIdleQueue();
            cancelIdleTask(resumeIdleHandle);
            cancelIdleTask(shortcutsIdleHandle);
            cancelIdleTask(notifSetupIdleHandle);
            receivedListener.remove();
            responseListener.remove();
            appStateSubscription.remove();
            quickActionSub.remove();
        };
    }, [isDbReady]);

    if (error || !isDbReady || !fontsReady || !bootBarComplete) {
        const readyToReveal = isDbReady && fontsReady && !error;
        const progress = readyToReveal ? 1 : isDbReady && !fontsReady ? Math.max(initProgress, 0.88) : initProgress;
        const statusText = readyToReveal
            ? 'Ready!'
            : isDbReady && !fontsReady
                ? 'Loading icons & interface...'
                : initStageText;
        return (
            <AppStartupLoadingScreen
                error={error}
                onRetry={handleRetryBoot}
                progress={progress}
                statusText={statusText}
            />
        );
    }

    return (
        <>
            {isLocked && <AppLockOverlay onUnlock={() => setIsLocked(false)} />}
            {children}
        </>
    );
}

const styles = StyleSheet.create({
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: '#000000',
        padding: 20,
    },
    errorText: {
        color: '#B00020',
        fontWeight: 'bold',
        fontSize: 16,
    },
    errorSubtext: {
        fontSize: 13,
        color: '#94a3b8',
        textAlign: 'center',
        marginHorizontal: 24,
        marginVertical: 8,
    },
    errorBtnRow: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 12,
    },
    errorActionBtn: {
        paddingHorizontal: 18,
        paddingVertical: 10,
        borderRadius: 12,
    },
    errorActionBtnText: {
        color: '#ffffff',
        fontWeight: '700',
        fontSize: 14,
    },
});
