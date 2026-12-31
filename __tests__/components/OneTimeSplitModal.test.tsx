import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { OneTimeSplitModal } from '../../src/components/OneTimeSplitModal';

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
        formatAmount: (v: number) => `₹${v.toFixed(2)}`,
        currencySymbol: '₹',
    }),
}));

jest.mock('../../src/components/UpiQrDisplayModal', () => {
    const React = require('react');
    const { View, Text, TouchableOpacity } = require('react-native');
    return {
        UpiQrDisplayModal: ({ visible, amount, groupName, upiId, onClose }: any) =>
            visible ? (
                <View testID="mock-upi-qr-modal">
                    <Text testID="mock-qr-upi">{upiId}</Text>
                    <Text testID="mock-qr-amount">{String(amount)}</Text>
                    <Text testID="mock-qr-group">{groupName}</Text>
                    <TouchableOpacity testID="mock-qr-close" onPress={onClose}>
                        <Text>Close QR</Text>
                    </TouchableOpacity>
                </View>
            ) : null,
    };
});

const realAccounts = [
    { id: 1, name: 'HDFC Bank', type: 'BANK' as const, balance: 10000, initial_balance: 10000, currency: 'INR' },
    { id: 2, name: 'Cash Wallet', type: 'CASH' as const, balance: 500, initial_balance: 500, currency: 'INR' },
];

const friends = [
    { id: 'iou-20', name: 'Sam', amount: 500, existingIouAccountId: 20 },
    { id: 'new-1', name: 'Neha', amount: 500, existingIouAccountId: null },
];

describe('<OneTimeSplitModal />', () => {
    it('shows friend shares, opens QR modal for a specific friend, and returns IOU/Paid-Now resolutions', async () => {
        const onConfirm = jest.fn();
        await render(
            <PaperProvider>
                <OneTimeSplitModal
                    visible={true}
                    title="Dinner"
                    totalAmount={1500}
                    yourShare={500}
                    sourceAccount={realAccounts[0]}
                    realAccounts={realAccounts}
                    friends={friends}
                    categoryName="Food"
                    userUpiId="me@okhdfc"
                    onClose={jest.fn()}
                    onConfirm={onConfirm}
                />
            </PaperProvider>
        );

        expect(screen.getByText('Existing IOU')).toBeTruthy();
        expect(screen.getByText('New IOU')).toBeTruthy();

        // Open QR for Sam
        await fireEvent.press(screen.getByTestId('one-time-split-qr-iou-20'));
        await waitFor(() => {
            expect(screen.getByTestId('mock-upi-qr-modal')).toBeTruthy();
            expect(screen.getByTestId('mock-qr-upi')).toHaveTextContent('me@okhdfc');
            expect(screen.getByTestId('mock-qr-amount')).toHaveTextContent('500');
            expect(screen.getByTestId('mock-qr-group')).toHaveTextContent('Dinner (Sam)');
        });
        await fireEvent.press(screen.getByTestId('mock-qr-close'));

        // Switch Neha to Paid Now -> Cash Wallet (id 2)
        await fireEvent.press(screen.getByTestId('one-time-split-paid-new-1'));
        await fireEvent.press(screen.getByTestId('one-time-split-rec-new-1-2'));

        // Confirm
        await fireEvent.press(screen.getByTestId('one-time-split-confirm-btn'));

        await waitFor(() => {
            expect(onConfirm).toHaveBeenCalledWith([
                {
                    id: 'iou-20',
                    name: 'Sam',
                    amount: 500,
                    existingIouAccountId: 20,
                    settlement: 'IOU',
                    receivedAccountId: null,
                },
                {
                    id: 'new-1',
                    name: 'Neha',
                    amount: 500,
                    existingIouAccountId: null,
                    settlement: 'PAID_NOW',
                    receivedAccountId: 2,
                },
            ]);
        });
    });

    it('defaults all friends to Settle Later (IOU) and updates CTA copy when all are Paid Now', async () => {
        await render(
            <PaperProvider>
                <OneTimeSplitModal
                    visible={true}
                    title="Coffee"
                    totalAmount={400}
                    yourShare={200}
                    sourceAccount={realAccounts[0]}
                    realAccounts={realAccounts}
                    friends={[friends[0]]}
                    userUpiId=""
                    onClose={jest.fn()}
                    onConfirm={jest.fn()}
                />
            </PaperProvider>
        );

        expect(screen.getByText('Settle Later & Save (1 IOU)')).toBeTruthy();
        await fireEvent.press(screen.getByTestId('one-time-split-paid-iou-20'));
        await waitFor(() => {
            expect(screen.getByText('Save Split to Ledger')).toBeTruthy();
        });
    });
});
