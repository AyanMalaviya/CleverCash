const mockDb = {
    getAllAsync: jest.fn(),
    getFirstAsync: jest.fn(),
    runAsync: jest.fn(),
    execAsync: jest.fn(),
    withTransactionAsync: jest.fn(async (cb: () => Promise<void>) => cb()),
};

jest.mock('../../src/database/db', () => ({
    openDatabase: jest.fn(async () => mockDb),
}));

const mockAddTransaction = jest.fn(async () => 404);
const mockDeleteTransaction = jest.fn(async () => {});
const mockSyncGroupBalanceToLocalIou = jest.fn(async () => ({ amountAdded: 0 }));

jest.mock('../../src/database/services', () => ({
    addTransaction: (...args: any[]) => mockAddTransaction(...(args as [])),
    deleteTransaction: (...args: any[]) => mockDeleteTransaction(...(args as [])),
    syncGroupBalanceToLocalIou: (...args: any[]) => mockSyncGroupBalanceToLocalIou(...(args as [])),
}));

import {
    addLocalExpense,
    calculateLocalGroupBalances,
    closeLocalGroupAndExportToApp,
    deleteLocalGroup,
    getLocalGroupExpenses,
    getLocalSplitDashboardData,
    recordLocalSettlement,
} from '../../src/services/LocalSplitService';

describe('LocalSplitService batched queries & integer debt simplification', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockDb.withTransactionAsync.mockImplementation(async (cb: () => Promise<void>) => cb());
    });

    it('loads expenses and splits in 2 batched queries instead of N+1 loops', async () => {
        mockDb.getAllAsync
            .mockResolvedValueOnce([
                { id: 101, group_id: 1, title: 'Coffee', amount: 300, paid_by_member_id: 1, paid_by_member_name: 'You' },
                { id: 102, group_id: 1, title: 'Snacks', amount: 150, paid_by_member_id: 2, paid_by_member_name: 'Sam' },
                { id: 103, group_id: 1, title: 'Taxi', amount: 240, paid_by_member_id: 1, paid_by_member_name: 'You' },
            ])
            .mockResolvedValueOnce([
                { id: 1, expense_id: 101, member_id: 1, owed_amount: 150, member_name: 'You' },
                { id: 2, expense_id: 101, member_id: 2, owed_amount: 150, member_name: 'Sam' },
                { id: 3, expense_id: 103, member_id: 1, owed_amount: 120, member_name: 'You' },
            ]);

        const expenses = await getLocalGroupExpenses(1);

        expect(mockDb.getAllAsync).toHaveBeenCalledTimes(2);
        expect(mockDb.getAllAsync.mock.calls[1][0]).toContain('WHERE s.expense_id IN (?,?,?)');
        expect(expenses[0].splits).toHaveLength(2);
        expect(expenses[1].splits).toEqual([]);
        expect(expenses[2].splits).toHaveLength(1);
    });

    it('returns empty array immediately with 1 query when a group has no expenses', async () => {
        mockDb.getAllAsync.mockResolvedValueOnce([]);
        const expenses = await getLocalGroupExpenses(7);
        expect(expenses).toEqual([]);
        expect(mockDb.getAllAsync).toHaveBeenCalledTimes(1);
    });

    it('calculates exact minor-unit net balances and greedy simplified settlements', async () => {
        // Members: 1 (You), 2 (Sam), 3 (Alex)
        mockDb.getAllAsync
            .mockResolvedValueOnce([
                { id: 1, group_id: 1, name: 'You', is_you: 1 },
                { id: 2, group_id: 1, name: 'Sam', is_you: 0 },
                { id: 3, group_id: 1, name: 'Alex', is_you: 0 },
            ])
            // expense rows: You paid 100.00 + 20.10 = 120.10
            .mockResolvedValueOnce([
                { paid_by_member_id: 1, amount: 100.0 },
                { paid_by_member_id: 1, amount: 20.1 },
            ])
            // split rows: each owes 40.03 / 40.03 / 40.04
            .mockResolvedValueOnce([
                { member_id: 1, owed_amount: 40.03 },
                { member_id: 2, owed_amount: 40.03 },
                { member_id: 3, owed_amount: 40.04 },
            ])
            // settlements: Sam already paid You 10.00
            .mockResolvedValueOnce([{ payer_member_id: 2, payee_member_id: 1, amount: 10.0 }]);

        mockDb.getFirstAsync.mockResolvedValueOnce({ is_closed: 0 });

        const result = await calculateLocalGroupBalances(1);

        expect(result.totalGroupSpent).toBe(120.1);
        // You: paid 120.10 - (owed 40.03 + receivedSettlement 10.00) = +70.07
        expect(result.yourBalance).toBe(70.07);
        expect(result.simplifiedDebts).toEqual([
            expect.objectContaining({ fromMemberId: 3, toMemberId: 1, amount: 40.04 }),
            expect.objectContaining({ fromMemberId: 2, toMemberId: 1, amount: 30.03 }),
        ]);
    });
});

