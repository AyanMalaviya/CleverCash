const mockDb = {
    getFirstAsync: jest.fn(),
    getAllAsync: jest.fn(),
};

jest.mock('../../src/database/db', () => ({
    openDatabase: jest.fn(async () => mockDb),
}));

import {
    buildTransactionWhereClause,
    getLedgerSummary,
    getTransactionsPaginated,
} from '../../src/database/repositories/transactionRepository';

describe('transactionRepository SQL filters, pagination, and aggregates', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('builds safe parameterized WHERE clauses with escaped LIKE wildcards', () => {
        const result = buildTransactionWhereClause({
            accountId: 3,
            categoryId: 9,
            type: 'EXPENSE',
            startDate: '2026-11-01',
            endDate: '2026-11-30',
            searchQuery: '50%_off\\deal',
        });

        expect(result.whereSql).toBe(
            "WHERE (account_id = ? OR to_account_id = ?) AND category_id = ? AND type = ? AND date >= ? AND date <= ? AND (title LIKE ? ESCAPE '\\' OR COALESCE(notes, '') LIKE ? ESCAPE '\\')"
        );
        expect(result.params).toEqual([
            3,
            3,
            9,
            'EXPENSE',
            '2026-11-01',
            '2026-11-30',
            '%50\\%\\_off\\\\deal%',
            '%50\\%\\_off\\\\deal%',
        ]);
    });

    it('paginates transactions cleanly with bounded limit/offset and hasMore indicator', async () => {
        mockDb.getFirstAsync.mockResolvedValueOnce({ total: 45 });
        mockDb.getAllAsync.mockResolvedValueOnce(
            Array.from({ length: 20 }, (_, i) => ({ id: i + 1, title: `Tx ${i + 1}`, amount: 100 }))
        );

        const page1 = await getTransactionsPaginated({ limit: 20, offset: 0, accountId: 1 });
        expect(page1.totalCount).toBe(45);
        expect(page1.items).toHaveLength(20);
        expect(page1.hasMore).toBe(true);
        expect(mockDb.getAllAsync.mock.calls[0][1]).toEqual([1, 1, 20, 0]);

        mockDb.getFirstAsync.mockResolvedValueOnce({ total: 25 });
        mockDb.getAllAsync.mockResolvedValueOnce([{ id: 25, title: 'Last', amount: 10 }]);
        const lastPage = await getTransactionsPaginated({ limit: 20, offset: 24 });
        expect(lastPage.hasMore).toBe(false);
    });

    it('rounds SQL aggregate totals cleanly', async () => {
        mockDb.getFirstAsync.mockResolvedValueOnce({
            totalIncome: 5000.105,
            totalExpense: 1250.333,
            totalTransfer: 400.0,
            transactionCount: 18,
        });

        const summary = await getLedgerSummary({ type: 'EXPENSE' });
        expect(summary).toEqual({
            totalIncome: 5000.11,
            totalExpense: 1250.33,
            totalTransfer: 400,
            transactionCount: 18,
        });
    });
});
