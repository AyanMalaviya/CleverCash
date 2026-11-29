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

import { calculateLocalGroupBalances, getLocalGroupExpenses } from '../../src/services/LocalSplitService';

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