describe('LocalSplitService personal account opt-out & close behavior', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockDb.withTransactionAsync.mockImplementation(async (cb: () => Promise<void>) => cb());
    });

    function mockOpenGroupBeforeClose() {
        mockDb.getFirstAsync
            // 1. group lookup
            .mockResolvedValueOnce({ id: 5, name: 'Goa Trip', emoji: '🏖️', is_closed: 0 })
            // 2. getLocalGroupUnimportedYourShare -> total_share
            .mockResolvedValueOnce({ total_share: 1200 })
            // 3. getLocalGroupUnimportedYourShare -> imported_share
            .mockResolvedValueOnce({ imported_share: 0 })
            // 4. calculateLocalGroupBalances -> is_closed check
            .mockResolvedValueOnce({ is_closed: 0 });

        mockDb.getAllAsync
            // members
            .mockResolvedValueOnce([
                { id: 1, group_id: 5, name: 'You', is_you: 1 },
                { id: 2, group_id: 5, name: 'Sam', is_you: 0 },
            ])
            // expenses (You paid 1200, Sam paid 1200 -> net 0 or You paid 2400 -> Sam owes You 1200)
            .mockResolvedValueOnce([{ paid_by_member_id: 1, amount: 2400 }])
            // splits
            .mockResolvedValueOnce([
                { member_id: 1, owed_amount: 1200 },
                { member_id: 2, owed_amount: 1200 },
            ])
            // settlements
            .mockResolvedValueOnce([]);
    }

    it('stores final_imported_share = 0 and final_imported_account_name = null when recordExpense is false', async () => {
        mockOpenGroupBeforeClose();

        const res = await closeLocalGroupAndExportToApp({
            groupId: 5,
            recordExpense: false,
            accountId: 99,
            accountName: 'HDFC Bank',
            importUnsettledIous: false,
        });

        expect(mockAddTransaction).not.toHaveBeenCalled();
        expect(mockSyncGroupBalanceToLocalIou).not.toHaveBeenCalled();
        expect(res).toEqual({
            groupId: 5,
            finalShare: 0,
            expenseTxId: null,
            importedIousCount: 0,
            iouDetails: [],
        });

        expect(mockDb.runAsync).toHaveBeenCalledTimes(1);
        const [sql, params] = mockDb.runAsync.mock.calls[0];
        expect(sql).toContain('UPDATE local_split_groups');
        expect(params).toEqual([null, 0, null, 5]);
    });

    it('records consolidated personal expense and persists account metadata when recordExpense is true', async () => {
        mockOpenGroupBeforeClose();

        const res = await closeLocalGroupAndExportToApp({
            groupId: 5,
            recordExpense: true,
            accountId: 12,
            accountName: 'ICICI Savings',
            categoryId: 3,
            importUnsettledIous: false,
        });

        expect(mockAddTransaction).toHaveBeenCalledTimes(1);
        expect(mockAddTransaction).toHaveBeenCalledWith(
            1200,
            'EXPENSE',
            12,
            'CleverSplit: Goa Trip',
            3,
            'Consolidated personal share from Goa Trip',
            undefined,
            expect.any(String)
        );
        expect(res.expenseTxId).toBe(404);
        expect(res.finalShare).toBe(1200);

        const [, params] = mockDb.runAsync.mock.calls[0];
        expect(params).toEqual([404, 1200, 'ICICI Savings', 5]);
    });

    it('does not touch personal accounts when recordLocalSettlement is called without linkPersonalAccountId', async () => {
        mockDb.runAsync.mockResolvedValueOnce({ lastInsertRowId: 77 });

        const settlementId = await recordLocalSettlement(5, 1, 2, 500, 'UPI', 'Settled via UPI', null);

        expect(settlementId).toBe(77);
        expect(mockAddTransaction).not.toHaveBeenCalled();
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            expect.stringContaining('INSERT INTO local_split_settlements'),
            [5, 1, 2, 500, 'UPI', 'Settled via UPI', null]
        );
    });

    it('keeps bank accounts untouched even when recordExpense is false and importUnsettledIous is true', async () => {
        mockOpenGroupBeforeClose();
        mockSyncGroupBalanceToLocalIou.mockResolvedValueOnce({ amountAdded: 1200 });

        const res = await closeLocalGroupAndExportToApp({
            groupId: 5,
            recordExpense: false,
            accountId: 99,
            accountName: 'HDFC Bank',
            categoryId: 3,
            importUnsettledIous: true,
        });

        expect(mockAddTransaction).not.toHaveBeenCalled();
        expect(mockSyncGroupBalanceToLocalIou).toHaveBeenCalledTimes(1);
        expect(res.expenseTxId).toBeNull();
        expect(res.finalShare).toBe(0);
        expect(res.importedIousCount).toBe(1);

        const [sql, params] = mockDb.runAsync.mock.calls[0];
        expect(sql).toContain('UPDATE local_split_groups');
        expect(params).toEqual([null, 0, null, 5]);
    });

    it('deducts share + unsettled friend IOU transfer (₹1,000 total) when user paid 2000 for 4, got 500 from 2 friends, 1 remains', async () => {
        mockDb.getFirstAsync
            .mockResolvedValueOnce({ id: 9, name: 'Team Dinner', emoji: '🍕', is_closed: 0 })
            .mockResolvedValueOnce({ total_share: 500 })
            .mockResolvedValueOnce({ imported_share: 0 })
            .mockResolvedValueOnce({ is_closed: 0 });

        mockDb.getAllAsync
            .mockResolvedValueOnce([
                { id: 1, group_id: 9, name: 'You', is_you: 1 },
                { id: 2, group_id: 9, name: 'Amit', is_you: 0 },
                { id: 3, group_id: 9, name: 'Neha', is_you: 0 },
                { id: 4, group_id: 9, name: 'Rohan', is_you: 0 },
            ])
            .mockResolvedValueOnce([{ paid_by_member_id: 1, amount: 2000, linked_transaction_id: null }])
            .mockResolvedValueOnce([
                { member_id: 1, owed_amount: 500 },
                { member_id: 2, owed_amount: 500 },
                { member_id: 3, owed_amount: 500 },
                { member_id: 4, owed_amount: 500 },
            ])
            .mockResolvedValueOnce([
                { payer_member_id: 2, payee_member_id: 1, amount: 500, linked_transaction_id: null },
                { payer_member_id: 3, payee_member_id: 1, amount: 500, linked_transaction_id: null },
            ]);

        mockSyncGroupBalanceToLocalIou.mockResolvedValueOnce({ amountAdded: 500, transactionId: 808 } as any);

        const res = await closeLocalGroupAndExportToApp({
            groupId: 9,
            recordExpense: true,
            accountId: 12,
            accountName: 'HDFC Bank',
            categoryId: 3,
            importUnsettledIous: true,
        });

        expect(mockAddTransaction).toHaveBeenCalledTimes(1);
        expect(mockAddTransaction).toHaveBeenCalledWith(
            500,
            'EXPENSE',
            12,
            'CleverSplit: Team Dinner',
            3,
            'Consolidated personal share from Team Dinner',
            undefined,
            expect.any(String)
        );
        expect(mockSyncGroupBalanceToLocalIou).toHaveBeenCalledWith(
            'Rohan',
            500,
            'THEY_OWE_YOU',
            'Team Dinner',
            12
        );
        expect(res.breakdown).toEqual({
            bankExpenseAmount: 500,
            lentBankAmount: 500,
            reimbursementAdjustment: 0,
            netBankDeducted: 1000,
        });
        expect(res.finalShare).toBe(1000);
    });

    it('reconciles the full ₹2,000 outflow when both ₹500 friend settlements were linked directly to Bank', async () => {
        mockDb.getFirstAsync
            .mockResolvedValueOnce({ id: 9, name: 'Team Dinner', emoji: '🍕', is_closed: 0 })
            .mockResolvedValueOnce({ total_share: 500 })
            .mockResolvedValueOnce({ imported_share: 0 })
            .mockResolvedValueOnce({ is_closed: 0 });

        mockDb.getAllAsync
            .mockResolvedValueOnce([
                { id: 1, group_id: 9, name: 'You', is_you: 1 },
                { id: 2, group_id: 9, name: 'Amit', is_you: 0 },
                { id: 3, group_id: 9, name: 'Neha', is_you: 0 },
                { id: 4, group_id: 9, name: 'Rohan', is_you: 0 },
            ])
            .mockResolvedValueOnce([{ paid_by_member_id: 1, amount: 2000, linked_transaction_id: null }])
            .mockResolvedValueOnce([
                { member_id: 1, owed_amount: 500 },
                { member_id: 2, owed_amount: 500 },
                { member_id: 3, owed_amount: 500 },
                { member_id: 4, owed_amount: 500 },
            ])
            .mockResolvedValueOnce([
                { payer_member_id: 2, payee_member_id: 1, amount: 500, linked_transaction_id: 91 },
                { payer_member_id: 3, payee_member_id: 1, amount: 500, linked_transaction_id: 92 },
            ]);

        mockSyncGroupBalanceToLocalIou.mockResolvedValueOnce({ amountAdded: 500, transactionId: 808 } as any);

        const res = await closeLocalGroupAndExportToApp({
            groupId: 9,
            recordExpense: true,
            accountId: 12,
            accountName: 'HDFC Bank',
            categoryId: 3,
            importUnsettledIous: true,
        });

        expect(mockAddTransaction).toHaveBeenCalledTimes(2);
        expect(mockAddTransaction).toHaveBeenNthCalledWith(
            1,
            500,
            'EXPENSE',
            12,
            'CleverSplit: Team Dinner',
            3,
            'Consolidated personal share from Team Dinner',
            undefined,
            expect.any(String)
        );
        expect(mockAddTransaction).toHaveBeenNthCalledWith(
            2,
            1000,
            'EXPENSE',
            12,
            'CleverSplit: Team Dinner (Group Bill Paid)',
            3,
            'Bill paid for reimbursed friends in Team Dinner',
            undefined,
            expect.any(String)
        );
        expect(mockSyncGroupBalanceToLocalIou).toHaveBeenCalledWith(
            'Rohan',
            500,
            'THEY_OWE_YOU',
            'Team Dinner',
            12
        );
        expect(res.breakdown?.netBankDeducted).toBe(2000);
    });

    it('loads all local split groups and cross-group debts in 5 batched SQL queries regardless of group count', async () => {
        mockDb.getAllAsync
            // 1. All active groups (3 groups)
            .mockResolvedValueOnce([
                { id: 1, name: 'Goa', emoji: '🏖️', is_closed: 0, is_archived: 0 },
                { id: 2, name: 'Flat', emoji: '🏠', is_closed: 0, is_archived: 0 },
                { id: 3, name: 'Old', emoji: '✅', is_closed: 1, is_archived: 0 },
            ])
            // 2. All members across groups
            .mockResolvedValueOnce([
                { id: 11, group_id: 1, name: 'You', is_you: 1 },
                { id: 12, group_id: 1, name: 'Amit', is_you: 0, upi_id: 'amit@ybl' },
                { id: 21, group_id: 2, name: 'You', is_you: 1 },
                { id: 22, group_id: 2, name: 'Sam', is_you: 0, upi_id: 'sam@okaxis' },
            ])
            // 3. All expenses across groups
            .mockResolvedValueOnce([
                { group_id: 1, paid_by_member_id: 11, amount: 1000, linked_transaction_id: null },
                { group_id: 2, paid_by_member_id: 22, amount: 400, linked_transaction_id: null },
            ])
            // 4. All splits across groups
            .mockResolvedValueOnce([
                { group_id: 1, member_id: 11, owed_amount: 500 },
                { group_id: 1, member_id: 12, owed_amount: 500 },
                { group_id: 2, member_id: 21, owed_amount: 200 },
                { group_id: 2, member_id: 22, owed_amount: 200 },
            ])
            // 5. All settlements across groups
            .mockResolvedValueOnce([]);

        const overview = await getLocalSplitDashboardData();

        expect(mockDb.getAllAsync).toHaveBeenCalledTimes(5);
        expect(overview.groups).toHaveLength(3);
        expect(overview.totalOwed).toBe(500);
        expect(overview.totalOwe).toBe(200);
        expect(overview.debts).toHaveLength(2);
    });
});

