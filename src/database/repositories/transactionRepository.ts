// src/database/repositories/transactionRepository.ts
import { openDatabase } from '../db';
import { Transaction, TransactionType } from '../../types/database';
import { round2 } from '../../utils/balanceTimeline';

export interface TransactionQueryFilter {
    limit?: number;
    offset?: number;
    accountId?: number;
    categoryId?: number;
    type?: TransactionType;
    startDate?: string;
    endDate?: string;
    searchQuery?: string;
}

export interface PaginatedTransactionsResult {
    items: Transaction[];
    totalCount: number;
    hasMore: boolean;
}

export interface LedgerSummaryStats {
    totalIncome: number;
    totalExpense: number;
    totalTransfer: number;
    transactionCount: number;
}

export const buildTransactionWhereClause = (
    filter: TransactionQueryFilter = {}
): { whereSql: string; params: (string | number)[] } => {
    const clauses: string[] = [];
    const params: (string | number)[] = [];

    if (typeof filter.accountId === 'number' && filter.accountId > 0) {
        clauses.push('(account_id = ? OR to_account_id = ?)');
        params.push(filter.accountId, filter.accountId);
    }
    if (typeof filter.categoryId === 'number' && filter.categoryId > 0) {
        clauses.push('category_id = ?');
        params.push(filter.categoryId);
    }
    if (filter.type) {
        clauses.push('type = ?');
        params.push(filter.type);
    }
    if (filter.startDate) {
        clauses.push('date >= ?');
        params.push(filter.startDate);
    }
    if (filter.endDate) {
        clauses.push('date <= ?');
        params.push(filter.endDate);
    }
    if (filter.searchQuery && filter.searchQuery.trim().length > 0) {
        const escaped = filter.searchQuery.trim().replace(/[\\%_]/g, '\\$&');
        const pattern = `%${escaped}%`;
        clauses.push("(title LIKE ? ESCAPE '\\' OR COALESCE(notes, '') LIKE ? ESCAPE '\\')");
        params.push(pattern, pattern);
    }

    return {
        whereSql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
        params,
    };
};

export const getTransactionsPaginated = async (
    filter: TransactionQueryFilter = {}
): Promise<PaginatedTransactionsResult> => {
    const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 50), 1), 500);
    const offset = Math.max(Math.trunc(filter.offset ?? 0), 0);

    try {
        const db = await openDatabase();
        const { whereSql, params } = buildTransactionWhereClause(filter);

        const [countRow, rows] = await Promise.all([
            db.getFirstAsync<{ total: number }>(
                `SELECT COUNT(*) as total FROM transactions ${whereSql}`,
                params
            ),
            db.getAllAsync<Transaction>(
                `SELECT * FROM transactions ${whereSql} ORDER BY date DESC, id DESC LIMIT ? OFFSET ?`,
                [...params, limit, offset]
            ),
        ]);

        const totalCount = countRow?.total ?? 0;
        return {
            items: rows,
            totalCount,
            hasMore: offset + rows.length < totalCount,
        };
    } catch (error) {
        console.warn('Paginated transaction query warning:', error);
        return { items: [], totalCount: 0, hasMore: false };
    }
};

export const getLedgerSummary = async (
    filter: TransactionQueryFilter = {}
): Promise<LedgerSummaryStats> => {
    try {
        const db = await openDatabase();
        const { whereSql, params } = buildTransactionWhereClause(filter);

        const row = await db.getFirstAsync<{
            totalIncome: number;
            totalExpense: number;
            totalTransfer: number;
            transactionCount: number;
        }>(
            `SELECT
                COALESCE(SUM(CASE WHEN type = 'INCOME' THEN amount ELSE 0 END), 0) as totalIncome,
                COALESCE(SUM(CASE WHEN type = 'EXPENSE' THEN amount ELSE 0 END), 0) as totalExpense,
                COALESCE(SUM(CASE WHEN type = 'TRANSFER' THEN amount ELSE 0 END), 0) as totalTransfer,
                COUNT(*) as transactionCount
             FROM transactions ${whereSql}`,
            params
        );

        return {
            totalIncome: round2(row?.totalIncome ?? 0),
            totalExpense: round2(row?.totalExpense ?? 0),
            totalTransfer: round2(row?.totalTransfer ?? 0),
            transactionCount: row?.transactionCount ?? 0,
        };
    } catch (error) {
        console.warn('Ledger summary query warning:', error);
        return { totalIncome: 0, totalExpense: 0, totalTransfer: 0, transactionCount: 0 };
    }
};
