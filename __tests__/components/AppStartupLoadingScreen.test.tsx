import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react-native';
import { Alert, Text } from 'react-native';
import { PaperProvider } from 'react-native-paper';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { AppStartupLoadingScreen } from '../../src/components/AppStartupLoadingScreen';
import { RootHarness } from '../../src/components/RootBootstrap';
import { handlePaymentNotificationAction } from '../../src/services/NotificationService';

jest.mock('../../src/config/posthog', () => ({
    posthog: null,
    captureTelemetryError: jest.fn(),
}));

jest.mock('expo-notifications', () => ({
    setNotificationHandler: jest.fn(),
    setNotificationCategoryAsync: jest.fn(async () => {}),
    scheduleNotificationAsync: jest.fn(async () => 'mock-notif-id'),
    cancelScheduledNotificationAsync: jest.fn(async () => {}),
    getAllScheduledNotificationsAsync: jest.fn(async () => []),
    dismissNotificationAsync: jest.fn(async () => {}),
    getPermissionsAsync: jest.fn(async () => ({ status: 'denied' })),
    requestPermissionsAsync: jest.fn(async () => ({ status: 'denied' })),
    getLastNotificationResponseAsync: jest.fn(async () => null),
    clearLastNotificationResponseAsync: jest.fn(async () => {}),
    addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
    addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
}));

jest.mock('expo-quick-actions', () => ({
    isSupported: jest.fn(async () => false),
    setItems: jest.fn(async () => {}),
    initial: null,
    addListener: jest.fn(() => ({ remove: jest.fn() })),
}));

const mockUseDatabase = jest.fn();

jest.mock('../../src/context/DatabaseContext', () => ({
    useDatabase: () => mockUseDatabase(),
}));

jest.mock('../../src/context/AuthContext', () => ({
    useAuth: () => ({ user: null }),
}));

jest.mock('../../src/context/ThemeContext', () => {
    const actual = jest.requireActual('../../src/context/ThemeContext');
    return {
        ...actual,
        useAppTheme: () => ({
            colors: actual.midnightColors,
            isDark: true,
            themeMode: 'MIDNIGHT',
        }),
    };
});

jest.mock('../../src/database/services', () => ({
    getScheduledPayments: jest.fn(async () => []),
    processScheduledPayments: jest.fn(async () => {}),
    setupDefaultCategories: jest.fn(async () => {}),
}));

jest.mock('../../src/services/AutoBackupService', () => ({
    checkAndRunAutoBackup: jest.fn(async () => {}),
}));

jest.mock('../../src/services/NotificationService', () => ({
    handlePaymentNotificationAction: jest.fn(async () => {}),
    scheduleMonthlySalaryReminder: jest.fn(async () => {}),
    setupNotificationCategories: jest.fn(async () => {}),
    syncScheduledPaymentNotifications: jest.fn(async () => {}),
}));

jest.mock('../../src/services/QuickActionService', () => ({
    dismissQuickActionNotification: jest.fn(async () => {}),
    isQuickActionsEnabled: jest.fn(async () => false),
    isNotificationWarningDisabled: jest.fn(async () => true),
    publishQuickActionNotification: jest.fn(async () => {}),
    setNotificationWarningDisabled: jest.fn(async () => {}),
    setupQuickActionCategories: jest.fn(async () => {}),
}));

jest.mock('../../src/services/SecurityLockService', () => ({
    disablePrivacyMode: jest.fn(async () => {}),
    enablePrivacyMode: jest.fn(async () => {}),
    initializeSecuritySettings: jest.fn(async () => {}),
    isAppLockEnabled: jest.fn(async () => false),
}));

jest.mock('../../src/services/UpdateService', () => ({
    checkAppUpdate: jest.fn(async () => {}),
}));

jest.mock('../../src/services/GroupService', () => ({
    subscribeToMyGroupNotifications: jest.fn(() => jest.fn()),
}));

