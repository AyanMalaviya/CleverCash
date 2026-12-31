import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { ImportIouModal } from '../../src/components/ImportIouModal';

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

const accounts = [
    { id: 10, name: 'HDFC Bank', type: 'BANK' as const, balance: 5000, initial_balance: 5000, currency: 'INR' },
    { id: 11, name: 'Cash Wallet', type: 'CASH' as const, balance: 1500, initial_balance: 1500, currency: 'INR' },
    { id: 20, name: 'Sam (IOU)', type: 'IOU' as const, balance: 0, initial_balance: 0, currency: 'INR' },
];

describe('<ImportIouModal /> multi-account selection & splitting', () => {
    it('allows splitting a single receivable debt across multiple accounts using Fill', async () => {
        const onConfirmAllocations = jest.fn();
        await render(
            <PaperProvider>
                <ImportIouModal
                    visible={true}
                    debts={[{ personName: 'Sam', amount: 1600, direction: 'THEY_OWE_YOU' }]}
                    personalAccounts={accounts}
                    groupName="Goa Trip"
                    onClose={jest.fn()}
                    onConfirm={jest.fn()}
                    onConfirmAllocations={onConfirmAllocations}
                />
            </PaperProvider>
        );

        await fireEvent.press(screen.getByTestId('import-iou-alloc-split-toggle'));

        await fireEvent.changeText(screen.getByTestId('import-iou-alloc-amount-10'), '1000');
        await fireEvent.press(screen.getByTestId('import-iou-alloc-fill-11'));

        await waitFor(() => {
            expect(screen.getByTestId('import-iou-alloc-status')).toHaveTextContent(
                /Allocated ₹1600\.00 \/ ₹1600\.00/
            );
        });

        await fireEvent.press(screen.getByTestId('import-iou-confirm-btn'));

        await waitFor(() => {
            expect(onConfirmAllocations).toHaveBeenCalledWith({
                sourceAccountId: 10,
                usedAccountIds: [10, 11],
                allocationsByDebtIndex: {
                    0: [
                        { accountId: 10, amount: 1000 },
                        { accountId: 11, amount: 600 },
                    ],
                },
            });
        });
    });

    it('lets user pick different source accounts per person when multiple friends owe money', async () => {
        const onConfirmAllocations = jest.fn();
        await render(
            <PaperProvider>
                <ImportIouModal
                    visible={true}
                    debts={[
                        { personName: 'Sam', amount: 500, direction: 'THEY_OWE_YOU' },
                        { personName: 'Neha', amount: 300, direction: 'THEY_OWE_YOU' },
                    ]}
                    personalAccounts={accounts}
                    groupName="Weekend Trip"
                    onClose={jest.fn()}
                    onConfirm={jest.fn()}
                    onConfirmAllocations={onConfirmAllocations}
                />
            </PaperProvider>
        );

        await fireEvent.press(screen.getByTestId('import-iou-mode-PER_DEBT'));
        await fireEvent.press(screen.getByTestId('import-iou-debt-0-pill-10'));
        await fireEvent.press(screen.getByTestId('import-iou-debt-1-pill-11'));

        await fireEvent.press(screen.getByTestId('import-iou-confirm-btn'));

        await waitFor(() => {
            expect(onConfirmAllocations).toHaveBeenCalledWith({
                sourceAccountId: 10,
                usedAccountIds: [10, 11],
                allocationsByDebtIndex: {
                    0: [{ accountId: 10, amount: 500 }],
                    1: [{ accountId: 11, amount: 300 }],
                },
            });
        });
    });

    it('splits total pool greedily across multiple receivable debts in Split total mode', async () => {
        const onConfirmAllocations = jest.fn();
        await render(
            <PaperProvider>
                <ImportIouModal
                    visible={true}
                    debts={[
                        { personName: 'Sam', amount: 500, direction: 'THEY_OWE_YOU' },
                        { personName: 'Neha', amount: 300, direction: 'THEY_OWE_YOU' },
                    ]}
                    personalAccounts={accounts}
                    groupName="Weekend Trip"
                    onClose={jest.fn()}
                    onConfirm={jest.fn()}
                    onConfirmAllocations={onConfirmAllocations}
                />
            </PaperProvider>
        );

        await fireEvent.press(screen.getByTestId('import-iou-mode-SPLIT_TOTAL'));
        await fireEvent.changeText(screen.getByTestId('import-iou-total-amount-10'), '600');
        await fireEvent.press(screen.getByTestId('import-iou-total-fill-11'));

        await fireEvent.press(screen.getByTestId('import-iou-confirm-btn'));

        await waitFor(() => {
            expect(onConfirmAllocations).toHaveBeenCalledWith({
                sourceAccountId: 10,
                usedAccountIds: [10, 11],
                allocationsByDebtIndex: {
                    0: [{ accountId: 10, amount: 500 }],
                    1: [
                        { accountId: 10, amount: 100 },
                        { accountId: 11, amount: 200 },
                    ],
                },
            });
        });
    });

    it('shows existing IOU suggestion and sends chosen targetIouAccountIdByDebtIndex when iouAccounts is provided', async () => {
        const onConfirmAllocations = jest.fn();
        await render(
            <PaperProvider>
                <ImportIouModal
                    visible={true}
                    debts={[{ personName: 'Sam', amount: 500, direction: 'YOU_OWE_THEM', groupName: 'Dinner' }]}
                    personalAccounts={accounts.filter((a) => a.type !== 'IOU')}
                    iouAccounts={[{ id: 99, name: 'Sam Patel', type: 'IOU' as const, balance: 200, initial_balance: 0, currency: 'INR' }]}
                    groupName="Dinner"
                    onClose={jest.fn()}
                    onConfirm={jest.fn()}
                    onConfirmAllocations={onConfirmAllocations}
                />
            </PaperProvider>
        );

        expect(screen.getByTestId('import-iou-link-status-0')).toHaveTextContent(/New IOU: Sam/);
        await fireEvent.press(screen.getByTestId('import-iou-suggest-0-99'));
        await waitFor(() => {
            expect(screen.getByTestId('import-iou-link-status-0')).toHaveTextContent(/Existing IOU: Sam Patel/);
        });

        await fireEvent.press(screen.getByTestId('import-iou-confirm-btn'));

        await waitFor(() => {
            expect(onConfirmAllocations).toHaveBeenCalledWith({
                sourceAccountId: null,
                usedAccountIds: [],
                allocationsByDebtIndex: {},
                targetIouAccountIdByDebtIndex: { 0: 99 },
            });
        });
    });
});
