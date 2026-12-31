import React from 'react';
import { Alert } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { LocalSplitGroupDetailView } from '../../src/components/LocalSplitGroupDetailView';
import { LocalSplitGroupsList } from '../../src/components/LocalSplitGroupsList';

const mockGetLocalGroupById = jest.fn();
const mockGetLocalGroupMembers = jest.fn();
const mockGetLocalGroupExpenses = jest.fn();
const mockCalculateLocalGroupBalances = jest.fn();
const mockGetLocalGroupUnimportedYourShare = jest.fn();
const mockAddLocalExpense = jest.fn();
const mockRecordLocalSettlement = jest.fn();
const mockGetLocalGroups = jest.fn();
const mockGetAllLocalAggregatedDebts = jest.fn();

jest.mock('../../src/services/LocalSplitService', () => ({
    getLocalGroupById: (...args: any[]) => mockGetLocalGroupById(...args),
    getLocalGroupMembers: (...args: any[]) => mockGetLocalGroupMembers(...args),
    getLocalGroupExpenses: (...args: any[]) => mockGetLocalGroupExpenses(...args),
    calculateLocalGroupBalances: (...args: any[]) => mockCalculateLocalGroupBalances(...args),
    getLocalGroupUnimportedYourShare: (...args: any[]) => mockGetLocalGroupUnimportedYourShare(...args),
    getGroupAlreadyLinkedExpenseOutflow: jest.fn(async () => 0),
    closeLocalGroupAndExportToApp: jest.fn(),
    addLocalExpense: (...args: any[]) => mockAddLocalExpense(...args),
    deleteLocalExpense: jest.fn(),
    recordLocalSettlement: (...args: any[]) => mockRecordLocalSettlement(...args),
    addLocalMember: jest.fn(),
    deleteLocalGroup: jest.fn(),
    getLocalGroups: (...args: any[]) => mockGetLocalGroups(...args),
    createLocalGroup: jest.fn(),
    getAllLocalAggregatedDebts: (...args: any[]) => mockGetAllLocalAggregatedDebts(...args),
    getLocalSplitDashboardData: jest.fn(async () => {
        const [groups, debtData] = await Promise.all([
            mockGetLocalGroups(),
            mockGetAllLocalAggregatedDebts(),
        ]);
        return {
            groups,
            debts: debtData?.debts || [],
            totalOwe: debtData?.totalOwe || 0,
            totalOwed: debtData?.totalOwed || 0,
        };
    }),
    formatWhatsAppSettlementSummary: jest.fn(() => 'Summary'),
    formatWhatsAppExpenseShare: jest.fn(() => 'Expense'),
    updateYourUpiToAllGroups: jest.fn(),
    linkLocalExpenseToPersonalTx: jest.fn(),
    unlinkLocalExpenseFromPersonalTx: jest.fn(),
}));

const mockGetAccounts = jest.fn();
const mockGetCategories = jest.fn();

jest.mock('../../src/database/services', () => ({
    getAccounts: (...args: any[]) => mockGetAccounts(...args),
    getCategories: (...args: any[]) => mockGetCategories(...args),
    addTransaction: jest.fn(),
    syncGroupBalanceToLocalIou: jest.fn(),
    syncMultipleGroupBalancesToLocalIou: jest.fn(),
}));

jest.mock('../../src/services/AuthService', () => ({
    getUserUpiId: jest.fn(async () => null),
    saveUserUpiId: jest.fn(async () => {}),
}));

