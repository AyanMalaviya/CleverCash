const mockDb = {
    execAsync: jest.fn(async (_sql: string): Promise<void> => {}),
    runAsync: jest.fn(async (_sql: string, ..._params: any[]): Promise<any> => ({ changes: 0, lastInsertRowId: 1 })),
    getFirstAsync: jest.fn(async (_sql: string, ..._params: any[]): Promise<any> => null),
    getAllAsync: jest.fn(async (_sql: string, ..._params: any[]): Promise<any[]> => []),
    withTransactionAsync: jest.fn(async (cb: () => Promise<void>) => cb()),
    closeAsync: jest.fn(async () => {}),
};

jest.mock('expo-sqlite', () => ({
    defaultDatabaseDirectory: 'file:///mock-docs/SQLite/',
    openDatabaseAsync: jest.fn(async () => mockDb),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { initializeDatabase, resetDatabaseConnection } from '../../src/database/db';
import { factoryResetDatabase, processScheduledPayments } from '../../src/database/services';
import { subscribeLedgerChange } from '../../src/events/ledgerEvents';

describe('database schema self-heal & factory reset lifecycle', () => {
    beforeEach(async () => {
        jest.clearAllMocks();
        await AsyncStorage.clear();
        await resetDatabaseConnection();
    });

    it('rebuilds missing core tables on initializeDatabase even if user_version is already 2', async () => {
        // Simulate corrupted/wiped DB where user_version is 2 but scheduled_payments and recycle_bin are missing
        mockDb.getFirstAsync.mockResolvedValue({ user_version: 2 });
        mockDb.getAllAsync.mockImplementation(async (sql: string) => {
            if (sql.includes("sqlite_master")) {
                return [{ name: 'accounts' }, { name: 'transactions' }];
            }
            return [];
        });

        await initializeDatabase();

        const executedSql = mockDb.execAsync.mock.calls.map((c) => String(c[0])).join('\n');
        expect(executedSql).toContain('PRAGMA temp_store = MEMORY;');
        expect(executedSql).toContain('PRAGMA cache_size = -4000;');
        expect(executedSql).toContain('CREATE TABLE IF NOT EXISTS scheduled_payments');
        expect(executedSql).toContain('CREATE TABLE IF NOT EXISTS recycle_bin');
        expect(executedSql).toContain('CREATE INDEX IF NOT EXISTS idx_scheduled_payments_active_due');
        expect(executedSql).toContain('CREATE INDEX IF NOT EXISTS idx_local_split_expenses_group_date');
        expect(executedSql).toContain('PRAGMA user_version = 1;');
        expect(executedSql).toContain('PRAGMA user_version = 2;');
        expect(executedSql).toContain('PRAGMA user_version = 5;');
    });

    it('factoryResetDatabase drops all tables, resets user_version, reinitializes schema, and emits all', async () => {
        await AsyncStorage.setItem('@account_order', '[1,2]');
        await AsyncStorage.setItem('@cloud_split_tx_links_v1', '{"expense:g1:e1":{"txId":1}}');
        await AsyncStorage.setItem('@local_split_extra_tx_links_v1', '{"5":[91,92]}');
        const allListener = jest.fn();
        const unsub = subscribeLedgerChange('transactions', allListener);

        mockDb.getFirstAsync.mockResolvedValue({ user_version: 0 });
        mockDb.getAllAsync.mockResolvedValue([]);

        try {
            await factoryResetDatabase();

            const executedSql = mockDb.execAsync.mock.calls.map((c) => String(c[0])).join('\n');
            expect(executedSql).toContain('DROP TABLE IF EXISTS scheduled_payments;');
            expect(executedSql).toContain('DROP TABLE IF EXISTS recycle_bin;');
            expect(executedSql).toContain('DROP TABLE IF EXISTS local_split_groups;');
            expect(executedSql).toContain('PRAGMA user_version = 0;');
            expect(executedSql).toContain('CREATE TABLE IF NOT EXISTS scheduled_payments');
            expect(await AsyncStorage.getItem('@account_order')).toBeNull();
            expect(await AsyncStorage.getItem('@cloud_split_tx_links_v1')).toBeNull();
            expect(await AsyncStorage.getItem('@local_split_extra_tx_links_v1')).toBeNull();
            expect(allListener).toHaveBeenCalledWith(['all']);
        } finally {
            unsub();
        }
    });

    it('processScheduledPayments does not throw when DB queries reject transiently', async () => {
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        mockDb.getAllAsync.mockRejectedValueOnce(new Error('no such table: scheduled_payments'));

        await expect(processScheduledPayments()).resolves.toBeUndefined();
        expect(warnSpy).toHaveBeenCalled();
        warnSpy.mockRestore();
    });
});
