import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import BalanceFixScreen from '../../src/screens/BalanceFixScreen';
import {
    getAccounts,
    getTransactionsByAccount,
    getBalanceAdjustments,
} from '../../src/database/services';
import {
    askBalanceFixGuide,
    buildBalanceFixWholeAppContext,
    getBalanceFixAiStatus,
    hasWholeAppContext,
} from '../../src/services/BalanceFixAiService';

jest.mock('../../src/database/services', () => {
    const { parseTxDate } = jest.requireActual('../../src/utils/balanceTimeline');
    return {
        getAccounts: jest.fn(),
        getTransactionsByAccount: jest.fn(),
        getBalanceAdjustments: jest.fn(),
        previewAccountPointCalibration: jest.fn(async () => null),
        calibrateAccountBalanceAtPoint: jest.fn(async () => ({})),
        updateBalanceAdjustment: jest.fn(async () => {}),
        deleteBalanceAdjustment: jest.fn(async () => {}),
        parseTxDate,
    };
});

jest.mock('../../src/services/BalanceFixAiService', () => {
    const actual = jest.requireActual('../../src/services/BalanceFixAiService');
    return {
        ...actual,
        getBalanceFixAiStatus: jest.fn(),
        buildBalanceFixWholeAppContext: jest.fn(),
        askBalanceFixGuide: jest.fn(),
    };
});

jest.mock('../../src/components/AppIcon3D', () => ({
    AppIcon3D: () => null,
}));

jest.mock('../../src/context/ThemeContext', () => {
    const actual = jest.requireActual('../../src/context/ThemeContext');
    return {
        ...actual,
        useAppTheme: () => ({
            colors: actual.lightColors,
            isDark: false,
            frostedGlass: false,
        }),
    };
});

jest.mock('../../src/context/CurrencyContext', () => ({
    useCurrency: () => ({
        formatAmount: (v: number) => `₹${v}`,
        currencySymbol: '₹',
    }),
}));

jest.mock('../../src/context/LanguageContext', () => ({
    useLanguage: () => ({
        currentLanguage: 'en',
        t: (k: string) => k,
    }),
}));

describe('<BalanceFixScreen /> AI Balance Fix Advisor UI', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        (getAccounts as jest.Mock).mockResolvedValue([
            { id: 1, name: 'HDFC Bank', type: 'BANK', balance: 2500, initial_balance: 3000 },
        ]);
        (getTransactionsByAccount as jest.Mock).mockResolvedValue([
            {
                id: 10,
                amount: 500,
                type: 'EXPENSE',
                account_id: 1,
                title: 'Groceries',
                date: '2026-12-10T10:00:00.000Z',
                affects_balance: 1,
            },
        ]);
        (getBalanceAdjustments as jest.Mock).mockResolvedValue([]);
    });

    it('opens AI Help advisor, verifies whole-app context, and displays read-only steps', async () => {
        (getBalanceFixAiStatus as jest.Mock).mockResolvedValue({
            configured: true,
            source: 'user',
            remainingToday: 3,
            dailyLimit: 3,
            usedToday: 0,
            cooldownSecondsLeft: 0,
        });

        const fullCtx = {
            capturedAt: '2026-12-11T08:00:00.000Z',
            currencyCode: 'INR',
            accountSystemMode: 'MULTIPLE',
            balanceDisplayMode: 'ACCOUNT',
            selectedAccountId: 1,
            selectedAccountName: 'HDFC Bank',
            totalTransactions: 1,
            totalAdjustments: 0,
            pendingApprovalsCount: 0,
            accounts: [
                {
                    id: 1,
                    name: 'HDFC Bank',
                    type: 'BANK' as const,
                    storedBalance: 2500,
                    initialBalance: 3000,
                    computedLatestBalance: 2500,
                    drift: 0,
                    txCount: 1,
                    excludedTxCount: 0,
                    adjustmentCount: 0,
                },
            ],
            integrityFindings: [],
            contextFingerprint: 'fp-1',
            serializedContext: 'APP SETTINGS: ...',
            completeness: {
                hasAccounts: true,
                hasAllTransactions: true,
                hasAllAdjustments: true,
                hasAppSettings: true,
                hasPendingApprovals: true,
                hasSelectedAccount: true,
            },
        };
        expect(hasWholeAppContext(fullCtx).valid).toBe(true);
        (buildBalanceFixWholeAppContext as jest.Mock).mockResolvedValue(fullCtx);
        (askBalanceFixGuide as jest.Mock).mockResolvedValue({
            ok: true,
            answer: '1. Tap Groceries row.\n2. Choose Reflect Across Entire History.',
            modelUsed: 'gemini-4-carbon',
            fromCache: false,
            remainingToday: 2,
        });

        await render(
            <PaperProvider>
                <BalanceFixScreen />
            </PaperProvider>
        );

        await waitFor(() => {
            expect(screen.getByText('Fix Balances & History')).toBeOnTheScreen();
        });

        await fireEvent.press(screen.getByTestId('balance-fix-ai-open-btn'));

        await waitFor(() => {
            expect(screen.getByTestId('balance-fix-ai-context-banner')).toHaveTextContent(
                /Whole-App Context Verified/i
            );
        });

        await fireEvent.changeText(
            screen.getByTestId('balance-fix-ai-input'),
            'Which option fixes my opening balance?'
        );
        await fireEvent.press(screen.getByTestId('balance-fix-ai-send-btn'));

        await waitFor(() => {
            expect(screen.getByTestId('balance-fix-ai-answer-box')).toHaveTextContent(
                /READ-ONLY STEPS/i
            );
            expect(screen.getByTestId('balance-fix-ai-answer-box')).toHaveTextContent(
                /Reflect Across Entire History/i
            );
        });
    });

    it('keeps AI input disabled when whole-app context is unavailable', async () => {
        (getBalanceFixAiStatus as jest.Mock).mockResolvedValue({
            configured: true,
            source: 'user',
            remainingToday: 3,
            dailyLimit: 3,
            usedToday: 0,
            cooldownSecondsLeft: 0,
        });
        (buildBalanceFixWholeAppContext as jest.Mock).mockResolvedValue(null);

        await render(
            <PaperProvider>
                <BalanceFixScreen />
            </PaperProvider>
        );

        await waitFor(() => {
            expect(screen.getByText('Fix Balances & History')).toBeOnTheScreen();
        });

        await fireEvent.press(screen.getByTestId('balance-fix-ai-open-btn'));

        await waitFor(() => {
            expect(screen.getByTestId('balance-fix-ai-context-banner')).toHaveTextContent(
                /Whole-app ledger context is not loaded/i
            );
        });

        await fireEvent.press(screen.getByTestId('balance-fix-ai-send-btn'));
        expect(askBalanceFixGuide).not.toHaveBeenCalled();
    });
});
