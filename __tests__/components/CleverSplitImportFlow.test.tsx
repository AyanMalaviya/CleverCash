import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { LocalSplitGroupDetailView } from '../../src/components/LocalSplitGroupDetailView';
import { ImportIouModal } from '../../src/components/ImportIouModal';

const mockGetLocalGroupById = jest.fn();
const mockGetLocalGroupMembers = jest.fn();
const mockGetLocalGroupExpenses = jest.fn();
const mockCalculateLocalGroupBalances = jest.fn();
const mockGetLocalGroupUnimportedYourShare = jest.fn();
const mockCloseLocalGroupAndExportToApp = jest.fn();
const mockGetGroupAlreadyLinkedExpenseOutflow = jest.fn();

jest.mock('../../src/services/LocalSplitService', () => ({
    getLocalGroupById: (...args: any[]) => mockGetLocalGroupById(...args),
    getLocalGroupMembers: (...args: any[]) => mockGetLocalGroupMembers(...args),
    getLocalGroupExpenses: (...args: any[]) => mockGetLocalGroupExpenses(...args),
    calculateLocalGroupBalances: (...args: any[]) => mockCalculateLocalGroupBalances(...args),
    getLocalGroupUnimportedYourShare: (...args: any[]) => mockGetLocalGroupUnimportedYourShare(...args),
    closeLocalGroupAndExportToApp: (...args: any[]) => mockCloseLocalGroupAndExportToApp(...args),
    getGroupAlreadyLinkedExpenseOutflow: (...args: any[]) => mockGetGroupAlreadyLinkedExpenseOutflow(...args),
    addLocalExpense: jest.fn(),
    deleteLocalExpense: jest.fn(),
    recordLocalSettlement: jest.fn(),
    addLocalMember: jest.fn(),
    deleteLocalGroup: jest.fn(),
    formatWhatsAppSettlementSummary: jest.fn(() => 'Summary'),
    formatWhatsAppExpenseShare: jest.fn(() => 'Expense'),
    updateYourUpiToAllGroups: jest.fn(),
    linkLocalExpenseToPersonalTx: jest.fn(),
    unlinkLocalExpenseFromPersonalTx: jest.fn(),
}));

const mockGetAccounts = jest.fn();
const mockGetCategories = jest.fn();
const mockSyncGroupBalanceToLocalIou = jest.fn();

jest.mock('../../src/database/services', () => ({
    getAccounts: (...args: any[]) => mockGetAccounts(...args),
    getCategories: (...args: any[]) => mockGetCategories(...args),
    addTransaction: jest.fn(),
    syncGroupBalanceToLocalIou: (...args: any[]) => mockSyncGroupBalanceToLocalIou(...args),
    syncMultipleGroupBalancesToLocalIou: jest.fn(),
    parseTxDate: (v: any) => (v ? new Date(v) : new Date(0)),
}));

jest.mock('../../src/services/UpiService', () => ({
    executeUpiPayment: jest.fn(async () => ({ launched: false })),
    handleUpiFailureRecovery: jest.fn(async () => {}),
}));

jest.mock('../../src/components/UpiQrDisplayModal', () => ({
    UpiQrDisplayModal: () => null,
}));

jest.mock('../../src/components/CategoryIcon', () => ({
    CategoryIcon: () => null,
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
        formatAmount: (v: number) => `₹${v.toFixed(2)}`,
        currencySymbol: '₹',
    }),
}));

