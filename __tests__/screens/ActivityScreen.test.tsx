import React from 'react';
import { Alert } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import ActivityScreen from '../../src/screens/ActivityScreen';
import {
    clearActivityLogs,
    dismissNotification,
    getActivityLogs,
    markAllNotificationsRead,
    markNotificationRead,
    resolveNotificationAction,
} from '../../src/services/ActivityLogService';
import { handlePaymentNotificationAction } from '../../src/services/NotificationService';
import { getAccounts } from '../../src/database/services';
import { Account, ActivityLog } from '../../src/types/database';

const mockPush = jest.fn();

jest.mock('../../src/services/ActivityLogService', () => ({
    getActivityLogs: jest.fn(),
    clearActivityLogs: jest.fn(),
    markNotificationRead: jest.fn(async () => {}),
    markAllNotificationsRead: jest.fn(async () => 2),
    dismissNotification: jest.fn(async () => {}),
    resolveNotificationAction: jest.fn(async () => {}),
}));

jest.mock('../../src/services/NotificationService', () => ({
    handlePaymentNotificationAction: jest.fn(async () => ({
        success: true,
        handled: true,
        message: 'Done',
    })),
}));

jest.mock('../../src/database/services', () => ({
    getAccounts: jest.fn(),
}));

jest.mock('expo-router', () => {
    const React = require('react');
    return {
        useFocusEffect: (cb: () => void | (() => void)) => {
            React.useEffect(() => cb(), [cb]);
        },
        useLocalSearchParams: () => ({}),
        useRouter: () => ({
            push: mockPush,
            replace: jest.fn(),
            back: jest.fn(),
        }),
    };
});

jest.mock('../../src/context/ThemeContext', () => ({
    useAppTheme: () => ({
        isDark: false,
        colors: {
            background: '#ffffff',
            surface: '#ffffff',
            surfaceVariant: '#f1f5f9',
            text: '#0f172a',
            textSecondary: '#64748b',
            textMuted: '#94a3b8',
            primary: '#4f46e5',
            error: '#ef4444',
            success: '#10b981',
            border: '#e2e8f0',
            divider: '#e2e8f0',
        },
    }),
}));

jest.mock('../../src/context/CurrencyContext', () => ({
    useCurrency: () => ({
        formatAmount: (n: number) => `₹${n}`,
    }),
}));

jest.mock('../../src/context/DatabaseContext', () => ({
    useDatabase: () => ({
        isDbReady: true,
        error: null,
    }),
}));

jest.mock('../../src/utils/dateUtils', () => ({
    loadStoredTimezone: jest.fn(async () => 'Asia/Kolkata'),
    getCachedTimezone: () => 'Asia/Kolkata',
    getTxDateSeparatorLabel: () => 'Today',
    getUserLocalTimeDetails: () => ({ localTime12h: '10:30 AM' }),
    formatTxDateTime: () => 'Today, 10:30 AM',
}));

const sampleAccounts: Account[] = [
    { id: 1, name: 'HDFC Bank', type: 'BANK', balance: 2500, currency: 'INR' },
];

const sampleLogs: ActivityLog[] = [
    {
        id: 1,
        category: 'BALANCE',
        action: 'BALANCE_CALIBRATED',
        title: 'Calibrated balance for "HDFC Bank"',
        account_id: 1,
        account_name: 'HDFC Bank',
        created_at: '2026-11-29T10:00:00.000Z',
    },
    {
        id: 2,
        category: 'ACCOUNT',
        action: 'ACCOUNT_ADDED',
        title: 'Added Wallet account',
        account_id: 2,
        account_name: 'Wallet',
        created_at: '2026-11-29T09:00:00.000Z',
    },
    {
        id: 3,
        category: 'SECURITY',
        action: 'APP_LOCK_ON',
        title: 'App Lock turned ON',
        created_at: '2026-11-29T08:00:00.000Z',
    },
];

