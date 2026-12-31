import React from 'react';
import { Alert } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import { LocalSplitGroupDetailView } from '../../src/components/LocalSplitGroupDetailView';
import {
    buildCloseGroupCompletionMessage,
    getClosedGroupArchiveCardSubtitle,
    getClosedGroupBannerSubtitle,
    getClosedGroupListCardSubtitle,
    getCloseGroupCompletionAlertTitle,
    getCloseGroupConfirmButtonLabel,
    getCloseGroupModalAccountSubtitle,
} from '../../src/utils/cleverSplitCloseSummary';

const mockGetLocalGroupById = jest.fn();
const mockGetLocalGroupMembers = jest.fn();
const mockGetLocalGroupExpenses = jest.fn();
const mockCalculateLocalGroupBalances = jest.fn();
const mockGetLocalGroupUnimportedYourShare = jest.fn();
const mockCloseLocalGroupAndExportToApp = jest.fn();
const mockRecordLocalSettlement = jest.fn();

jest.mock('../../src/services/LocalSplitService', () => ({
    getLocalGroupById: (...args: any[]) => mockGetLocalGroupById(...args),
    getLocalGroupMembers: (...args: any[]) => mockGetLocalGroupMembers(...args),
    getLocalGroupExpenses: (...args: any[]) => mockGetLocalGroupExpenses(...args),
    calculateLocalGroupBalances: (...args: any[]) => mockCalculateLocalGroupBalances(...args),
    getLocalGroupUnimportedYourShare: (...args: any[]) => mockGetLocalGroupUnimportedYourShare(...args),
    closeLocalGroupAndExportToApp: (...args: any[]) => mockCloseLocalGroupAndExportToApp(...args),
    addLocalExpense: jest.fn(),
    deleteLocalExpense: jest.fn(),
    recordLocalSettlement: (...args: any[]) => mockRecordLocalSettlement(...args),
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

jest.mock('../../src/database/services', () => ({
    getAccounts: (...args: any[]) => mockGetAccounts(...args),
    getCategories: (...args: any[]) => mockGetCategories(...args),
    addTransaction: jest.fn(),
    syncGroupBalanceToLocalIou: jest.fn(),
    syncMultipleGroupBalancesToLocalIou: jest.fn(),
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

const formatInr = (v: number) => `₹${v.toFixed(2)}`;

describe('cleverSplitCloseSummary copy helpers', () => {
    it('never shows moved-to-bank or moved-to-CleverCash copy when accounts are not affected', () => {
        const closedNoExport = {
            final_imported_tx_id: null,
            final_imported_share: 500, // even with legacy non-zero share value, tx_id is null
            final_imported_account_name: 'HDFC Bank',
        };

        const bannerText = getClosedGroupBannerSubtitle(closedNoExport, formatInr);
        const archiveText = getClosedGroupArchiveCardSubtitle(closedNoExport);
        const listText = getClosedGroupListCardSubtitle(closedNoExport);
        const toggleSub = getCloseGroupModalAccountSubtitle({
            closeRecordExpense: false,
            netBankExpenseAmount: 500,
            unimportedShareAmount: 500,
            formatAmount: formatInr,
        });
        const btnLabel = getCloseGroupConfirmButtonLabel({
            recordExpense: false,
            netBankExpenseAmount: 500,
            importUnsettledIous: false,
            unsettledDebtsCount: 1,
        });
        const alertMsg = buildCloseGroupCompletionMessage({
            expenseTxId: null,
            recordedBankAmount: 0,
            accountName: null,
            importedIousCount: 0,
            importIousSelected: false,
            formatAmount: formatInr,
        });

        for (const str of [bannerText, archiveText, listText, toggleSub, btnLabel, alertMsg]) {
            expect(str).not.toMatch(/moved to clevercash/i);
            expect(str).not.toMatch(/moved to bank/i);
            expect(str).not.toMatch(/was recorded in/i);
        }

        expect(bannerText).toMatch(/personal accounts were not affected/i);
        expect(archiveText).toMatch(/personal bank and cash accounts were not affected/i);
        expect(listText).toBe('Settled & Closed Archive');
        expect(toggleSub).toMatch(/will NOT be affected/i);
        expect(btnLabel).toBe('Confirm & Close Group');
        expect(alertMsg).toMatch(/Personal bank and cash accounts were not affected/i);
    });

    it('shows recorded account details when user explicitly exports to a CleverCash account', () => {
        const closedWithExport = {
            final_imported_tx_id: 99,
            final_imported_share: 450,
            final_imported_account_name: 'HDFC Bank',
        };

        expect(getClosedGroupBannerSubtitle(closedWithExport, formatInr)).toBe(
            'Your fair share ₹450.00 was recorded in HDFC Bank.'
        );
        expect(getClosedGroupArchiveCardSubtitle(closedWithExport)).toMatch(/recorded in HDFC Bank/i);
        expect(getClosedGroupListCardSubtitle(closedWithExport)).toBe('Settled & Exported to CleverCash');
        expect(
            getCloseGroupConfirmButtonLabel({
                recordExpense: true,
                netBankExpenseAmount: 450,
                importUnsettledIous: false,
                unsettledDebtsCount: 0,
            })
        ).toBe('Confirm & Move to CleverCash');
        expect(
            getCloseGroupConfirmButtonLabel({
                recordExpense: false,
                netBankExpenseAmount: 300,
                importUnsettledIous: true,
                unsettledDebtsCount: 1,
            })
        ).toBe('Confirm & Close & Sync IOUs');
        expect(
            getCloseGroupCompletionAlertTitle({
                expenseTxId: null,
                importedIousCount: 1,
            })
        ).toBe('Group Closed & IOUs Synced');
    });
});

describe('<LocalSplitGroupDetailView /> opt-out of affecting accounts', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockGetAccounts.mockResolvedValue([
            { id: 10, name: 'HDFC Bank', type: 'BANK', balance: 5000 },
            { id: 20, name: 'Sam (IOU)', type: 'IOU', balance: 0 },
        ]);
        mockGetCategories.mockResolvedValue([
            { id: 1, name: 'Food & Dining', type: 'EXPENSE', icon: 'silverware-fork-knife', color: '#ff5722' },
        ]);
        mockGetLocalGroupMembers.mockResolvedValue([
            { id: 1, group_id: 5, name: 'You', is_you: 1 },
            { id: 2, group_id: 5, name: 'Sam', is_you: 0 },
        ]);
        mockGetLocalGroupExpenses.mockResolvedValue([
            {
                id: 101,
                group_id: 5,
                title: 'Dinner',
                amount: 1000,
                category: 'Food & Dining',
                paid_by_member_id: 1,
                paid_by_member_name: 'You',
                splits: [
                    { member_id: 1, owed_amount: 500 },
                    { member_id: 2, owed_amount: 500 },
                ],
            },
        ]);
    });

    it('renders closed archive without claiming expenses moved to bank/CleverCash when final_imported_tx_id is null', async () => {
        mockGetLocalGroupById.mockResolvedValue({
            id: 5,
            name: 'Weekend Trip',
            emoji: '✈️',
            is_closed: 1,
            final_imported_tx_id: null,
            final_imported_share: 0,
            final_imported_account_name: null,
            member_count: 2,
            total_spent: 1000,
            your_net_balance: 0,
        });
        mockCalculateLocalGroupBalances.mockResolvedValue({
            totalGroupSpent: 1000,
            yourBalance: 0,
            memberBalances: [],
            simplifiedDebts: [],
            isClosed: true,
            finalShare: 0,
        });

        await render(
            <PaperProvider>
                <LocalSplitGroupDetailView groupId={5} onBack={jest.fn()} initialTab="settle" />
            </PaperProvider>
        );

        await waitFor(() => {
            expect(screen.getByText(/Group settled and closed\. Personal accounts were not affected\./i)).toBeOnTheScreen();
        });

        expect(screen.getByText(/Personal bank and cash accounts were not affected\. This group is locked as an immutable archive\./i)).toBeOnTheScreen();
        expect(screen.queryByText(/moved to clevercash/i)).toBeNull();
        expect(screen.queryByText(/moved to bank/i)).toBeNull();
        expect(screen.queryByText(/was recorded in/i)).toBeNull();
    });

    it('updates Close Modal copy & button and closes without passing personal account when switches are turned OFF', async () => {
        const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());

        mockGetLocalGroupById.mockResolvedValue({
            id: 5,
            name: 'Weekend Trip',
            emoji: '✈️',
            is_closed: 0,
            member_count: 2,
            total_spent: 1000,
            your_net_balance: 0,
        });
        mockCalculateLocalGroupBalances.mockResolvedValue({
            totalGroupSpent: 1000,
            yourBalance: 0,
            memberBalances: [
                { memberId: 1, name: 'You', isYou: true, totalPaid: 1000, totalOwed: 500, netBalance: 0 },
                { memberId: 2, name: 'Sam', isYou: false, totalPaid: 0, totalOwed: 500, netBalance: 0 },
            ],
            simplifiedDebts: [],
            isClosed: false,
        });
        mockGetLocalGroupUnimportedYourShare.mockResolvedValue({
            totalShare: 500,
            alreadyImportedShare: 0,
            unimportedShare: 500,
        });
        mockCloseLocalGroupAndExportToApp.mockResolvedValue({
            groupId: 5,
            finalShare: 0,
            expenseTxId: null,
            importedIousCount: 0,
            iouDetails: [],
        });

        await render(
            <PaperProvider>
                <LocalSplitGroupDetailView groupId={5} onBack={jest.fn()} initialTab="settle" />
            </PaperProvider>
        );

        const openCloseBtn = await screen.findByText('Everything Settled • Close Group');
        await fireEvent.press(openCloseBtn);

        await waitFor(() => {
            expect(screen.getByText('Confirm & Move to CleverCash')).toBeOnTheScreen();
            expect(screen.getByText(/Deduct ₹500\.00 from your CleverCash account/i)).toBeOnTheScreen();
        });

        await fireEvent(screen.getByTestId('close-record-expense-switch'), 'valueChange', false);

        await waitFor(() => {
            expect(screen.getByText('Personal bank & cash accounts will NOT be affected')).toBeOnTheScreen();
            expect(screen.getByText('Confirm & Close Group')).toBeOnTheScreen();
        });
        expect(screen.queryByText('Confirm & Move to CleverCash')).toBeNull();

        await fireEvent.press(screen.getByText('Confirm & Close Group'));

        await waitFor(() => {
            expect(mockCloseLocalGroupAndExportToApp).toHaveBeenCalledWith({
                groupId: 5,
                recordExpense: false,
                accountId: undefined,
                accountName: undefined,
                categoryId: undefined,
                importUnsettledIous: true,
            });
        });

        expect(alertSpy).toHaveBeenCalledWith(
            'Group Closed',
            expect.stringContaining('Personal bank and cash accounts were not affected.')
        );
        alertSpy.mockRestore();
    });

    it('closes without affecting bank accounts even when unsettled debts are synced to IOUs', async () => {
        const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());

        mockGetLocalGroupById.mockResolvedValue({
            id: 5,
            name: 'Weekend Trip',
            emoji: '✈️',
            is_closed: 0,
            member_count: 2,
            total_spent: 1000,
            your_net_balance: -200,
        });
        mockCalculateLocalGroupBalances.mockResolvedValue({
            totalGroupSpent: 1000,
            yourBalance: -200,
            memberBalances: [
                { memberId: 1, name: 'You', isYou: true, totalPaid: 300, totalOwed: 500, netBalance: -200 },
                { memberId: 2, name: 'Sam', isYou: false, totalPaid: 700, totalOwed: 500, netBalance: 200 },
            ],
            simplifiedDebts: [
                {
                    fromMemberId: 1,
                    fromMemberName: 'You',
                    fromIsYou: true,
                    toMemberId: 2,
                    toMemberName: 'Sam',
                    toIsYou: false,
                    toUpiId: null,
                    amount: 200,
                },
            ],
            isClosed: false,
        });
        mockGetLocalGroupUnimportedYourShare.mockResolvedValue({
            totalShare: 500,
            alreadyImportedShare: 0,
            unimportedShare: 500,
        });
        mockCloseLocalGroupAndExportToApp.mockResolvedValue({
            groupId: 5,
            finalShare: 0,
            expenseTxId: null,
            importedIousCount: 1,
            iouDetails: [{ counterPartyName: 'Sam', type: 'PAYABLE', amount: 200 }],
        });

        await render(
            <PaperProvider>
                <LocalSplitGroupDetailView groupId={5} onBack={jest.fn()} initialTab="settle" />
            </PaperProvider>
        );

        await fireEvent.press(await screen.findByText('Everything Settled • Close Group'));

        await waitFor(() => {
            expect(screen.getByTestId('close-record-expense-switch')).toBeOnTheScreen();
        });

        await fireEvent(screen.getByTestId('close-record-expense-switch'), 'valueChange', false);

        await waitFor(() => {
            expect(screen.getByText('Personal bank & cash accounts will NOT be affected')).toBeOnTheScreen();
            expect(screen.getByText('Confirm & Close & Sync IOUs')).toBeOnTheScreen();
        });
        expect(screen.queryByText('Confirm & Move to CleverCash')).toBeNull();

        await fireEvent.press(screen.getByText('Confirm & Close & Sync IOUs'));

        await waitFor(() => {
            expect(mockCloseLocalGroupAndExportToApp).toHaveBeenCalledWith({
                groupId: 5,
                recordExpense: false,
                accountId: undefined,
                accountName: undefined,
                categoryId: undefined,
                importUnsettledIous: true,
                iouAccountIdByMemberId: { 2: 20 },
            });
        });

        expect(alertSpy).toHaveBeenCalledWith(
            'Group Closed & IOUs Synced',
            expect.stringContaining('Personal bank and cash accounts were not affected.')
        );
        const [, completionMessage] = alertSpy.mock.calls[0];
        expect(completionMessage).not.toMatch(/moved to bank|moved to clevercash|was recorded in/i);
        alertSpy.mockRestore();
    });

    it('defaults mid-way Record Settlement modal to NOT affecting personal bank/cash accounts', async () => {
        mockGetLocalGroupById.mockResolvedValue({
            id: 5,
            name: 'Weekend Trip',
            emoji: '✈️',
            is_closed: 0,
            member_count: 2,
            total_spent: 1000,
            your_net_balance: 500,
        });
        mockCalculateLocalGroupBalances.mockResolvedValue({
            totalGroupSpent: 1000,
            yourBalance: 500,
            memberBalances: [
                { memberId: 1, name: 'You', isYou: true, totalPaid: 1000, totalOwed: 500, netBalance: 500 },
                { memberId: 2, name: 'Sam', isYou: false, totalPaid: 0, totalOwed: 500, netBalance: -500 },
            ],
            simplifiedDebts: [
                {
                    fromMemberId: 2,
                    fromMemberName: 'Sam',
                    fromIsYou: false,
                    toMemberId: 1,
                    toMemberName: 'You',
                    toIsYou: true,
                    toUpiId: null,
                    amount: 500,
                },
            ],
            isClosed: false,
        });
        mockRecordLocalSettlement.mockResolvedValue(88);

        await render(
            <PaperProvider>
                <LocalSplitGroupDetailView groupId={5} onBack={jest.fn()} initialTab="settle" />
            </PaperProvider>
        );

        await fireEvent.press(await screen.findByText('Mark Paid'));

        await waitFor(() => {
            expect(screen.getByText('Record Settlement')).toBeOnTheScreen();
            expect(screen.getByText('Personal bank & cash accounts will NOT be affected')).toBeOnTheScreen();
        });
        expect(screen.getByTestId('settle-link-account-switch').props.value).toBe(false);

        await fireEvent.press(screen.getByText('Confirm Settlement'));

        await waitFor(() => {
            expect(mockRecordLocalSettlement).toHaveBeenCalledWith(5, 2, 1, 500, 'CASH', undefined, null);
        });
        expect(
            getCloseGroupConfirmButtonLabel({
                recordExpense: false,
                netBankExpenseAmount: 300,
                importUnsettledIous: true,
                unsettledDebtsCount: 1,
            })
        ).toBe('Confirm & Close & Sync IOUs');
        expect(
            getCloseGroupCompletionAlertTitle({
                expenseTxId: null,
                importedIousCount: 1,
            })
        ).toBe('Group Closed & IOUs Synced');
    });
});