describe('CleverSplit import flow (2000 paid for 4, 2 repaid 500 each, 1 friend 500 left)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockGetAccounts.mockResolvedValue([
            { id: 10, name: 'HDFC Bank', type: 'BANK', balance: 10000 },
        ]);
        mockGetCategories.mockResolvedValue([
            { id: 1, name: 'Food & Dining', type: 'EXPENSE', icon: 'silverware-fork-knife', color: '#ff5722' },
        ]);
        mockGetLocalGroupById.mockResolvedValue({
            id: 9,
            name: 'Team Dinner',
            emoji: '🍕',
            is_closed: 0,
            member_count: 4,
            total_spent: 2000,
            your_net_balance: 500,
        });
        mockGetLocalGroupMembers.mockResolvedValue([
            { id: 1, group_id: 9, name: 'You', is_you: 1 },
            { id: 2, group_id: 9, name: 'Amit', is_you: 0 },
            { id: 3, group_id: 9, name: 'Neha', is_you: 0 },
            { id: 4, group_id: 9, name: 'Rohan', is_you: 0 },
        ]);
        mockGetLocalGroupExpenses.mockResolvedValue([
            {
                id: 50,
                group_id: 9,
                title: 'Pizza Night',
                amount: 2000,
                category: 'Food & Dining',
                paid_by_member_id: 1,
                paid_by_member_name: 'You',
                splits: [
                    { member_id: 1, member_name: 'You', owed_amount: 500 },
                    { member_id: 2, member_name: 'Amit', owed_amount: 500 },
                    { member_id: 3, member_name: 'Neha', owed_amount: 500 },
                    { member_id: 4, member_name: 'Rohan', owed_amount: 500 },
                ],
            },
        ]);
        mockCalculateLocalGroupBalances.mockResolvedValue({
            totalGroupSpent: 2000,
            yourBalance: 500,
            memberBalances: [
                { memberId: 1, name: 'You', isYou: true, totalPaid: 2000, totalOwed: 1500, netBalance: 500 },
                { memberId: 2, name: 'Amit', isYou: false, totalPaid: 500, totalOwed: 500, netBalance: 0 },
                { memberId: 3, name: 'Neha', isYou: false, totalPaid: 500, totalOwed: 500, netBalance: 0 },
                { memberId: 4, name: 'Rohan', isYou: false, totalPaid: 0, totalOwed: 500, netBalance: -500 },
            ],
            simplifiedDebts: [
                {
                    fromMemberId: 4,
                    fromMemberName: 'Rohan',
                    fromIsYou: false,
                    toMemberId: 1,
                    toMemberName: 'You',
                    toIsYou: true,
                    toUpiId: null,
                    amount: 500,
                },
            ],
            isClosed: false,
            linkedExpenseIds: [],
            linkedSettlementOutflow: 0,
            linkedSettlementInflow: 0,
        });
        mockGetLocalGroupUnimportedYourShare.mockResolvedValue({
            totalShare: 500,
            alreadyImportedShare: 0,
            unimportedShare: 500,
        });
        mockGetGroupAlreadyLinkedExpenseOutflow.mockResolvedValue(0);
        mockSyncGroupBalanceToLocalIou.mockResolvedValue({
            accountId: 88,
            accountName: 'Rohan',
            previousBalance: 0,
            newBalance: 500,
            direction: 'THEY_OWE_YOU',
            amountAdded: 500,
        });
    });

    it('defaults individual Import to Full Bill Paid (₹2,000) when You paid the expense', async () => {
        await render(
            <PaperProvider>
                <LocalSplitGroupDetailView groupId={9} onBack={jest.fn()} initialTab="expenses" />
            </PaperProvider>
        );

        await fireEvent.press(await screen.findByText('Import'));

        await waitFor(() => {
            expect(screen.getByText('Import to CleverCash')).toBeOnTheScreen();
            expect(screen.getByDisplayValue('2000.00')).toBeOnTheScreen();
            expect(screen.getByText(/Full Bill Paid \(₹2000\.00\)/i)).toBeOnTheScreen();
        });
    });

    it('shows combined ₹1,000 bank deduction (₹500 share + ₹500 lent via IOUs) in Finalize & Settle modal', async () => {
        await render(
            <PaperProvider>
                <LocalSplitGroupDetailView groupId={9} onBack={jest.fn()} initialTab="settle" />
            </PaperProvider>
        );

        await fireEvent.press(await screen.findByText('Export Share'));

        await waitFor(() => {
            expect(
                screen.getByText(/Deduct ₹1000\.00 total from your CleverCash account \(₹500\.00 share \+ ₹500\.00 lent via IOUs\)/i)
            ).toBeOnTheScreen();
            expect(screen.getByText('Confirm & Move to CleverCash')).toBeOnTheScreen();
        });
    });

    it('lets Import IOU deduct the lent ₹500 from chosen bank account by default and allows opting out', async () => {
        const onConfirm = jest.fn(async () => {});

        await render(
            <PaperProvider>
                <ImportIouModal
                    visible={true}
                    debts={[{ personName: 'Rohan', amount: 500, direction: 'THEY_OWE_YOU' }]}
                    personalAccounts={[{ id: 10, name: 'HDFC Bank', type: 'BANK', balance: 10000 } as any]}
                    groupName="Team Dinner"
                    onClose={jest.fn()}
                    onConfirm={onConfirm}
                />
            </PaperProvider>
        );

        expect(await screen.findByText('Import & Transfer ₹500.00')).toBeOnTheScreen();
        await fireEvent.press(screen.getByText('Import & Transfer ₹500.00'));
        await waitFor(() => {
            expect(onConfirm).toHaveBeenCalledWith(10);
        });

        onConfirm.mockClear();
        await fireEvent(screen.getByTestId('import-iou-affect-bank-switch'), 'valueChange', false);
        await waitFor(() => {
            expect(screen.getByText(/Personal bank & cash accounts will NOT be affected/i)).toBeOnTheScreen();
        });
        await fireEvent.press(screen.getByTestId('import-iou-confirm-btn'));
        await waitFor(() => {
            expect(onConfirm).toHaveBeenCalledWith(null);
        });
    });
});
