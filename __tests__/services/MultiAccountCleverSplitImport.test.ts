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

jest.mock('../../src/events/ledgerEvents', () => ({
    emitLedgerChange: jest.fn(),
}));

jest.mock('../../src/services/AutoBackupService', () => ({
    triggerAutoBackupAfterTransaction: jest.fn(),
}));

import {
    allocateSlicesAcrossAccounts,
    normalizeAllocations,
    validateAllocations,
} from '../../src/utils/accountAllocations';
import {
    syncGroupBalanceToLocalIou,
    syncMultipleGroupBalancesToLocalIou,
} from '../../src/database/services';
import { closeLocalGroupAndExportToApp } from '../../src/services/LocalSplitService';

describe('accountAllocations helpers', () => {
    it('normalizes duplicate account IDs and drops zero/invalid entries', () => {
        expect(
            normalizeAllocations(1000, [
                { accountId: 10, amount: 400 },
                { accountId: 11, amount: 0 },
                { accountId: 10, amount: 600 },
            ])
        ).toEqual([{ accountId: 10, amount: 1000 }]);
    });

    it('validates exact minor-unit sums and reports remaining/overage clearly', () => {
        expect(validateAllocations(1600, [{ accountId: 10, amount: 1000 }, { accountId: 11, amount: 600 }])).toEqual({
            valid: true,
            totalAllocated: 1600,
            remaining: 0,
        });
        expect(validateAllocations(1600, [{ accountId: 10, amount: 1000 }]).valid).toBe(false);
        expect(validateAllocations(1600, [{ accountId: 10, amount: 1000 }]).remaining).toBe(600);
        expect(validateAllocations(1600, [{ accountId: 10, amount: 1700 }]).remaining).toBe(-100);
    });

    it('distributes ordered slices across multiple accounts with exact integer math', () => {
        const map = allocateSlicesAcrossAccounts(
            [
                { key: 'expense', amount: 800 },
                { key: 'iou:Sam', amount: 500 },
                { key: 'iou:Neha', amount: 300 },
            ],
            [
                { accountId: 10, amount: 1000 },
                { accountId: 11, amount: 600 },
            ]
        );
        expect(map.get('expense')).toEqual([{ accountId: 10, amount: 800 }]);
        expect(map.get('iou:Sam')).toEqual([
            { accountId: 10, amount: 200 },
            { accountId: 11, amount: 300 },
        ]);
        expect(map.get('iou:Neha')).toEqual([{ accountId: 11, amount: 300 }]);
    });
});

describe('syncGroupBalanceToLocalIou multi-source account splits', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockDb.runAsync.mockResolvedValue({ lastInsertRowId: 901 });
        mockDb.getFirstAsync.mockResolvedValue({ name: 'Account', balance: 1000 });
    });

    it('creates separate bank-funded TRANSFER slices when splitting one debt across multiple accounts', async () => {
        mockDb.getAllAsync
            // existing IOU account
            .mockResolvedValueOnce([{ id: 30, name: 'Sam', type: 'IOU', balance: 0 }])
            // existing synced txs
            .mockResolvedValueOnce([]);
        mockDb.runAsync
            .mockResolvedValueOnce({}) // UPDATE IOU balance
            .mockResolvedValueOnce({}) // activity log IOU
            .mockResolvedValueOnce({}) // deduct HDFC
            .mockResolvedValueOnce({}) // activity log HDFC
            .mockResolvedValueOnce({ lastInsertRowId: 701 }) // INSERT tx 1
            .mockResolvedValueOnce({}) // deduct Cash
            .mockResolvedValueOnce({}) // activity log Cash
            .mockResolvedValueOnce({ lastInsertRowId: 702 }); // INSERT tx 2

        const res = await syncGroupBalanceToLocalIou(
            'Sam',
            1600,
            'THEY_OWE_YOU',
            'Goa Trip',
            null,
            [
                { accountId: 10, amount: 1000 },
                { accountId: 11, amount: 600 },
            ]
        );

        expect(res.newBalance).toBe(1600);
        expect(res.transactionIds).toEqual([701, 702]);
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance - ? WHERE id = ?;',
            [1000, 10]
        );
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance - ? WHERE id = ?;',
            [600, 11]
        );
        const inserts = mockDb.runAsync.mock.calls.filter(([sql]) =>
            String(sql).includes('INSERT INTO transactions')
        );
        expect(inserts).toHaveLength(2);
        expect(inserts[0][1]).toEqual([
            1000, 10, 30, 'Sam owes you', 'Synced from Group: Goa Trip [Account Split]', expect.any(String),
        ]);
        expect(inserts[1][1]).toEqual([
            600, 11, 30, 'Sam owes you', 'Synced from Group: Goa Trip [Account Split]', expect.any(String),
        ]);
    });

    it('is idempotent when re-synced with identical split slices in any order', async () => {
        mockDb.getAllAsync
            .mockResolvedValueOnce([{ id: 30, name: 'Sam', type: 'IOU', balance: 1600 }])
            .mockResolvedValueOnce([
                {
                    id: 701,
                    type: 'TRANSFER',
                    account_id: 10,
                    to_account_id: 30,
                    amount: 1000,
                    affects_balance: 1,
                    notes: 'Synced from Group: Goa Trip [Account Split]',
                },
                {
                    id: 702,
                    type: 'TRANSFER',
                    account_id: 11,
                    to_account_id: 30,
                    amount: 600,
                    affects_balance: 1,
                    notes: 'Synced from Group: Goa Trip [Account Split]',
                },
            ]);

        const res = await syncGroupBalanceToLocalIou(
            'Sam',
            1600,
            'THEY_OWE_YOU',
            'Goa Trip',
            null,
            [
                { accountId: 11, amount: 600 },
                { accountId: 10, amount: 1000 },
            ]
        );

        expect(res.amountAdded).toBe(0);
        expect(mockDb.runAsync).not.toHaveBeenCalled();
    });

    it('refunds both split slices and preserves IOU balance when switching back to a single source account', async () => {
        mockDb.getAllAsync
            .mockResolvedValueOnce([{ id: 30, name: 'Sam', type: 'IOU', balance: 1600 }])
            .mockResolvedValueOnce([
                {
                    id: 701,
                    type: 'TRANSFER',
                    account_id: 10,
                    to_account_id: 30,
                    amount: 1000,
                    affects_balance: 1,
                    notes: 'Synced from Group: Goa Trip [Account Split]',
                },
                {
                    id: 702,
                    type: 'TRANSFER',
                    account_id: 11,
                    to_account_id: 30,
                    amount: 600,
                    affects_balance: 1,
                    notes: 'Synced from Group: Goa Trip [Account Split]',
                },
            ]);

        const res = await syncGroupBalanceToLocalIou('Sam', 1600, 'THEY_OWE_YOU', 'Goa Trip', 12);

        expect(res.newBalance).toBe(1600);
        // Refund slice 2 (Cash 11), refund slice 1 (HDFC 10), deduct new account (12)
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance + ? WHERE id = ?;',
            [600, 11]
        );
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance + ? WHERE id = ?;',
            [1000, 10]
        );
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance - ? WHERE id = ?;',
            [1600, 12]
        );
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'DELETE FROM transactions WHERE id = ?;',
            [702]
        );
    });

    it('supports per-person different source accounts and splits inside syncMultipleGroupBalancesToLocalIou', async () => {
        mockDb.getAllAsync
            .mockResolvedValueOnce([{ id: 30, name: 'Sam', type: 'IOU', balance: 0 }])
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce([{ id: 31, name: 'Neha', type: 'IOU', balance: 0 }])
            .mockResolvedValueOnce([]);

        const results = await syncMultipleGroupBalancesToLocalIou(
            [
                { personName: 'Sam', amount: 500, direction: 'THEY_OWE_YOU', sourceAccountId: 10 },
                {
                    personName: 'Neha',
                    amount: 300,
                    direction: 'THEY_OWE_YOU',
                    sourceAllocations: [
                        { accountId: 10, amount: 100 },
                        { accountId: 11, amount: 200 },
                    ],
                },
            ],
            'Trip'
        );

        expect(results).toHaveLength(2);
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance - ? WHERE id = ?;',
            [500, 10]
        );
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance - ? WHERE id = ?;',
            [100, 10]
        );
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance - ? WHERE id = ?;',
            [200, 11]
        );
    });
});

