// src/services/ActivityLogService.ts
import type * as SQLite from 'expo-sqlite';
import { openDatabase } from '../database/db';
import { runWithDbWriteLock } from '../database/dbTransaction';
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
    isRead?: boolean;
    isDismissed?: boolean;
    metadata?: Record<string, unknown> | string | null;
    dedupeKey?: string;
    createdAt?: string;
}

export const parseActivityMetadata = (raw?: string | null): Record<string, any> | null => {
    if (!raw || typeof raw !== 'string') return null;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
};

const serializeMetadata = (
    metadata?: Record<string, unknown> | string | null,
    dedupeKey?: string
): string | null => {
    if (!metadata && !dedupeKey) return null;
    let obj: Record<string, unknown> = {};
    if (typeof metadata === 'string') {
        try {
            const parsed = JSON.parse(metadata);
            if (parsed && typeof parsed === 'object') obj = { ...parsed };
        } catch {
            return metadata;
        }
    } else if (metadata && typeof metadata === 'object') {
        obj = { ...metadata };
    }
    if (dedupeKey) {
        obj.dedupeKey = dedupeKey;
    }
    return JSON.stringify(obj);
};

/**
 * Writes an activity log entry using an existing DB handle (safe inside BEGIN TRANSACTION blocks).
 * Never throws so primary database operations are never blocked by audit logging.
 */