describe('LocalSplitService balance integrity fixes', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockDb.withTransactionAsync.mockImplementation(async (cb: () => Promise<void>) => cb());
    });

    it('deleteLocalGroup cleans up linked personal transactions from both expenses and settlements', async () => {
        mockDb.getAllAsync
            // linked expense transactions
            .mockResolvedValueOnce([{ linked_transaction_id: 101 }])
            // linked settlement transactions
            .mockResolvedValueOnce([{ linked_transaction_id: 202 }, { linked_transaction_id: 203 }]);
        mockDb.runAsync.mockResolvedValue({ changes: 1 });

        await deleteLocalGroup(42);

        expect(mockDeleteTransaction).toHaveBeenCalledTimes(3);
        expect(mockDeleteTransaction).toHaveBeenNthCalledWith(1, 101);
        expect(mockDeleteTransaction).toHaveBeenNthCalledWith(2, 202);
        expect(mockDeleteTransaction).toHaveBeenNthCalledWith(3, 203);
    });

    it('addLocalExpense validates personalAccountId exists before inserting the split expense', async () => {
        mockDb.getFirstAsync
            // group closed check
            .mockResolvedValueOnce({ is_closed: 0 })
            // account existence check -> missing!
            .mockResolvedValueOnce(null);

        await expect(
            addLocalExpense({
                groupId: 5,
                title: 'Lunch',
                amount: 400,
                paidByMemberId: 1,
                splitType: 'EQUAL',
                splits: [
                    { memberId: 1, amount: 200 },
                    { memberId: 2, amount: 200 },
                ],
                linkPersonalTransaction: true,
                personalAccountId: 999,
                personalLinkMode: 'FULL_AMOUNT',
            })
        ).rejects.toThrow('Selected personal account could not be found.');

        expect(mockDb.runAsync).not.toHaveBeenCalled();
        expect(mockAddTransaction).not.toHaveBeenCalled();
    });

    it('recordLocalSettlement propagates addTransaction failures when linkPersonalAccountId is supplied', async () => {
        mockDb.getFirstAsync
            // payer
            .mockResolvedValueOnce({ id: 1, group_id: 5, name: 'You', is_you: 1 })
            // payee
            .mockResolvedValueOnce({ id: 2, group_id: 5, name: 'Sam', is_you: 0 })
            // group
            .mockResolvedValueOnce({ name: 'Goa Trip' });
        mockAddTransaction.mockRejectedValueOnce(new Error('DB write failed'));

        await expect(
            recordLocalSettlement(5, 1, 2, 500, 'UPI', 'Settled', 10)
        ).rejects.toThrow('DB write failed');

        expect(mockDb.runAsync).not.toHaveBeenCalled();
    });
});
