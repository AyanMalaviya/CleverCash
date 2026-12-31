const mockDeleteAsync = jest.fn(async (_uri: string, _opts?: any) => {});

const mockDb = {
    execAsync: jest.fn(async (_sql: string): Promise<void> => {}),
    runAsync: jest.fn(async (_sql: string, ..._params: any[]): Promise<any> => ({ changes: 1, lastInsertRowId: 501 })),
    getFirstAsync: jest.fn(async (_sql: string, ..._params: any[]): Promise<any> => null),
    getAllAsync: jest.fn(async (_sql: string, ..._params: any[]): Promise<any[]> => []),
    withTransactionAsync: jest.fn(async (cb: () => Promise<void>) => cb()),
    closeAsync: jest.fn(async () => {}),
};

jest.mock('expo-sqlite', () => ({
    defaultDatabaseDirectory: 'file:///mock-docs/SQLite/',
    openDatabaseAsync: jest.fn(async () => mockDb),
}));

jest.mock('expo-file-system/legacy', () => ({
    getInfoAsync: jest.fn(async () => ({ exists: true })),
    deleteAsync: (...args: any[]) => mockDeleteAsync(...(args as [string, any])),
    documentDirectory: 'file:///mock-docs/',
}));

jest.mock('../../src/services/AutoBackupService', () => ({
    triggerAutoBackupAfterTransaction: jest.fn(),
}));

jest.mock('../../src/services/BudgetAlertService', () => ({
    checkAndNotifyBudgetCrossing: jest.fn(async () => {}),
}));

import {
    clearAccountTransactions,
    deleteAccount,
    purgeSelectedAccounts,
    recordOneTimeSplitBill,
    updateTransaction,
} from '../../src/database/services';
import { subscribeLedgerChange } from '../../src/events/ledgerEvents';

