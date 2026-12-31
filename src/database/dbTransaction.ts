// src/database/dbTransaction.ts
import type * as SQLite from 'expo-sqlite';
import { openDatabase } from './db';

let dbWriteQueue: Promise<void> = Promise.resolve();

/**
 * Serializes async SQLite write blocks across the app on a single JS promise chain.
 * Prevents concurrent writes from interleaving across `await` boundaries on the
 * shared SQLite connection handle.
 */
export const runWithDbWriteLock = <T>(task: () => Promise<T>): Promise<T> => {
    const next = dbWriteQueue.then(task, task);
    dbWriteQueue = next.then(
        () => undefined,
        () => undefined
    );
    return next;
};

/**
 * Acquires the app-wide DB write lock, opens the shared database, begins a SQLite
 * transaction, runs `task`, and commits cleanly — or rolls back safely without masking
 * the original error.
 */
export const runSerializedDbTransaction = <T>(
    task: (db: SQLite.SQLiteDatabase) => Promise<T>
): Promise<T> => {
    return runWithDbWriteLock(async () => {
        const db = await openDatabase();
        await db.execAsync('BEGIN TRANSACTION;');
        try {
            const result = await task(db);
            await db.execAsync('COMMIT;');
            return result;
        } catch (error) {
            await db.execAsync('ROLLBACK;').catch(() => {});
            throw error;
        }
    });
};
