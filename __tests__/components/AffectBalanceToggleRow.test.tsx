import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { AffectBalanceToggleRow } from '../../src/components/AffectBalanceToggleRow';

jest.mock('../../src/context/ThemeContext', () => {
    const actual = jest.requireActual('../../src/context/ThemeContext');
    return {
        ...actual,
        useAppTheme: () => ({
            colors: actual.lightColors,
            isDark: false,
            themeMode: 'LIGHT',
        }),
    };
});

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

describe('<AffectBalanceToggleRow />', () => {
    it('renders compact label without description and opens confirmation modal with note when turning off', async () => {
        const onChange = jest.fn();
        await render(
            <AffectBalanceToggleRow
                mode="transaction"
                value={true}
                onChange={onChange}
            />
        );

        expect(screen.getByText('Affect account balance')).toBeOnTheScreen();
        expect(screen.queryByText(/Updates this account balance/i)).toBeNull();
        expect(screen.queryByTestId('affect-balance-confirm-title')).toBeNull();

        await fireEvent(screen.getByTestId('affect-balance-switch'), 'valueChange', false);

        expect(onChange).not.toHaveBeenCalled();
        expect(screen.getByTestId('affect-balance-confirm-title')).toHaveTextContent(
            'Exclude from Account Balance?'
        );
        expect(screen.getByTestId('affect-balance-confirm-note')).toHaveTextContent(/Note:/i);

        await fireEvent.press(screen.getByTestId('affect-balance-keep-on-btn'));
        expect(onChange).not.toHaveBeenCalled();
        expect(screen.queryByTestId('affect-balance-confirm-title')).toBeNull();

        await fireEvent(screen.getByTestId('affect-balance-switch'), 'valueChange', false);
        await fireEvent.press(screen.getByTestId('affect-balance-turn-off-btn'));
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith(false);
    });

    it('turns back on immediately without confirmation modal when currently off', async () => {
        const onChange = jest.fn();
        await render(
            <AffectBalanceToggleRow
                mode="transfer"
                value={false}
                onChange={onChange}
            />
        );

        expect(screen.getByText('Affect account balances')).toBeOnTheScreen();
        await fireEvent(screen.getByTestId('affect-balance-switch'), 'valueChange', true);

        expect(screen.queryByTestId('affect-balance-confirm-title')).toBeNull();
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenCalledWith(true);
    });

    it('shows edit-specific reverse balance warning and note in transfer edit mode', async () => {
        const onChange = jest.fn();
        await render(
            <AffectBalanceToggleRow
                mode="transfer"
                value={true}
                onChange={onChange}
                isEditingExistingAffected={true}
            />
        );

        await fireEvent(screen.getByTestId('affect-balance-switch'), 'valueChange', false);

        expect(screen.getByTestId('affect-balance-confirm-title')).toHaveTextContent(
            'Exclude from Account Balances?'
        );
        expect(screen.getByTestId('affect-balance-confirm-body')).toHaveTextContent(
            /reverse this transfer/i
        );
        expect(screen.getByTestId('affect-balance-confirm-note')).toHaveTextContent(
            /Note: Reverses this transfer/i
        );
    });
});