describe('audited DB balance, deletion, and update fixes', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockDb.runAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 501 });
        mockDb.getFirstAsync.mockResolvedValue(null);
        mockDb.getAllAsync.mockResolvedValue([]);
    });

    it('deleteAccount skips neutral transfer rollback, preserves other accounts INCOME receipts, and nullifies to_account_id', async () => {
        mockDb.getFirstAsync.mockResolvedValueOnce({ id: 20, name: 'Sam', type: 'IOU', balance: 500 });
        mockDb.getAllAsync.mockResolvedValueOnce([
            { id: 1, type: 'TRANSFER', account_id: 10, to_account_id: 20, amount: 300, affects_balance: 0, image_uri: 'file:///transfer-neutral.jpg' },
            { id: 2, type: 'TRANSFER', account_id: 10, to_account_id: 20, amount: 200, affects_balance: 1, image_uri: null },
            { id: 3, type: 'INCOME', account_id: 10, to_account_id: 20, amount: 400, affects_balance: 1, image_uri: 'file:///bank-income.jpg' },
        ]);

        await deleteAccount(20, true);

        const accountUpdates = mockDb.runAsync.mock.calls.filter(([sql]) =>
            String(sql).includes('UPDATE accounts SET balance')
        );
        expect(accountUpdates).toEqual([
            ['UPDATE accounts SET balance = balance + ? WHERE id = ?', [200, 10]],
        ]);
        expect(mockDeleteAsync).toHaveBeenCalledWith('file:///transfer-neutral.jpg', { idempotent: true });
        expect(mockDeleteAsync).not.toHaveBeenCalledWith('file:///bank-income.jpg', expect.anything());

        const nullifyIdx = mockDb.runAsync.mock.calls.findIndex(([sql]) =>
            String(sql).includes('UPDATE transactions SET to_account_id = NULL')
        );
        const deleteIdx = mockDb.runAsync.mock.calls.findIndex(([sql]) =>
            String(sql).includes('DELETE FROM transactions WHERE account_id = ? OR to_account_id = ?')
        );
        expect(nullifyIdx).toBeGreaterThan(-1);
        expect(deleteIdx).toBeGreaterThan(nullifyIdx);
    });

    it('clearAccountTransactions guards neutral transfer rollback and preserves other accounts INCOME rows', async () => {
        mockDb.getFirstAsync.mockResolvedValueOnce({ id: 20, name: 'Sam', type: 'IOU', balance: 500 });
        mockDb.getAllAsync.mockResolvedValueOnce([
            { id: 1, type: 'TRANSFER', account_id: 20, to_account_id: 10, amount: 150, affects_balance: 0, image_uri: null },
            { id: 2, type: 'INCOME', account_id: 10, to_account_id: 20, amount: 500, affects_balance: 1, image_uri: 'file:///keep-me.jpg' },
        ]);

        await clearAccountTransactions(20, true);

        const accountUpdates = mockDb.runAsync.mock.calls.filter(([sql]) =>
            String(sql).includes('UPDATE accounts SET balance = balance')
        );
        expect(accountUpdates).toHaveLength(0);
        expect(mockDeleteAsync).not.toHaveBeenCalledWith('file:///keep-me.jpg', expect.anything());
        const nullifyCall = mockDb.runAsync.mock.calls.find(([sql]) =>
            String(sql).includes('UPDATE transactions SET to_account_id = NULL')
        );
        expect(nullifyCall).toBeTruthy();
    });

    it('purgeSelectedAccounts guards neutral transfer rollback and nullifies to_account_id for surviving accounts', async () => {
        mockDb.getAllAsync
            .mockResolvedValueOnce([{ id: 20, name: 'Sam', type: 'IOU', balance: 300 }])
            .mockResolvedValueOnce([
                { id: 1, type: 'TRANSFER', account_id: 10, to_account_id: 20, amount: 300, affects_balance: 0, image_uri: null },
                { id: 2, type: 'TRANSFER', account_id: 10, to_account_id: 20, amount: 100, affects_balance: 1, image_uri: null },
                { id: 3, type: 'INCOME', account_id: 10, to_account_id: 20, amount: 250, affects_balance: 1, image_uri: 'file:///keep-income.jpg' },
            ]);

        await purgeSelectedAccounts([20], true, true);

        const accountUpdates = mockDb.runAsync.mock.calls.filter(([sql]) =>
            String(sql).includes('UPDATE accounts SET balance = balance')
        );
        expect(accountUpdates).toEqual([
            ['UPDATE accounts SET balance = balance + ? WHERE id = ?', [100, 10]],
        ]);
        expect(mockDeleteAsync).not.toHaveBeenCalledWith('file:///keep-income.jpg', expect.anything());
        const nullifyIdx = mockDb.runAsync.mock.calls.findIndex(([sql]) =>
            String(sql).includes('UPDATE transactions SET to_account_id = NULL')
        );
        const deleteIdx = mockDb.runAsync.mock.calls.findIndex(([sql]) =>
            String(sql).includes('DELETE FROM transactions WHERE account_id IN')
        );
        expect(nullifyIdx).toBeGreaterThan(-1);
        expect(deleteIdx).toBeGreaterThan(nullifyIdx);
    });

    it('updateTransaction rejects newType === TRANSFER before deleting receipt image or reversing balances', async () => {
        mockDb.getFirstAsync.mockResolvedValueOnce({
            id: 42,
            amount: 500,
            type: 'EXPENSE',
            account_id: 10,
            affects_balance: 1,
            image_uri: 'file:///receipt.jpg',
        });

        await expect(
            updateTransaction(42, 500, 'TRANSFER', 10, 'Bad update', '2026-12-30T10:00:00.000Z', null, null)
        ).rejects.toThrow('Transfers cannot be updated directly.');

        expect(mockDeleteAsync).not.toHaveBeenCalled();
        expect(
            mockDb.runAsync.mock.calls.filter(([sql]) => String(sql).includes('UPDATE accounts SET balance'))
        ).toHaveLength(0);
    });
});

