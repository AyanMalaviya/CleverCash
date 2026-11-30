import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import AddAccountScreen from '../../src/screens/AddAccountScreen';
import { addAccount } from '../../src/database/services';

jest.mock('../../src/database/services', () => ({
    addAccount: jest.fn(),
}));

jest.mock('react-native-keyboard-aware-scroll-view', () => {
    const { ScrollView } = require('react-native');
    return {
        KeyboardAwareScrollView: ScrollView,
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
            primary: '#4f46e5',
            onPrimary: '#ffffff',
            error: '#ef4444',
            border: '#e2e8f0',
        },
    }),
}));

jest.mock('../../src/context/CurrencyContext', () => ({
    useCurrency: () => ({
        currencySymbol: '₹',
    }),
}));

jest.mock('../../src/context/LanguageContext', () => ({
    useLanguage: () => ({
        t: (key: string) => {
            const map: Record<string, string> = {
                'manageAccounts.cashAccount': 'Cash',
                'manageAccounts.bankAccount': 'Bank',
                'manageAccounts.creditCard': 'Credit',
                'manageAccounts.iouAccount': 'IOU',
                'manageAccounts.accountNamePlaceholder': 'Account Name',
                'manageAccounts.openingBalance': 'Opening Balance',
                'manageAccounts.addAccount': 'Add Account',
                'common.loading': 'Loading...',
            };
            return map[key] || key;
        },
    }),
}));

describe('<AddAccountScreen /> IOU balance direction tests', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        (addAccount as jest.Mock).mockResolvedValue(1);
    });

    it('hides IOU direction selector for non-IOU accounts and shows it for IOU accounts', async () => {
        const nav = { goBack: jest.fn() };
        await render(
            <PaperProvider>
                <AddAccountScreen navigation={nav} route={{ params: { initialType: 'BANK' } }} />
            </PaperProvider>
        );

        expect(screen.queryByTestId('iou-direction-they-owe')).toBeNull();

        await fireEvent.press(screen.getByText('IOU'));
        expect(await screen.findByTestId('iou-direction-they-owe')).toBeOnTheScreen();
        expect(screen.getByTestId('iou-direction-you-owe')).toBeOnTheScreen();
    });

    it('saves negative balance when You owe them is selected and positive when They owe you is selected', async () => {
        const nav1 = { goBack: jest.fn() };
        await render(
            <PaperProvider>
                <AddAccountScreen navigation={nav1} route={{ params: { initialType: 'IOU' } }} />
            </PaperProvider>
        );

        await fireEvent.changeText(screen.getByTestId('account-name-input'), 'Rohan');
        await fireEvent.changeText(screen.getByTestId('opening-balance-input'), '750');
        await fireEvent.press(screen.getByTestId('iou-direction-you-owe'));
        await fireEvent.press(screen.getByText('Add Account'));

        await waitFor(
            () => {
                expect(addAccount).toHaveBeenCalledWith('Rohan', 'IOU', -750);
            },
            { timeout: 1500 }
        );

        jest.clearAllMocks();
        const nav2 = { goBack: jest.fn() };
        await render(
            <PaperProvider>
                <AddAccountScreen navigation={nav2} route={{ params: { initialType: 'IOU' } }} />
            </PaperProvider>
        );

        await fireEvent.changeText(screen.getByTestId('account-name-input'), 'Priya');
        await fireEvent.changeText(screen.getByTestId('opening-balance-input'), '750');
        await fireEvent.press(screen.getByTestId('iou-direction-they-owe'));
        await fireEvent.press(screen.getByText('Add Account'));

        await waitFor(
            () => {
                expect(addAccount).toHaveBeenCalledWith('Priya', 'IOU', 750);
            },
            { timeout: 1500 }
        );
    });
});
