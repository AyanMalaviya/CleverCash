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

import {
    addIouTransaction,
    restoreRecycleBinItem,
    syncGroupBalanceToLocalIou,
    updateIouTransaction,
} from '../../src/database/services';
import { subscribeLedgerChange } from '../../src/events/ledgerEvents';

describe('database IOU & recycle bin balance sync fixes', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockDb.runAsync.mockResolvedValue({ changes: 1, lastInsertRowId: 501 });
        mockDb.getFirstAsync.mockResolvedValue(null);
        mockDb.getAllAsync.mockResolvedValue([]);
    });

    it('emits transactions and accounts change events on both I_PAID and THEY_PAID in addIouTransaction', async () => {
        const listener = jest.fn();
        const unsub = subscribeLedgerChange('accounts', listener);
        try {
            await addIouTransaction(300, 'I_PAID', 20, 10, 'Dinner loan');
            await addIouTransaction(150, 'THEY_PAID', 20, null, 'Coffee debt');

            expect(listener).toHaveBeenCalledTimes(2);
            expect(listener).toHaveBeenNthCalledWith(1, ['transactions', 'accounts']);
            expect(listener).toHaveBeenNthCalledWith(2, ['transactions', 'accounts']);
        } finally {
            unsub();
        }
    });

    it('does not reverse old transaction balance when updateIouTransaction updates a balance-neutral row and sets affects_balance = 1', async () => {
        mockDb.getFirstAsync.mockResolvedValueOnce({
            id: 77,
            amount: 500,
            type: 'TRANSFER',
            account_id: 10,
            to_account_id: 20,
            affects_balance: 0,
            image_uri: null,
        });

        await updateIouTransaction(77, 600, 'I_PAID', 20, 10, 'Updated loan');

        const accountUpdates = mockDb.runAsync.mock.calls.filter(([sql]) =>
            String(sql).includes('UPDATE accounts SET balance')
        );
        // Should only apply the new transfer (-600 source, +600 IOU), NOT reverse the old neutral +500/-500
        expect(accountUpdates).toEqual([
            ['UPDATE accounts SET balance = balance - ? WHERE id = ?', [600, 10]],
            ['UPDATE accounts SET balance = balance + ? WHERE id = ?', [600, 20]],
        ]);
        const txUpdateSql = mockDb.runAsync.mock.calls.find(([sql]) =>
            String(sql).includes('UPDATE transactions SET')
        );
        expect(String(txUpdateSql?.[0])).toContain('affects_balance = 1');
    });

    it('emits transactions and accounts change events when restoreRecycleBinItem commits', async () => {
        mockDb.getFirstAsync
            .mockResolvedValueOnce({
                id: 9,
                payload: JSON.stringify({
                    id: 55,
                    amount: 250,
                    type: 'EXPENSE',
                    account_id: 10,
                    title: 'Restored lunch',
                    affects_balance: 1,
                }),
            })
            .mockResolvedValueOnce({ id: 10 });

        const listener = jest.fn();
        const unsub = subscribeLedgerChange('accounts', listener);
        try {
            const ok = await restoreRecycleBinItem(9);
            expect(ok).toBe(true);
            expect(listener).toHaveBeenCalledWith(['transactions', 'accounts']);
        } finally {
            unsub();
        }
    });

    it('syncGroupBalanceToLocalIou refunds bank source accounts on duplicate transfers and sets affects_balance = 1', async () => {
        mockDb.getAllAsync
            // existing IOU account
            .mockResolvedValueOnce([{ id: 20, name: 'Sam', type: 'IOU', balance: 500 }])
            // existing synced transactions: primary is neutral (affects_balance = 0), duplicate is bank-funded transfer
            .mockResolvedValueOnce([
                {
                    id: 1,
                    amount: 500,
                    type: 'TRANSFER',
                    account_id: 10,
                    to_account_id: 20,
                    affects_balance: 0,
                    notes: 'Synced from Group: Goa',
                },
                {
                    id: 2,
                    amount: 500,
                    type: 'TRANSFER',
                    account_id: 10,
                    to_account_id: 20,
                    affects_balance: 1,
                    notes: 'Synced from Group: Goa',
                },
            ]);

        await syncGroupBalanceToLocalIou('Sam', 500, 'THEY_OWE_YOU', 'Goa', 10);

        const accountUpdates = mockDb.runAsync.mock.calls.filter(([sql]) =>
            String(sql).includes('UPDATE accounts SET balance')
        );
        // 1. Refund duplicate row's bank source (+500 to account 10)
        // 2. Do NOT reverse primary row's bank source because primaryTx.affects_balance === 0
        // 3. Deduct new primary transfer from source account 10 (-500)
        // 4. Update IOU account 20 to 500 - 0 + 500 = 1000
        expect(accountUpdates).toEqual([
            ['UPDATE accounts SET balance = balance + ? WHERE id = ?;', [500, 10]],
            ['UPDATE accounts SET balance = balance - ? WHERE id = ?;', [500, 10]],
            ['UPDATE accounts SET balance = ? WHERE id = ?;', [1000, 20]],
        ]);
        const primaryTxUpdate = mockDb.runAsync.mock.calls.find(([sql]) =>
            String(sql).includes('UPDATE transactions')
        );
        expect(String(primaryTxUpdate?.[0])).toContain('affects_balance = 1');
    });
});