describe('<AppStartupLoadingScreen /> & RootHarness boot progress bar', () => {
    beforeEach(() => {
        jest.useFakeTimers();
        jest.clearAllMocks();
    });

    afterEach(() => {
        jest.useRealTimers();
    });

    it('renders progress bar and stage status immediately without icon font dependencies', async () => {
        await render(
            <PaperProvider>
                <AppStartupLoadingScreen progress={0.55} statusText="Preparing your smart ledger..." />
            </PaperProvider>
        );

        expect(screen.getByText('CleverCash')).toBeOnTheScreen();
        expect(screen.getByText('100% Private • Offline-First Ledger')).toBeOnTheScreen();

        const bar = screen.getByTestId('startup-loading-bar');
        expect(bar).toBeOnTheScreen();
        expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 55 });
        expect(screen.getByTestId('startup-loading-bar-fill')).toBeOnTheScreen();
        expect(screen.getByTestId('startup-loading-status')).toHaveTextContent('Preparing your smart ledger...');
    });

    it('shows error card and invokes onRetry when database initialization fails', async () => {
        const retryMock = jest.fn();
        await render(
            <PaperProvider>
                <AppStartupLoadingScreen
                    error={new Error('Corrupt SQLite page')}
                    onRetry={retryMock}
                />
            </PaperProvider>
        );

        expect(screen.getByText('Failed to open vault')).toBeOnTheScreen();
        expect(screen.getByText('Corrupt SQLite page')).toBeOnTheScreen();
        await fireEvent.press(screen.getByText('Retry'));
        expect(retryMock).toHaveBeenCalledTimes(1);
    });

    it('keeps loading bar visible through DB & font loading and completes 100% sweep before showing app', async () => {
        mockUseDatabase.mockReturnValue({
            isDbReady: false,
            error: null,
            initProgress: 0.45,
            initStageText: 'Securing your offline vault...',
            retryInit: jest.fn(),
        });

        const { rerender } = await render(
            <PaperProvider>
                <RootHarness fontsReady={false}>
                    <Text testID="app-main-content">Dashboard Ready</Text>
                </RootHarness>
            </PaperProvider>
        );

        expect(screen.getByTestId('startup-loading-bar')).toBeOnTheScreen();
        expect(screen.getByTestId('startup-loading-bar').props.accessibilityValue.now).toBe(45);
        expect(screen.queryByTestId('app-main-content')).toBeNull();

        // DB is ready, fonts are still loading
        mockUseDatabase.mockReturnValue({
            isDbReady: true,
            error: null,
            initProgress: 0.92,
            initStageText: 'Finalizing interface...',
            retryInit: jest.fn(),
        });

        await rerender(
            <PaperProvider>
                <RootHarness fontsReady={false}>
                    <Text testID="app-main-content">Dashboard Ready</Text>
                </RootHarness>
            </PaperProvider>
        );

        expect(screen.getByTestId('startup-loading-bar')).toBeOnTheScreen();
        expect(screen.getByTestId('startup-loading-status')).toHaveTextContent('Loading icons & interface...');
        expect(screen.queryByTestId('app-main-content')).toBeNull();

        // Fonts finished -> bar reaches 100% ("Ready!") briefly before showing app
        await rerender(
            <PaperProvider>
                <RootHarness fontsReady={true}>
                    <Text testID="app-main-content">Dashboard Ready</Text>
                </RootHarness>
            </PaperProvider>
        );

        expect(screen.getByTestId('startup-loading-bar').props.accessibilityValue.now).toBe(100);
        expect(screen.getByTestId('startup-loading-status')).toHaveTextContent('Ready!');
        expect(screen.queryByTestId('app-main-content')).toBeNull();

        await act(async () => {
            jest.advanceTimersByTime(500);
        });

        expect(screen.getByTestId('app-main-content')).toBeOnTheScreen();
    });

    it('waits until splash boot finishes before processing cold-start ACCEPT notification and clears stale response', async () => {
        const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
        (handlePaymentNotificationAction as jest.Mock).mockResolvedValueOnce({
            success: true,
            handled: true,
            message: 'Payment for Rent approved.',
        });
        (Notifications.getLastNotificationResponseAsync as jest.Mock).mockResolvedValueOnce({
            actionIdentifier: 'ACCEPT',
            notification: {
                request: {
                    identifier: 'scheduled_payment_7_0',
                    content: {
                        data: {
                            type: 'SCHEDULED_PAYMENT',
                            scheduleId: 7,
                            accountId: 1,
                            title: 'Rent',
                            amount: 15000,
                            paymentType: 'EXPENSE',
                        },
                    },
                },
            },
        });

        mockUseDatabase.mockReturnValue({
            isDbReady: true,
            error: null,
            initProgress: 0.92,
            initStageText: 'Finalizing interface...',
            retryInit: jest.fn(),
        });

        await render(
            <PaperProvider>
                <RootHarness fontsReady={true}>
                    <Text testID="app-main-content">Dashboard Ready</Text>
                </RootHarness>
            </PaperProvider>
        );

        // During the 450ms boot bar reveal, router is not mounted yet — action stays deferred
        expect(handlePaymentNotificationAction).not.toHaveBeenCalled();
        expect(router.replace).not.toHaveBeenCalled();

        await act(async () => {
            jest.advanceTimersByTime(500);
        });

        await waitFor(() => {
            expect(handlePaymentNotificationAction).toHaveBeenCalledWith(
                'ACCEPT',
                expect.objectContaining({
                    type: 'SCHEDULED_PAYMENT',
                    scheduleId: 7,
                    title: 'Rent',
                }),
                'scheduled_payment_7_0'
            );
            expect((Notifications as any).clearLastNotificationResponseAsync).toHaveBeenCalledTimes(1);
            expect(alertSpy).toHaveBeenCalledWith('Payment Logged! ✅', expect.stringContaining('Rent'));
            expect(router.replace).toHaveBeenCalledWith(
                expect.objectContaining({ pathname: '/' })
            );
        });

        alertSpy.mockRestore();
    });
});