jest.mock('../../src/context/AuthContext', () => ({
    useAuth: () => ({ user: null }),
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

describe('CleverSplit account balance deduction defaults & flows', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
        mockGetAccounts.mockResolvedValue([
            { id: 10, name: 'HDFC Bank', type: 'BANK', balance: 5000 },
            { id: 11, name: 'Cash Wallet', type: 'CASH', balance: 1200 },
            { id: 20, name: 'Sam (IOU)', type: 'IOU', balance: 0 },
        ]);
        mockGetCategories.mockResolvedValue([
            { id: 1, name: 'Food & Dining', type: 'EXPENSE', icon: 'silverware-fork-knife', color: '#ff5722' },
        ]);
    });

    it('auto-selects You after async member load, defaults Deduct from Personal Account ON, and saves linked expense', async () => {
        mockGetLocalGroupById.mockResolvedValue({
            id: 5,
            name: 'Goa Trip',
            emoji: '🏖️',
            is_closed: 0,
            member_count: 2,
            total_spent: 0,
            your_net_balance: 0,
        });
        mockGetLocalGroupMembers.mockResolvedValue([
            { id: 1, group_id: 5, name: 'You', is_you: 1 },
            { id: 2, group_id: 5, name: 'Sam', is_you: 0 },
        ]);
        mockGetLocalGroupExpenses.mockResolvedValue([]);
        mockCalculateLocalGroupBalances.mockResolvedValue({
            totalGroupSpent: 0,
            yourBalance: 0,
            memberBalances: [
                { memberId: 1, name: 'You', isYou: true, totalPaid: 0, totalOwed: 0, netBalance: 0 },
                { memberId: 2, name: 'Sam', isYou: false, totalPaid: 0, totalOwed: 0, netBalance: 0 },
            ],
            simplifiedDebts: [],
            isClosed: false,
        });
        mockGetLocalGroupUnimportedYourShare.mockResolvedValue({
            totalShare: 0,
            alreadyImportedShare: 0,
            unimportedShare: 0,
        });
        mockAddLocalExpense.mockResolvedValue(99);

        await render(
            <PaperProvider>
                <LocalSplitGroupDetailView groupId={5} onBack={jest.fn()} initialTab="expenses" />
            </PaperProvider>
        );

        const addBtn = await screen.findByText('Add Expense');
        await fireEvent.press(addBtn);

        const deductSwitch = await screen.findByTestId('add-expense-affect-account-switch');
        expect(deductSwitch.props.value).toBe(true);

        await fireEvent.changeText(screen.getByPlaceholderText('e.g. Dinner, Fuel'), 'Dinner');
        await fireEvent.changeText(screen.getByPlaceholderText('0.00'), '1000');

        // Select second personal account (Cash Wallet)
        await fireEvent.press(screen.getByText(/Cash Wallet/));
        await fireEvent.press(screen.getByText('Save Expense'));

        await waitFor(() => {
            expect(mockAddLocalExpense).toHaveBeenCalledWith(
                expect.objectContaining({
                    groupId: 5,
                    title: 'Dinner',
                    amount: 1000,
                    paidByMemberId: 1,
                    linkPersonalTransaction: true,
                    personalAccountId: 11,
                    personalLinkMode: 'FULL_AMOUNT',
                })
            );
        });
    });

    it('opens Quick Settle modal from debt breakdown with account deduction ON by default and respects toggle OFF', async () => {
        mockGetLocalGroups.mockResolvedValue([
            {
                id: 5,
                name: 'Goa Trip',
                emoji: '🏖️',
                is_closed: 0,
                member_count: 2,
                total_spent: 1000,
                your_net_balance: -500,
            },
        ]);
        mockGetAllLocalAggregatedDebts.mockResolvedValue({
            totalOwedByYou: 500,
            totalOwedToYou: 0,
            debts: [
                {
                    groupId: 5,
                    groupName: 'Goa Trip',
                    groupEmoji: '🏖️',
                    otherMemberId: 2,
                    otherMemberName: 'Sam',
                    otherUpiId: null,
                    amount: 500,
                    direction: 'YOU_OWE',
                    debt: {
                        fromMemberId: 1,
                        fromName: 'You',
                        toMemberId: 2,
                        toName: 'Sam',
                        amount: 500,
                    },
                },
            ],
        });
        mockRecordLocalSettlement.mockResolvedValue(77);

        await render(
            <PaperProvider>
                <LocalSplitGroupsList />
            </PaperProvider>
        );

        const oweCard = await screen.findByText('YOU OWE');
        await fireEvent.press(oweCard);

        const markPaidBtn = await screen.findByText('Mark Paid');
        await fireEvent.press(markPaidBtn);

        const settleSwitch = await screen.findByTestId('offline-quick-settle-account-switch');
        expect(settleSwitch.props.value).toBe(true);

        // Confirm with default ON -> passes first spendable account (HDFC Bank, id 10)
        await fireEvent.press(screen.getByTestId('offline-quick-settle-confirm-btn'));

        await waitFor(() => {
            expect(mockRecordLocalSettlement).toHaveBeenCalledWith(
                5,
                1,
                2,
                500,
                'CASH',
                'Settled from Offline Debt Breakdown',
                10
            );
        });

        // Re-open Quick Settle from the breakdown modal, toggle switch OFF -> passes null
        mockRecordLocalSettlement.mockClear();
        const markPaidBtn2 = await screen.findByText('Mark Paid');
        await fireEvent.press(markPaidBtn2);

        const settleSwitch2 = await screen.findByTestId('offline-quick-settle-account-switch');
        await fireEvent(settleSwitch2, 'valueChange', false);
        await fireEvent.press(screen.getByTestId('offline-quick-settle-confirm-btn'));

        await waitFor(() => {
            expect(mockRecordLocalSettlement).toHaveBeenCalledWith(
                5,
                1,
                2,
                500,
                'CASH',
                'Settled from Offline Debt Breakdown',
                null
            );
        });
    });
});