describe('<ActivityScreen /> RNTL tests', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        (getActivityLogs as jest.Mock).mockResolvedValue(sampleLogs);
        (getAccounts as jest.Mock).mockResolvedValue(sampleAccounts);
        (clearActivityLogs as jest.Mock).mockResolvedValue(3);
    });

    it('renders compact activity entries and filters by search text and category tabs', async () => {
        await render(
            <PaperProvider>
                <ActivityScreen />
            </PaperProvider>
        );

        expect(await screen.findByText('Calibrated balance for "HDFC Bank"')).toBeOnTheScreen();
        expect(screen.getByText('Added Wallet account')).toBeOnTheScreen();
        expect(screen.getByText('App Lock turned ON')).toBeOnTheScreen();

        // Category pill filter -> Accounts only
        await fireEvent.press(screen.getByText('Accounts'));
        expect(screen.getByText('Added Wallet account')).toBeOnTheScreen();
        expect(screen.queryByText('Calibrated balance for "HDFC Bank"')).toBeNull();

        // Reset to All and search by keyword
        await fireEvent.press(screen.getByText('All'));
        await fireEvent.changeText(screen.getByPlaceholderText('Search activity...'), 'HDFC');
        expect(screen.getByText('Calibrated balance for "HDFC Bank"')).toBeOnTheScreen();
        expect(screen.queryByText('Added Wallet account')).toBeNull();

        // Search miss shows empty state + Reset Filters
        await fireEvent.changeText(screen.getByPlaceholderText('Search activity...'), 'nonexistent');
        expect(screen.getByText('No Activity Found')).toBeOnTheScreen();
        await fireEvent.press(screen.getByText('Reset Filters'));
        expect(screen.getByText('Added Wallet account')).toBeOnTheScreen();
    });

    it('opens Clear confirmation alert and clears logs when confirmed', async () => {
        const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
            const clearAllBtn = buttons?.find((b) => b.text?.startsWith('Clear All'));
            clearAllBtn?.onPress?.();
        });

        await render(
            <PaperProvider>
                <ActivityScreen />
            </PaperProvider>
        );

        expect(await screen.findByText('Calibrated balance for "HDFC Bank"')).toBeOnTheScreen();

        await fireEvent.press(screen.getByText('Clear'));

        await waitFor(() => {
            expect(alertSpy).toHaveBeenCalledTimes(1);
            expect(clearActivityLogs).toHaveBeenCalledTimes(1);
        });

        alertSpy.mockRestore();
    });

    it('renders Notifications tab with red dot badge, contextual action buttons, and clear controls', async () => {
        const notifLogs: ActivityLog[] = [
            ...sampleLogs,
            {
                id: 101,
                category: 'NOTIFICATION',
                action: 'PAYMENT_DUE',
                title: 'Payment Due: Internet Bill',
                details: 'Scheduled expense waiting for confirmation.',
                account_id: 1,
                delta: -999,
                is_read: 0,
                metadata: JSON.stringify({
                    type: 'SCHEDULED_PAYMENT',
                    scheduleId: 7,
                    pendingId: 12,
                    title: 'Internet Bill',
                    amount: 999,
                    accountId: 1,
                    paymentType: 'EXPENSE',
                }),
                created_at: '2026-11-29T11:00:00.000Z',
            },
            {
                id: 102,
                category: 'NOTIFICATION',
                action: 'BUDGET_EXCEEDED',
                title: 'Budget Exceeded: Dining',
                details: 'You crossed 100% of your monthly budget.',
                is_read: 0,
                metadata: JSON.stringify({
                    type: 'BUDGET_ALERT',
                    categoryId: 3,
                    period: 'MONTHLY',
                }),
                created_at: '2026-11-29T10:45:00.000Z',
            },
        ];
        (getActivityLogs as jest.Mock).mockResolvedValue(notifLogs);

        const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
            const clearAllBtn = buttons?.find((b) => b.text?.startsWith('Clear All'));
            clearAllBtn?.onPress?.();
        });

        await render(
            <PaperProvider>
                <ActivityScreen />
            </PaperProvider>
        );

        // Red unread dot & count appear on the Notifications tab
        const redDot = await screen.findByTestId('notifications-red-dot');
        expect(redDot).toBeOnTheScreen();
        expect(screen.getByText('2')).toBeOnTheScreen();

        // Switch to Notifications tab
        await fireEvent.press(screen.getByTestId('notifications-tab-btn'));

        expect(await screen.findByText('Payment Due: Internet Bill')).toBeOnTheScreen();
        expect(screen.getByText('Budget Exceeded: Dining')).toBeOnTheScreen();

        // Trigger Pay Now action
        await fireEvent.press(screen.getByText('Pay Now'));
        await waitFor(() => {
            expect(handlePaymentNotificationAction).toHaveBeenCalledWith(
                'ACCEPT',
                expect.objectContaining({
                    scheduleId: 7,
                    pendingId: 12,
                    amount: 999,
                })
            );
            expect(resolveNotificationAction).toHaveBeenCalledWith(101, 'PAID', true);
        });

        // Trigger View Budgets action -> navigates cleanly
        await fireEvent.press(screen.getByText('View Budgets'));
        await waitFor(() => {
            expect(markNotificationRead).toHaveBeenCalledWith(102);
            expect(mockPush).toHaveBeenCalled();
        });

        // Mark All Read & single Clear & Clear All
        await fireEvent.press(screen.getByTestId('notif-mark-all-read'));
        await waitFor(() => {
            expect(markAllNotificationsRead).toHaveBeenCalledTimes(1);
        });

        await fireEvent.press(screen.getByTestId('notif-clear-101'));
        await waitFor(() => {
            expect(dismissNotification).toHaveBeenCalledWith(101);
        });

        await fireEvent.press(screen.getByTestId('notif-clear-all'));
        await waitFor(() => {
            expect(clearActivityLogs).toHaveBeenCalledWith({ categories: ['NOTIFICATION'] });
        });

        alertSpy.mockRestore();
    });

    it('allows skipping an unresolved PAYMENT_DUE notification from Activity inbox', async () => {
        (getAccounts as jest.Mock).mockResolvedValue([]);
        (getActivityLogs as jest.Mock).mockResolvedValue([
            {
                id: 201,
                category: 'NOTIFICATION',
                action: 'PAYMENT_DUE',
                title: 'Payment Due: Gym',
                details: 'Due today',
                is_read: 0,
                metadata: JSON.stringify({
                    type: 'SCHEDULED_PAYMENT',
                    scheduleId: 14,
                    pendingId: 33,
                    title: 'Gym',
                    amount: 1200,
                    accountId: 1,
                    paymentType: 'EXPENSE',
                    dueDate: '2026-12-14T09:00:00.000Z',
                }),
                created_at: '2026-12-14T09:00:00.000Z',
            },
        ]);
        const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});

        await render(
            <PaperProvider>
                <ActivityScreen />
            </PaperProvider>
        );

        await fireEvent.press(await screen.findByTestId('notifications-tab-btn'));
        await fireEvent.press(await screen.findByText('Skip'));

        await waitFor(() => {
            expect(handlePaymentNotificationAction).toHaveBeenCalledWith(
                'REJECT',
                expect.objectContaining({
                    scheduleId: 14,
                    pendingId: 33,
                    dueDate: '2026-12-14T09:00:00.000Z',
                })
            );
            expect(resolveNotificationAction).toHaveBeenCalledWith(201, 'SKIPPED', true);
        });

        alertSpy.mockRestore();
    });
});
