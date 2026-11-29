// src/services/ActivityLogService.ts
import type * as SQLite from 'expo-sqlite';
import { openDatabase } from '../database/db';
import { ActivityCategory, ActivityLog } from '../types/database';
import { emitLedgerChange } from '../events/ledgerEvents';
import { parseTxDate, round2 } from '../utils/balanceTimeline';

export interface ActivityLogInput {
    category: ActivityCategory;
    action: string;
    title: string;
    details?: string | null;
    accountId?: number | null;
    accountName?: string | null;
    previousValue?: string | null;
    newValue?: string | null;
    delta?: number | null;
    source?: string | null;
    createdAt?: string;
}

/**
 * Writes an activity log entry using an existing DB handle (safe inside BEGIN TRANSACTION blocks).
 * Never throws so primary database operations are never blocked by audit logging.
 */
export const insertActivityLogWithDb = async (
    db: SQLite.SQLiteDatabase,
    entry: ActivityLogInput
): Promise<void> => {
    try {
        const cleanDelta = entry.delta !== undefined && entry.delta !== null && !isNaN(entry.delta)
            ? round2(entry.delta)
            : null;
        await db.runAsync(
            `INSERT INTO activity_logs
                (category, action, title, details, account_id, account_name, previous_value, new_value, delta, source, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                entry.category,
                entry.action,
                entry.title,
                entry.details ?? null,
                entry.accountId ?? null,
                entry.accountName ?? null,
                entry.previousValue ?? null,
                entry.newValue ?? null,
                cleanDelta,
                entry.source ?? null,
                entry.createdAt || new Date().toISOString(),
            ]
        );
        emitLedgerChange('activity');
    } catch (err) {
        console.warn('[ActivityLog] Insert skipped cleanly:', err);
    }
};

/**
 * Logs an activity event asynchronously using the default SQLite connection.
 */
export const logActivity = async (entry: ActivityLogInput): Promise<void> => {
    try {
        const db = await openDatabase();
        await insertActivityLogWithDb(db, entry);
    } catch (err) {
        console.warn('[ActivityLog] logActivity warning:', err);
    }
};

/**
 * Fetches activity logs sorted newest-first using parsed timestamps.
 */
export const getActivityLogs = async (options?: {
    category?: ActivityCategory | 'ALL';
    accountId?: number;
    limit?: number;
}): Promise<ActivityLog[]> => {
    try {
        const db = await openDatabase();
        const clauses: string[] = [];
        const params: (string | number)[] = [];

        if (options?.category && options.category !== 'ALL') {
            clauses.push('category = ?');
            params.push(options.category);
        }
        if (options?.accountId !== undefined && options?.accountId !== null) {
            clauses.push('account_id = ?');
            params.push(options.accountId);
        }

        const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
        const limitSql = options?.limit ? `LIMIT ${Math.max(1, Math.min(2000, Math.round(options.limit)))}` : 'LIMIT 500';

        const rows = await db.getAllAsync<ActivityLog>(
            `SELECT * FROM activity_logs ${whereSql} ORDER BY created_at DESC, id DESC ${limitSql}`,
            params
        );

        return rows
            .map((row) => ({ row, ms: parseTxDate(row.created_at).getTime() }))
            .sort((a, b) => (b.ms - a.ms) || ((b.row.id || 0) - (a.row.id || 0)))
            .map((item) => item.row);
    } catch (err) {
        console.warn('[ActivityLog] Fetch failed cleanly:', err);
        return [];
    }
};

export interface ClearActivityOptions {
    olderThanDays?: number;
    categories?: ActivityCategory[];
    accountId?: number;
}

/**
 * Clears activity logs (all entries, filtered entries, or those older than `olderThanDays`).
 * Does NOT affect accounts, transactions, or balances.
 */
export const clearActivityLogs = async (options?: number | ClearActivityOptions): Promise<number> => {
    try {
        const db = await openDatabase();
        const opts: ClearActivityOptions = typeof options === 'number' ? { olderThanDays: options } : (options || {});

        const clauses: string[] = [];
        const params: (string | number)[] = [];

        if (opts.categories && opts.categories.length > 0) {
            const ph = opts.categories.map(() => '?').join(',');
            clauses.push(`category IN (${ph})`);
            params.push(...opts.categories);
        }
        if (opts.accountId !== undefined && opts.accountId !== null) {
            clauses.push('account_id = ?');
            params.push(opts.accountId);
        }

        const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

        if (opts.olderThanDays && opts.olderThanDays > 0) {
            const cutoffMs = Date.now() - opts.olderThanDays * 24 * 60 * 60 * 1000;
            const rows = await db.getAllAsync<{ id: number; created_at: string }>(
                `SELECT id, created_at FROM activity_logs ${whereSql}`,
                params
            );
            const idsToDelete = rows
                .filter((r) => parseTxDate(r.created_at).getTime() <= cutoffMs)
                .map((r) => r.id);
            if (idsToDelete.length === 0) return 0;
            const placeholders = idsToDelete.map(() => '?').join(',');
            const res = await db.runAsync(`DELETE FROM activity_logs WHERE id IN (${placeholders})`, idsToDelete);
            if (res.changes > 0) emitLedgerChange('activity');
            return res.changes;
        }

        const res = await db.runAsync(`DELETE FROM activity_logs ${whereSql}`, params);
        if (res.changes > 0) emitLedgerChange('activity');
        return res.changes;
    } catch (err) {
        console.warn('[ActivityLog] Clear failed:', err);
        return 0;
    }
};