describe('closeLocalGroupAndExportToApp multi-account allocation', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockDb.withTransactionAsync.mockImplementation(async (cb: () => Promise<void>) => cb());
    });

    it('splits ₹1,600 close outflow as ₹1,000 from HDFC Bank and ₹600 from Cash Wallet across expense + IOU transfer', async () => {
        mockDb.getFirstAsync.mockImplementation(async (sql: string, params?: any[]) => {
            if (sql.includes('FROM local_split_groups')) return { id: 8, name: 'Goa', is_closed: 0 };
            if (sql.includes('as total_share')) return { total_share: 800 };
            if (sql.includes('as imported_share')) return { imported_share: 0 };
            if (sql.includes('FROM accounts WHERE id = ?')) {
                if (params?.[0] === 10) return { name: 'HDFC Bank', balance: 4000 };
                if (params?.[0] === 11) return { name: 'Cash Wallet', balance: 1500 };
                return { name: 'Account', balance: 0 };
            }
            return null;
        });
        mockDb.getAllAsync.mockImplementation(async (sql: string) => {
            if (sql.includes('FROM local_split_members')) {
                return [
                    { id: 1, group_id: 8, name: 'You', is_you: 1 },
                    { id: 2, group_id: 8, name: 'Sam', is_you: 0 },
                ];
            }
            if (sql.includes('FROM local_split_expenses')) {
                return [
                    { id: 1, paid_by_member_id: 1, amount: 1000, linked_transaction_id: null },
                    { id: 2, paid_by_member_id: 1, amount: 600, linked_transaction_id: null },
                ];
            }
            if (sql.includes('FROM local_split_expense_splits')) {
                return [
                    { member_id: 1, owed_amount: 800 },
                    { member_id: 2, owed_amount: 800 },
                ];
            }
            if (sql.includes('FROM local_split_settlements')) return [];
            if (sql.includes("type = 'IOU'")) return [{ id: 30, name: 'Sam', type: 'IOU', balance: 0 }];
            if (sql.includes('Synced from Group')) return [];
            return [];
        });
        mockDb.runAsync.mockResolvedValue({ lastInsertRowId: 801 });

        const res = await closeLocalGroupAndExportToApp({
            groupId: 8,
            recordExpense: true,
            accountAllocations: [
                { accountId: 10, amount: 1000 },
                { accountId: 11, amount: 600 },
            ],
            categoryId: 3,
            importUnsettledIous: true,
        });

        expect(res.finalShare).toBe(1600);
        expect(res.accountName).toBe('HDFC Bank, Cash Wallet');

        // Personal share ₹800 deducted from HDFC (10)
        // Remaining ₹200 HDFC + ₹600 Cash transferred to Sam IOU (30)
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance + ? WHERE id = ?',
            [-800, 10]
        );
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance - ? WHERE id = ?;',
            [200, 10]
        );
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance - ? WHERE id = ?;',
            [600, 11]
        );
    });
});
