const mockDb = {
    execAsync: jest.fn(async (_sql: string): Promise<void> => {}),
    runAsync: jest.fn(async (_sql: string, ..._params: any[]): Promise<any> => ({ changes: 1, lastInsertRowId: 901 })),
    getFirstAsync: jest.fn(async (_sql: string, ..._params: any[]): Promise<any> => null),
    getAllAsync: jest.fn(async (_sql: string, ..._params: any[]): Promise<any[]> => []),
    withTransactionAsync: jest.fn(async (cb: () => Promise<void>) => cb()),
    closeAsync: jest.fn(async () => {}),
};

jest.mock('expo-sqlite', () => ({
    defaultDatabaseDirectory: 'file:///mock-docs/SQLite/',
    openDatabaseAsync: jest.fn(async () => mockDb),
}));

jest.mock('../../src/services/AutoBackupService', () => ({
    triggerAutoBackupAfterTransaction: jest.fn(),
}));

jest.mock('../../src/services/BudgetAlertService', () => ({
    checkAndNotifyBudgetCrossing: jest.fn(async () => {}),
}));

import {
    syncGroupBalanceToLocalIou,
    syncMultipleGroupBalancesToLocalIou,
} from '../../src/database/services';

describe('syncGroupBalanceToLocalIou duplicate prevention & exact group sync matching', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockDb.runAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 901 });
        mockDb.getFirstAsync.mockResolvedValue(null);
        mockDb.getAllAsync.mockResolvedValue([]);
    });

    it('reuses explicit targetIouAccountId without inserting a duplicate IOU account', async () => {
        mockDb.getFirstAsync.mockImplementation(async (sql: string, params?: any[]) => {
            if (sql.includes("id = ? AND type = 'IOU'") && params?.[0] === 55) {
                return { id: 55, name: 'Sam Patel', type: 'IOU', balance: 200 };
            }
            return null;
        });
        mockDb.getAllAsync.mockResolvedValueOnce([]); // no prior sync tx for Goa

        const res = await syncGroupBalanceToLocalIou(
            'Sam',
            500,
            'THEY_OWE_YOU',
            'Goa',
            10,
            null,
            55
        );

        expect(res.accountId).toBe(55);
        expect(res.accountName).toBe('Sam Patel');
        expect(res.newBalance).toBe(700);
        const insertedAccounts = mockDb.runAsync.mock.calls.filter(([sql]) =>
            String(sql).includes('INSERT INTO accounts')
        );
        expect(insertedAccounts).toHaveLength(0);
    });

    it('falls back to normalized / stripped (IOU) matching before creating a new account', async () => {
        mockDb.getAllAsync
            .mockResolvedValueOnce([]) // exact LOWER(name) miss
            .mockResolvedValueOnce([{ id: 33, name: 'Neha (IOU)', type: 'IOU', balance: 100 }]) // all IOUs
            .mockResolvedValueOnce([]); // no prior sync tx

        const res = await syncGroupBalanceToLocalIou('neha', 300, 'YOU_OWE_THEM', 'Dinner');

        expect(res.accountId).toBe(33);
        expect(res.accountName).toBe('Neha (IOU)');
        expect(res.newBalance).toBe(-200);
        const insertedAccounts = mockDb.runAsync.mock.calls.filter(([sql]) =>
            String(sql).includes('INSERT INTO accounts')
        );
        expect(insertedAccounts).toHaveLength(0);
    });

    it('ignores substring collisions like "Goa Trip" when syncing group "Goa"', async () => {
        mockDb.getAllAsync
            .mockResolvedValueOnce([{ id: 20, name: 'Sam', type: 'IOU', balance: 800 }])
            .mockResolvedValueOnce([
                {
                    id: 77,
                    amount: 800,
                    type: 'TRANSFER',
                    account_id: 10,
                    to_account_id: 20,
                    affects_balance: 1,
                    notes: 'Synced from Group: Goa Trip',
                },
            ]);

        const res = await syncGroupBalanceToLocalIou('Sam', 400, 'THEY_OWE_YOU', 'Goa', 10);

        expect(res.newBalance).toBe(1200);
        // Should INSERT a new sync tx for "Goa", NOT overwrite id 77 belonging to "Goa Trip"
        const updateTxCalls = mockDb.runAsync.mock.calls.filter(([sql]) =>
            String(sql).includes('UPDATE transactions')
        );
        expect(updateTxCalls).toHaveLength(0);
        const insertTxCalls = mockDb.runAsync.mock.calls.filter(([sql]) =>
            String(sql).includes('INSERT INTO transactions')
        );
        expect(insertTxCalls).toHaveLength(1);
        expect(String((insertTxCalls[0][1] as any[])?.[4])).toBe('Synced from Group: Goa');
    });

    it('syncMultipleGroupBalancesToLocalIou forwards per-item groupName and targetIouAccountId', async () => {
        mockDb.getFirstAsync.mockImplementation(async (sql: string, params?: any[]) => {
            if (sql.includes("id = ? AND type = 'IOU'") && params?.[0] === 44) {
                return { id: 44, name: 'Amit Sharma', type: 'IOU', balance: 0 };
            }
            return null;
        });
        mockDb.getAllAsync.mockResolvedValue([]);

        const results = await syncMultipleGroupBalancesToLocalIou(
            [
                {
                    personName: 'Amit',
                    amount: 250,
                    direction: 'THEY_OWE_YOU',
                    groupName: 'Weekend Trek',
                    targetIouAccountId: 44,
                },
            ],
            'Multiple Groups',
            10
        );

        expect(results[0].accountId).toBe(44);
        const insertTx = mockDb.runAsync.mock.calls.find(([sql]) =>
            String(sql).includes('INSERT INTO transactions')
        );
        expect(String((insertTx?.[1] as any[])?.[4])).toBe('Synced from Group: Weekend Trek');
    });
});