export const insertActivityLogWithDb = async (
    db: SQLite.SQLiteDatabase,
    entry: ActivityLogInput
): Promise<void> => {
    try {
        const serializedMetadata = serializeMetadata(entry.metadata, entry.dedupeKey);

        if (entry.dedupeKey) {
            const pattern = `%"dedupeKey":"${entry.dedupeKey.replace(/[%_]/g, '')}"%`;
            const existing = await db.getFirstAsync<{ id: number }>(
                `SELECT id FROM activity_logs
                 WHERE category = ? AND COALESCE(is_dismissed, 0) = 0 AND metadata LIKE ?
                 LIMIT 1`,
                [entry.category, pattern]
            );
            if (existing) {
                return;
            }
        }

        const cleanDelta = entry.delta !== undefined && entry.delta !== null && !isNaN(entry.delta)
            ? round2(entry.delta)
            : null;
        const isReadInt = entry.isRead === undefined ? 1 : (entry.isRead ? 1 : 0);
        const isDismissedInt = entry.isDismissed ? 1 : 0;

        await db.runAsync(
            `INSERT INTO activity_logs
                (category, action, title, details, account_id, account_name, previous_value, new_value, delta, source, is_read, is_dismissed, metadata, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
                isReadInt,
                isDismissedInt,
                serializedMetadata,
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
        await runWithDbWriteLock(async () => {
            const db = await openDatabase();
            await insertActivityLogWithDb(db, entry);
        });
    } catch (err) {
        console.warn('[ActivityLog] logActivity warning:', err);
    }
};

/**
 * Logs an unread actionable Notification entry into Activity so it shows in the
 * Notifications tab with a red unread badge and contextual action/clear buttons.
 */
export const logNotificationAlert = async (
    entry: Omit<ActivityLogInput, 'category'>
): Promise<void> => {
    await logActivity({
        ...entry,
        category: 'NOTIFICATION',
        isRead: entry.isRead ?? false,
    });
};

/**
 * Fetches activity logs sorted newest-first using parsed timestamps.
 */
export const getActivityLogs = async (options?: {
    category?: ActivityCategory | 'ALL';
    excludeCategories?: ActivityCategory[];
    includeDismissed?: boolean;
    accountId?: number;
    limit?: number;
}): Promise<ActivityLog[]> => {
    try {
        const db = await openDatabase();
        const clauses: string[] = [];
        const params: (string | number)[] = [];

        if (!options?.includeDismissed) {
            clauses.push('COALESCE(is_dismissed, 0) = 0');
        }
        if (options?.category && options.category !== 'ALL') {
            clauses.push('category = ?');
            params.push(options.category);
        }
        if (options?.excludeCategories && options.excludeCategories.length > 0) {
            const ph = options.excludeCategories.map(() => '?').join(',');
            clauses.push(`category NOT IN (${ph})`);
            params.push(...options.excludeCategories);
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

export const getUnreadNotificationCount = async (): Promise<number> => {
    try {
        const db = await openDatabase();
        const row = await db.getFirstAsync<{ cnt: number }>(
            `SELECT COUNT(*) as cnt
             FROM activity_logs
             WHERE category = 'NOTIFICATION'
               AND COALESCE(is_dismissed, 0) = 0
               AND COALESCE(is_read, 0) = 0`
        );
        return Number(row?.cnt || 0);
    } catch (err) {
        console.warn('[ActivityLog] getUnreadNotificationCount warning:', err);
        return 0;
    }
};

export const markNotificationRead = async (id: number): Promise<void> => {
    try {
        const db = await openDatabase();
        const res = await db.runAsync(
            `UPDATE activity_logs SET is_read = 1 WHERE id = ?`,
            [id]
        );
        if (res.changes > 0) emitLedgerChange('activity');
    } catch (err) {
        console.warn('[ActivityLog] markNotificationRead warning:', err);
    }
};

export const markAllNotificationsRead = async (): Promise<number> => {
    try {
        const db = await openDatabase();
        const res = await db.runAsync(
            `UPDATE activity_logs
             SET is_read = 1
             WHERE category = 'NOTIFICATION'
               AND COALESCE(is_dismissed, 0) = 0
               AND COALESCE(is_read, 0) = 0`
        );
        if (res.changes > 0) emitLedgerChange('activity');
        return res.changes;
    } catch (err) {
        console.warn('[ActivityLog] markAllNotificationsRead warning:', err);
        return 0;
    }
};

export const dismissNotification = async (id: number): Promise<void> => {
    try {
        const db = await openDatabase();
        const res = await db.runAsync(`DELETE FROM activity_logs WHERE id = ?`, [id]);
        if (res.changes > 0) emitLedgerChange('activity');
    } catch (err) {
        console.warn('[ActivityLog] dismissNotification warning:', err);
    }
};

export const resolveNotificationAction = async (
    id: number,
    resolvedAction: string,
    markRead: boolean = true
): Promise<void> => {
    try {
        const db = await openDatabase();
        const row = await db.getFirstAsync<{ metadata: string | null }>(
            `SELECT metadata FROM activity_logs WHERE id = ?`,
            [id]
        );
        const existingMeta = parseActivityMetadata(row?.metadata) || {};
        existingMeta.resolvedAction = resolvedAction;
        existingMeta.resolvedAt = new Date().toISOString();
        await db.runAsync(
            `UPDATE activity_logs
             SET metadata = ?, is_read = CASE WHEN ? = 1 THEN 1 ELSE is_read END
             WHERE id = ?`,
            [JSON.stringify(existingMeta), markRead ? 1 : 0, id]
        );
        emitLedgerChange('activity');
    } catch (err) {
        console.warn('[ActivityLog] resolveNotificationAction warning:', err);
    }
};

export const markNotificationsResolvedByPayment = async (
    opts: { pendingId?: number; scheduleId?: number; resolvedAction: string }
): Promise<void> => {
    try {
        const changed = await runWithDbWriteLock(async () => {
            const db = await openDatabase();
            const rows = await db.getAllAsync<{ id: number; metadata: string | null }>(
                `SELECT id, metadata FROM activity_logs
                 WHERE category = 'NOTIFICATION' AND action = 'PAYMENT_DUE' AND COALESCE(is_dismissed, 0) = 0`
            );
            let updated = false;
            for (const r of rows) {
                const meta = parseActivityMetadata(r.metadata);
                if (!meta) continue;
                const matchesPending = opts.pendingId !== undefined && Number(meta.pendingId) === Number(opts.pendingId);
                const matchesSchedule = opts.scheduleId !== undefined && Number(meta.scheduleId) === Number(opts.scheduleId);
                if (matchesPending || matchesSchedule) {
                    meta.resolvedAction = opts.resolvedAction;
                    meta.resolvedAt = new Date().toISOString();
                    await db.runAsync(
                        `UPDATE activity_logs SET metadata = ?, is_read = 1 WHERE id = ?`,
                        [JSON.stringify(meta), r.id]
                    );
                    updated = true;
                }
            }
            return updated;
        });
        if (changed) emitLedgerChange('activity');
    } catch (err) {
        console.warn('[ActivityLog] markNotificationsResolvedByPayment warning:', err);
    }
};

export interface ClearActivityOptions {
    olderThanDays?: number;
    categories?: ActivityCategory[];
    onlyRead?: boolean;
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
        if (opts.onlyRead) {
            clauses.push('COALESCE(is_read, 1) = 1');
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
