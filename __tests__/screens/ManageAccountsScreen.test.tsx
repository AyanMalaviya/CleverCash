import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import ManageAccountsScreen from '../../src/screens/ManageAccountsScreen';
import { router } from 'expo-router';
import { getAccounts } from '../../src/database/services';
import { APP_ROUTES } from '../../src/navigation/routes';

jest.mock('../../src/database/services', () => ({
    getAccounts: jest.fn(),
    updateAccount: jest.fn(async () => {}),
    deleteAccount: jest.fn(async () => {}),
    clearAccountTransactions: jest.fn(async () => {}),
    getAccountDeletionInfo: jest.fn(async () => ({
        totalTransactions: 3,
        transferCount: 0,
        affectedOtherAccountNames: [],
    })),
}));

jest.mock('react-native-gesture-handler', () => {
    const { View } = jest.requireActual('react-native');
    return {
        GestureHandlerRootView: ({ children, style }: any) => <View style={style}>{children}</View>,
    };
});

jest.mock('react-native-draggable-flatlist', () => {
    const { View } = jest.requireActual('react-native');
    const DraggableFlatList = ({ data, renderItem, keyExtractor }: any) => (
        <View>
            {(data || []).map((item: any, idx: number) => (
                <View key={keyExtractor ? keyExtractor(item, idx) : idx}>
                    {renderItem({
                        item,
                        drag: jest.fn(),
                        isActive: false,
                        getIndex: () => idx,
                    })}
                </View>
            ))}
        </View>
    );
    return {
        __esModule: true,
        default: DraggableFlatList,
        ScaleDecorator: ({ children }: any) => children,
    };
});

jest.mock('../../src/components/AppIcon3D', () => ({
    AppIcon3D: () => null,
}));

jest.mock('../../src/components/DeleteAccountDataDialog', () => ({
    DeleteAccountDataDialog: () => null,
}));

jest.mock('../../src/components/ExportStatementModal', () => ({
    ExportStatementModal: () => null,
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

jest.mock('../../src/context/LanguageContext', () => {
    const en = jest.requireActual('../../src/i18n/locales/en').default;
    const resolve = (key: string) =>
        key.split('.').reduce((acc: any, part: string) => acc?.[part], en) ?? key;
    return {
        useLanguage: () => ({
            t: resolve,
            currentLanguage: 'en',
        }),
    };
});

describe('<ManageAccountsScreen /> EditAccountDialog cleanup', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        (getAccounts as jest.Mock).mockResolvedValue([
            { id: 1, name: 'HDFC Bank', type: 'BANK', balance: 5000, initial_balance: 5000 },
        ]);
    });

    it('keeps balance fixing & locked-at-time controls out of Edit Account dialog', async () => {
        await render(
            <PaperProvider>
                <ManageAccountsScreen />
            </PaperProvider>
        );

        await waitFor(() => {
            expect(screen.getByText('HDFC Bank')).toBeOnTheScreen();
        });

        // Open Edit Account dialog via the second IconButton (pencil-outline: [export, edit, delete])
        const iconButtons = screen.getAllByTestId('icon-button');
        await fireEvent.press(iconButtons[1]);

        await waitFor(() => {
            expect(screen.getByText('Edit Account')).toBeOnTheScreen();
        });

        expect(screen.queryByText(/Locked at Selected Time/i)).toBeNull();
        expect(screen.queryByText(/Fix Balance History/i)).toBeNull();
        expect(screen.queryByText(/Adjustment Note/i)).toBeNull();
        expect(screen.queryByText(/Current Balance/i)).toBeNull();
        expect(screen.getByText('Delete or Clear Account Data')).toBeOnTheScreen();

        const editFixLink = screen.getByTestId('edit-account-fix-balance-link');
        expect(editFixLink).toBeOnTheScreen();
        await fireEvent.press(editFixLink);

        expect(router.push).toHaveBeenCalledWith({
            pathname: APP_ROUTES.BALANCE_FIX,
            params: { accountId: '1' },
        });
    });

    it('renders compact Fix Balances link on Manage Accounts screen and navigates when pressed', async () => {
        await render(
            <PaperProvider>
                <ManageAccountsScreen />
            </PaperProvider>
        );

        await waitFor(() => {
            expect(screen.getByText('HDFC Bank')).toBeOnTheScreen();
        });

        const screenFixLink = screen.getByTestId('manage-accounts-fix-balance-link');
        expect(screenFixLink).toBeOnTheScreen();
        await fireEvent.press(screenFixLink);

        expect(router.push).toHaveBeenCalledWith(APP_ROUTES.BALANCE_FIX);
    });
});