describe('recordOneTimeSplitBill', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockDb.getAllAsync.mockResolvedValue([]);
    });

    it('records single EXPENSE for your share and TRANSFERs to existing/new IOU accounts', async () => {
        let nextId = 100;
        mockDb.runAsync.mockImplementation(async (sql: string) => ({
            changes: 1,
            lastInsertRowId: sql.includes('INSERT INTO') ? ++nextId : 0,
        }));
        mockDb.getFirstAsync.mockImplementation(async (sql: string, params?: any[]) => {
            if (sql.includes('SELECT * FROM accounts WHERE id = ?') && params?.[0] === 1) {
                return { id: 1, name: 'HDFC Bank', type: 'BANK', balance: 10000, currency: 'INR' };
            }
            if (sql.includes("type = 'IOU'") && params?.[0] === 20) {
                return { id: 20, name: 'Sam', type: 'IOU', balance: 0, currency: 'INR' };
            }
            if (sql.includes('LOWER(name) = LOWER(?)') && params?.[0] === 'Neha') {
                return null;
            }
            if (sql.includes('SELECT balance FROM accounts WHERE id = ?')) {
                return { balance: 8500 };
            }
            return null;
        });

        const listener = jest.fn();
        const unsub = subscribeLedgerChange('accounts', listener);
        try {
            const res = await recordOneTimeSplitBill({
                title: 'Dinner',
                totalAmount: 1500,
                yourShare: 500,
                sourceAccountId: 1,
                categoryId: 3,
                currencySymbol: '₹',
                participants: [
                    { name: 'Sam', amount: 500, existingIouAccountId: 20, settlement: 'IOU' },
                    { name: 'Neha', amount: 500, settlement: 'IOU' },
                ],
            });

            expect(res.expenseTxId).toBe(102);
            expect(res.transferTxIds).toEqual([103, 104]);
            expect(res.createdIouAccounts).toEqual([{ id: 101, name: 'Neha' }]);
            expect(res.paidNowSameAccountCount).toBe(0);
            expect(res.paidNowOtherAccountCount).toBe(0);

            const expenseInserts = mockDb.runAsync.mock.calls.filter(([sql]) =>
                String(sql).includes("'EXPENSE'")
            );
            expect(expenseInserts).toHaveLength(1);
            expect((expenseInserts[0][1] as any[])[0]).toBe(500);

            const transferInserts = mockDb.runAsync.mock.calls.filter(([sql]) =>
                String(sql).includes("'TRANSFER'")
            );
            expect(transferInserts).toHaveLength(2);

            const balUpdates = mockDb.runAsync.mock.calls.filter(([sql]) =>
                String(sql).includes('UPDATE accounts SET balance')
            );
            expect(balUpdates).toEqual([
                ['UPDATE accounts SET balance = balance - ? WHERE id = ?', [500, 1]],
                ['UPDATE accounts SET balance = balance - ? WHERE id = ?', [500, 1]],
                ['UPDATE accounts SET balance = balance + ? WHERE id = ?', [500, 20]],
                ['UPDATE accounts SET balance = balance - ? WHERE id = ?', [500, 1]],
                ['UPDATE accounts SET balance = balance + ? WHERE id = ?', [500, 101]],
            ]);
            expect(listener).toHaveBeenCalledWith(['transactions', 'accounts']);
        } finally {
            unsub();
        }
    });

    it('handles mixed Paid Now (different account) and Settle Later (IOU) without fake income', async () => {
        let nextId = 200;
        mockDb.runAsync.mockImplementation(async () => ({ changes: 1, lastInsertRowId: ++nextId }));
        mockDb.getFirstAsync.mockImplementation(async (sql: string, params?: any[]) => {
            if (sql.includes('SELECT * FROM accounts WHERE id = ?') && params?.[0] === 1) {
                return { id: 1, name: 'HDFC Bank', type: 'BANK', balance: 10000, currency: 'INR' };
            }
            if (sql.includes('SELECT * FROM accounts WHERE id = ?') && params?.[0] === 2) {
                return { id: 2, name: 'Cash Wallet', type: 'CASH', balance: 200, currency: 'INR' };
            }
            if (sql.includes("type = 'IOU'") && params?.[0] === 20) {
                return { id: 20, name: 'Neha', type: 'IOU', balance: 0, currency: 'INR' };
            }
            if (sql.includes('SELECT balance FROM accounts WHERE id = ?')) {
                return { balance: 8500 };
            }
            return null;
        });

        const res = await recordOneTimeSplitBill({
            title: 'Cab',
            totalAmount: 1500,
            yourShare: 500,
            sourceAccountId: 1,
            participants: [
                { name: 'Sam', amount: 500, settlement: 'PAID_NOW', receivedAccountId: 2 },
                { name: 'Neha', amount: 500, existingIouAccountId: 20, settlement: 'IOU' },
            ],
        });

        expect(res.paidNowOtherAccountCount).toBe(1);
        expect(res.paidNowSameAccountCount).toBe(0);
        const incomeInserts = mockDb.runAsync.mock.calls.filter(([sql]) => String(sql).includes("'INCOME'"));
        expect(incomeInserts).toHaveLength(0);

        const cashTransfer = mockDb.runAsync.mock.calls.find(
            ([sql, params]) => String(sql).includes("'TRANSFER'") && (params as any[])?.[2] === 2
        );
        expect(cashTransfer).toBeTruthy();
    });

    it('skips self-transfer when Paid Now uses the same source account and documents it in expense notes', async () => {
        mockDb.runAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 301 });
        mockDb.getFirstAsync.mockImplementation(async (sql: string, params?: any[]) => {
            if (sql.includes('SELECT * FROM accounts WHERE id = ?') && params?.[0] === 1) {
                return { id: 1, name: 'HDFC Bank', type: 'BANK', balance: 10000, currency: 'INR' };
            }
            if (sql.includes('SELECT balance FROM accounts WHERE id = ?')) {
                return { balance: 9500 };
            }
            return null;
        });

        const res = await recordOneTimeSplitBill({
            title: 'Lunch',
            totalAmount: 1000,
            yourShare: 500,
            sourceAccountId: 1,
            participants: [
                { name: 'Sam', amount: 500, settlement: 'PAID_NOW', receivedAccountId: 1 },
            ],
        });

        expect(res.expenseTxId).toBe(301);
        expect(res.transferTxIds).toEqual([]);
        expect(res.paidNowSameAccountCount).toBe(1);
        const expCall = mockDb.runAsync.mock.calls.find(([sql]) => String(sql).includes("'EXPENSE'"));
        expect(String((expCall?.[1] as any[])?.[4])).toContain('Sam: ₹500.00 (Paid now → HDFC Bank)');
    });

    it('skips creating an EXPENSE row when yourShare is 0 (paying solely for friends)', async () => {
        let nextId = 400;
        mockDb.runAsync.mockImplementation(async () => ({ changes: 1, lastInsertRowId: ++nextId }));
        mockDb.getFirstAsync.mockImplementation(async (sql: string, params?: any[]) => {
            if (sql.includes('SELECT * FROM accounts WHERE id = ?') && params?.[0] === 1) {
                return { id: 1, name: 'HDFC Bank', type: 'BANK', balance: 5000, currency: 'INR' };
            }
            if (sql.includes("type = 'IOU'") && params?.[0] === 20) {
                return { id: 20, name: 'Sam', type: 'IOU', balance: 0, currency: 'INR' };
            }
            if (sql.includes('SELECT balance FROM accounts WHERE id = ?')) {
                return { balance: 4000 };
            }
            return null;
        });

        const res = await recordOneTimeSplitBill({
            title: 'Concert Tickets',
            totalAmount: 1000,
            yourShare: 0,
            sourceAccountId: 1,
            imageUri: 'file:///tickets.jpg',
            participants: [
                { name: 'Sam', amount: 1000, existingIouAccountId: 20, settlement: 'IOU' },
            ],
        });

        expect(res.expenseTxId).toBeNull();
        expect(res.transferTxIds).toEqual([401]);
        const expCalls = mockDb.runAsync.mock.calls.filter(([sql]) => String(sql).includes("'EXPENSE'"));
        expect(expCalls).toHaveLength(0);
        const trCall = mockDb.runAsync.mock.calls.find(([sql]) => String(sql).includes("'TRANSFER'"));
        expect((trCall?.[1] as any[])?.[6]).toBe('file:///tickets.jpg');
    });

    it('rejects mismatched split totals before touching the database', async () => {
        await expect(
            recordOneTimeSplitBill({
                title: 'Bad Split',
                totalAmount: 1000,
                yourShare: 400,
                sourceAccountId: 1,
                participants: [{ name: 'Sam', amount: 400, settlement: 'IOU' }],
            })
        ).rejects.toThrow('Split shares must add up exactly to the total bill amount.');
        expect(mockDb.execAsync).not.toHaveBeenCalled();
    });
});
