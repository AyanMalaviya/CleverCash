// src/database/services.ts
import type * as SQLite from 'expo-sqlite';
import { initializeDatabase, openDatabase, resetDatabaseConnection } from './db';
import { runSerializedDbTransaction } from './dbTransaction';
import { setupDefaultCategories } from './defaultCategories';
import { 
    Account, BalanceAdjustment, Transaction, AccountType, TransactionType, Category, CategorySortMode,
    ScheduledPayment, PendingApproval, BudgetPeriod, CategoryBudget, 
    CategoryBudgetProgress, BudgetPeriodSummary, RecycleBinItem 
} from '../types/database';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { triggerAutoBackupAfterTransaction } from '../services/AutoBackupService';
import { checkAndNotifyBudgetCrossing } from '../services/BudgetAlertService';
import {
    insertActivityLogWithDb,
    markNotificationsResolvedByPayment,
} from '../services/ActivityLogService';
import { emitLedgerChange } from '../events/ledgerEvents';
import {
    parseTxDate,
    sortTransactionsChronoDesc,
    round2,
    txAffectsBalance,
    getTxDeltaForAccount,
    computeTxBalanceMap,
} from '../utils/balanceTimeline';
import { advanceScheduleDate } from '../utils/scheduleDate';
import { CLOUD_SPLIT_LINKS_STORAGE_KEY } from '../services/CloudSplitLinkService';
import {
    AccountAllocation,
    LOCAL_SPLIT_EXTRA_TX_LINKS_KEY,
    normalizeAllocations,
} from '../utils/accountAllocations';
import { fromMinorUnits, toMinorUnits } from '../utils/moneyMath';
import { findExactIouAccountMatch, isExactGroupSyncNote } from '../utils/iouMatching';

export { LOCAL_SPLIT_EXTRA_TX_LINKS_KEY };

export {
    TransactionQueryFilter,
    PaginatedTransactionsResult,
    LedgerSummaryStats,
    buildTransactionWhereClause,
    getTransactionsPaginated,
    getLedgerSummary,
} from './repositories/transactionRepository';
export { parseTxDate };

// --- HELPER: AUTO-DELETE OLD IMAGES ---
const deleteOldImageSafely = async (imageUri: string | null) => {
    if (!imageUri) return;
    try {
        const safeUri = imageUri.startsWith('file://') || imageUri.startsWith('content://')
            ? imageUri
            : `file:///${imageUri.replace(/^[/\\]+/, '')}`;
        const fileInfo = await FileSystem.getInfoAsync(safeUri);
        if (fileInfo.exists) {
            await FileSystem.deleteAsync(safeUri, { idempotent: true });
            console.log("Storage Leak Prevented: Old image deleted from disk.");
        }
    } catch (e) {
        console.warn("Failed to clean up old image file:", e);
    }
};

const assertAccountExistsWithDb = async (
    db: SQLite.SQLiteDatabase,
    accountId: number,
    errorMessage = 'The selected account no longer exists.'
): Promise<Account> => {
    const account = await db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [accountId]);
    if (!account) {
        throw new Error(errorMessage);
    }
    return account;
};

const resolveValidCategoryIdWithDb = async (
    db: SQLite.SQLiteDatabase,
    categoryId?: number | null
): Promise<number | null> => {
    if (!categoryId || isNaN(Number(categoryId))) {
        return null;
    }
    const category = await db.getFirstAsync<{ id: number }>(
        'SELECT id FROM categories WHERE id = ?',
        [Number(categoryId)]
    );
    return category ? category.id : null;
};

// ==========================================
// --- ACCOUNT OPERATIONS ---
// ==========================================

export type BalanceUpdateMode = 'ADJUSTMENT' | 'INITIAL_BALANCE';

export const getBalanceAdjustments = async (accountId?: number): Promise<BalanceAdjustment[]> => {
    try {
        const db = await openDatabase();
        const rows = accountId !== undefined && accountId !== null
            ? await db.getAllAsync<BalanceAdjustment>('SELECT * FROM balance_adjustments WHERE account_id = ?', [accountId])
            : await db.getAllAsync<BalanceAdjustment>('SELECT * FROM balance_adjustments');
        return rows.sort((a, b) => (parseTxDate(b.date).getTime() - parseTxDate(a.date).getTime()) || ((b.id || 0) - (a.id || 0)));
    } catch {
        return [];
    }
};

export const addAccount = async (name: string, type: AccountType, balance: number = 0.0, initialBalance?: number): Promise<number> => {
    try {
        const db = await openDatabase();
        const cleanName = name?.trim() || 'Unnamed Account';
        const cleanType = type ?? 'CASH';
        const safeBalance = isNaN(balance) ? 0 : round2(balance);
        const safeInitialBalance = initialBalance !== undefined ? (isNaN(initialBalance) ? 0 : round2(initialBalance)) : safeBalance;
        const result = await db.runAsync(
            'INSERT INTO accounts (name, type, balance, initial_balance, currency) VALUES (?, ?, ?, ?, ?)',
            [cleanName, cleanType, safeBalance, safeInitialBalance, 'INR']
        );
        await insertActivityLogWithDb(db, {
            category: 'ACCOUNT',
            action: 'ACCOUNT_ADDED',
            title: `Added ${cleanType} account "${cleanName}"`,
            details: `New ${cleanType.toLowerCase()} account created.`,
            accountId: result.lastInsertRowId,
            accountName: cleanName,
            newValue: String(safeBalance),
            delta: safeBalance,
            source: 'Add Account',
        });
        return result.lastInsertRowId;
    } catch {
        throw new Error("The database is currently busy. Please wait a second and try again.");
    }
};

export const getAccounts = async (): Promise<Account[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<Account>('SELECT * FROM accounts');
    } catch { return []; }
};

export const updateAccount = async (
    id: number,
    name: string,
    type: AccountType,
    balance: number,
    initialBalance?: number,
    balanceUpdateMode: BalanceUpdateMode = 'ADJUSTMENT',
    adjustmentDate?: string | null,
    adjustmentNote?: string | null
): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid account ID.");
    const db = await openDatabase();
    const cleanName = name?.trim() || 'Unnamed Account';
    const cleanType = type ?? 'CASH';
    const safeBalance = isNaN(balance) ? 0 : round2(balance);

    if (initialBalance !== undefined) {
        const safeInitial = isNaN(initialBalance) ? 0 : round2(initialBalance);
        const existingRow = await db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [id]);
        await db.runAsync(
            'UPDATE accounts SET name = ?, type = ?, balance = ?, initial_balance = ? WHERE id = ?',
            [cleanName, cleanType, safeBalance, safeInitial, id]
        );
        if (existingRow && Math.abs(safeBalance - existingRow.balance) > 0.001) {
            await insertActivityLogWithDb(db, {
                category: 'BALANCE',
                action: 'BALANCE_UPDATED',
                title: `Updated balance for "${cleanName}"`,
                details: 'Updated balance & initial balance.',
                accountId: id,
                accountName: cleanName,
                previousValue: String(existingRow.balance),
                newValue: String(safeBalance),
                delta: round2(safeBalance - existingRow.balance),
                source: 'Account Update',
            });
        }
        return;
    }

    await runSerializedDbTransaction(async (db) => {
        const existing = await db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [id]);
        if (!existing) {
            await db.runAsync(
                'UPDATE accounts SET name = ?, type = ?, balance = ? WHERE id = ?',
                [cleanName, cleanType, safeBalance, id]
            );
            return;
        }

        const balanceChanged = Math.abs(safeBalance - existing.balance) > 0.001;
        const typeChanged = cleanType !== existing.type;
        const hasStoredInitial = existing.initial_balance !== undefined && existing.initial_balance !== null;

        const [txs, adjs] = await Promise.all([
            db.getAllAsync<Transaction>('SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ?', [id, id]),
            db.getAllAsync<BalanceAdjustment>('SELECT * FROM balance_adjustments WHERE account_id = ?', [id]),
        ]);

        const ledger = computeAccountLedgerStats(txs, id, cleanType);
        const adjNet = round2(adjs.reduce((sum, a) => sum + (Number(a.delta) || 0), 0));
        const hasHistory = ledger.allTimeTransactionCount > 0 || adjs.length > 0;

        // Preserve original pre-transaction starting balance if present (or infer before applying any new edit)
        const preservedInitial = hasStoredInitial
            ? Number(existing.initial_balance)
            : round2(existing.balance - ledger.allTimeNet - adjNet);

        if (balanceChanged && hasHistory && balanceUpdateMode === 'ADJUSTMENT') {
            const delta = round2(safeBalance - existing.balance);
            const adjDateIso = adjustmentDate || new Date().toISOString();
            const adjNoteText = adjustmentNote?.trim() || 'Balance updated in Manage Accounts';
            await db.runAsync(
                'INSERT INTO balance_adjustments (account_id, previous_balance, new_balance, delta, date, note) VALUES (?, ?, ?, ?, ?, ?)',
                [id, existing.balance, safeBalance, delta, adjDateIso, adjNoteText]
            );
            await db.runAsync(
                'UPDATE accounts SET name = ?, type = ?, balance = ?, initial_balance = ? WHERE id = ?',
                [cleanName, cleanType, safeBalance, preservedInitial, id]
            );
            await insertActivityLogWithDb(db, {
                category: 'BALANCE',
                action: 'BALANCE_ADJUSTED',
                title: `Updated balance for "${cleanName}"`,
                details: 'Adjusted from now on (older transaction closing balances preserved).',
                accountId: id,
                accountName: cleanName,
                previousValue: String(existing.balance),
                newValue: String(safeBalance),
                delta,
                source: 'Manage Accounts',
            });
        } else if (balanceChanged || typeChanged || !hasStoredInitial) {
            const syncedInitialBalance = !hasHistory
                ? safeBalance
                : (balanceChanged || !hasStoredInitial)
                    ? round2(safeBalance - ledger.allTimeNet - adjNet)
                    : preservedInitial;
            await db.runAsync(
                'UPDATE accounts SET name = ?, type = ?, balance = ?, initial_balance = ? WHERE id = ?',
                [cleanName, cleanType, safeBalance, syncedInitialBalance, id]
            );
            if (balanceChanged) {
                const delta = round2(safeBalance - existing.balance);
                await insertActivityLogWithDb(db, {
                    category: 'BALANCE',
                    action: hasHistory ? 'OPENING_BALANCE_UPDATED' : 'BALANCE_UPDATED',
                    title: `Updated balance for "${cleanName}"`,
                    details: hasHistory
                        ? 'Updated starting balance before existing transactions.'
                        : 'Updated account starting balance.',
                    accountId: id,
                    accountName: cleanName,
                    previousValue: String(existing.balance),
                    newValue: String(safeBalance),
                    delta,
                    source: 'Manage Accounts',
                });
            } else if (existing.name !== cleanName || typeChanged) {
                await insertActivityLogWithDb(db, {
                    category: 'ACCOUNT',
                    action: 'ACCOUNT_EDITED',
                    title: `Edited account "${cleanName}"`,
                    details: `${existing.name} (${existing.type}) → ${cleanName} (${cleanType})`,
                    accountId: id,
                    accountName: cleanName,
                    previousValue: `${existing.name} (${existing.type})`,
                    newValue: `${cleanName} (${cleanType})`,
                    source: 'Manage Accounts',
                });
            }
        } else {
            await db.runAsync(
                'UPDATE accounts SET name = ?, type = ?, balance = ? WHERE id = ?',
                [cleanName, cleanType, safeBalance, id]
            );
            if (existing.name !== cleanName) {
                await insertActivityLogWithDb(db, {
                    category: 'ACCOUNT',
                    action: 'ACCOUNT_RENAMED',
                    title: `Renamed account to "${cleanName}"`,
                    details: `Previously "${existing.name}"`,
                    accountId: id,
                    accountName: cleanName,
                    previousValue: existing.name,
                    newValue: cleanName,
                    source: 'Manage Accounts',
                });
            }
        }
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
};

export interface AccountDeletionInfo {
    account: Account;
    totalTransactions: number;
    transferCount: number;
    affectedOtherAccountNames: string[];
}

export const getAccountDeletionInfo = async (id: number): Promise<AccountDeletionInfo | null> => {
    if (!id || isNaN(id)) return null;
    try {
        const db = await openDatabase();
        const account = await db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [id]);
        if (!account) return null;

        const txs = await db.getAllAsync<Transaction>(
            'SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ?', 
            [id, id]
        );

        const allAccounts = await db.getAllAsync<Account>('SELECT * FROM accounts');
        const accMap = new Map<number, string>(allAccounts.map(a => [a.id, a.name]));

        const affectedNamesSet = new Set<string>();
        let transferCount = 0;

        for (const tx of txs) {
            if (tx.type === 'TRANSFER') {
                const otherId = tx.account_id === id ? tx.to_account_id : tx.account_id;
                if (otherId && otherId !== id) {
                    transferCount++;
                    const name = accMap.get(otherId);
                    if (name) affectedNamesSet.add(name);
                }
            }
        }

        return {
            account,
            totalTransactions: txs.length,
            transferCount,
            affectedOtherAccountNames: Array.from(affectedNamesSet)
        };
    } catch (e) {
        console.error("Failed to get account deletion info:", e);
        return null;
    }
};

export const deleteAccount = async (id: number, rollbackOtherAccounts: boolean = false): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid account ID.");
    await runSerializedDbTransaction(async (db) => {
        const accountRow = await db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [id]);
        const txs = await db.getAllAsync<Transaction>('SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ?', [id, id]);
        for (const tx of txs) {
            if (tx.image_uri && (tx.account_id === id || tx.type === 'TRANSFER')) {
                await deleteOldImageSafely(tx.image_uri);
            }
        }

        if (rollbackOtherAccounts) {
            for (const tx of txs) {
                if (tx.type === 'TRANSFER' && txAffectsBalance(tx)) {
                    if (tx.account_id === id && tx.to_account_id && tx.to_account_id !== id) {
                        // This account sent funds to other account. Rollback = debit other account.
                        await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, tx.to_account_id]);
                    } else if (tx.to_account_id === id && tx.account_id && tx.account_id !== id) {
                        // Other account sent funds to this account. Rollback = credit other account.
                        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, tx.account_id]);
                    }
                }
            }
        }

        // Preserve INCOME/EXPENSE rows owned by other accounts that only reference this account in to_account_id
        await db.runAsync(
            "UPDATE transactions SET to_account_id = NULL WHERE to_account_id = ? AND account_id != ? AND type != 'TRANSFER'",
            [id, id]
        );
        await db.runAsync('DELETE FROM transactions WHERE account_id = ? OR to_account_id = ?', [id, id]);
        await db.runAsync('DELETE FROM balance_adjustments WHERE account_id = ?', [id]);
        await db.runAsync('DELETE FROM scheduled_payments WHERE account_id = ?', [id]);
        await db.runAsync('DELETE FROM pending_approvals WHERE account_id = ?', [id]);
        await db.runAsync('DELETE FROM accounts WHERE id = ?', [id]);
        if (accountRow) {
            await insertActivityLogWithDb(db, {
                category: 'ACCOUNT',
                action: 'ACCOUNT_DELETED',
                title: `Deleted account "${accountRow.name}"`,
                details: `Removed ${accountRow.type} account with ${txs.length} transactions${rollbackOtherAccounts ? ' (transfers rolled back)' : ''}.`,
                accountId: id,
                accountName: accountRow.name,
                previousValue: String(accountRow.balance),
                newValue: '0',
                delta: round2(-accountRow.balance),
                source: 'Manage Accounts',
            });
        }
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
};

export const addDirectIncomeTransaction = async (
    amount: number,
    personAccountId: number,
    targetAccountId: number,
    title?: string,
    categoryId?: number | null,
    notes?: string | null,
    date?: string | null
): Promise<number> => {
    if (!personAccountId || !targetAccountId) throw new Error("Select both the person and your receiving account.");
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();

    const insertId = await runSerializedDbTransaction(async (db) => {
        await assertAccountExistsWithDb(db, Number(targetAccountId), 'The receiving account no longer exists.');
        const validCategoryId = await resolveValidCategoryIdWithDb(db, categoryId);
        const result = await db.runAsync(
            "INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, date) VALUES (?, 'INCOME', ?, ?, ?, ?, ?, ?)",
            [safeAmount, Number(targetAccountId), Number(personAccountId), validCategoryId, title?.trim() || 'Income Received', notes?.trim() || null, finalDate]
        );
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [safeAmount, Number(targetAccountId)]);
        return result.lastInsertRowId;
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    return insertId;
};

export const addPocketMoneyTransaction = addDirectIncomeTransaction;

export const clearAccountTransactions = async (id: number, rollbackOtherAccounts: boolean = false): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid account ID.");
    await runSerializedDbTransaction(async (db) => {
        const accountRow = await db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [id]);
        const txs = await db.getAllAsync<Transaction>('SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ?', [id, id]);
        for (const tx of txs) {
            if (tx.image_uri && (tx.account_id === id || tx.type === 'TRANSFER')) {
                await deleteOldImageSafely(tx.image_uri);
            }
        }

        if (rollbackOtherAccounts) {
            for (const tx of txs) {
                if (tx.type === 'TRANSFER' && txAffectsBalance(tx)) {
                    if (tx.account_id === id && tx.to_account_id && tx.to_account_id !== id) {
                        await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, tx.to_account_id]);
                    } else if (tx.to_account_id === id && tx.account_id && tx.account_id !== id) {
                        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, tx.account_id]);
                    }
                }
            }
        }

        // Preserve INCOME/EXPENSE rows owned by other accounts that only reference this account in to_account_id
        await db.runAsync(
            "UPDATE transactions SET to_account_id = NULL WHERE to_account_id = ? AND account_id != ? AND type != 'TRANSFER'",
            [id, id]
        );
        await db.runAsync('DELETE FROM transactions WHERE account_id = ? OR to_account_id = ?', [id, id]);
        await db.runAsync('DELETE FROM balance_adjustments WHERE account_id = ?', [id]);
        await db.runAsync('DELETE FROM scheduled_payments WHERE account_id = ?', [id]);
        await db.runAsync('DELETE FROM pending_approvals WHERE account_id = ?', [id]);
        await db.runAsync('UPDATE accounts SET balance = 0.0, initial_balance = 0.0 WHERE id = ?', [id]);
        if (accountRow) {
            await insertActivityLogWithDb(db, {
                category: 'BALANCE',
                action: 'ACCOUNT_CLEARED',
                title: `Cleared data for "${accountRow.name}"`,
                details: `Deleted ${txs.length} transactions and reset balance to 0${rollbackOtherAccounts ? ' (transfers rolled back)' : ''}.`,
                accountId: id,
                accountName: accountRow.name,
                previousValue: String(accountRow.balance),
                newValue: '0',
                delta: round2(-accountRow.balance),
                source: 'Manage Accounts',
            });
        }
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
};

export interface SelectedAccountsSummary {
    accounts: Account[];
    totalTransactions: number;
    externalTransferCount: number;
    externalAccountNames: string[];
}

export type AccountsByTypeSummary = SelectedAccountsSummary;

export const getSelectedAccountsSummary = async (accountIds: number[]): Promise<SelectedAccountsSummary> => {
    if (!accountIds || accountIds.length === 0) {
        return { accounts: [], totalTransactions: 0, externalTransferCount: 0, externalAccountNames: [] };
    }
    try {
        const db = await openDatabase();
        const placeholders = accountIds.map(() => '?').join(',');
        const accounts = await db.getAllAsync<Account>(
            `SELECT * FROM accounts WHERE id IN (${placeholders})`,
            accountIds
        );
        if (accounts.length === 0) {
            return { accounts: [], totalTransactions: 0, externalTransferCount: 0, externalAccountNames: [] };
        }

        const validIds = accounts.map(a => a.id);
        const validPlaceholders = validIds.map(() => '?').join(',');

        const txs = await db.getAllAsync<Transaction>(
            `SELECT * FROM transactions WHERE account_id IN (${validPlaceholders}) OR to_account_id IN (${validPlaceholders})`,
            [...validIds, ...validIds]
        );

        const allAccounts = await db.getAllAsync<Account>('SELECT * FROM accounts');
        const accMap = new Map<number, string>(allAccounts.map(a => [a.id, a.name]));

        const externalNames = new Set<string>();
        let externalTransferCount = 0;

        for (const tx of txs) {
            if (tx.type === 'TRANSFER') {
                const isFromInList = validIds.includes(tx.account_id);
                const isToInList = tx.to_account_id ? validIds.includes(tx.to_account_id) : false;
                if (isFromInList && tx.to_account_id && !isToInList) {
                    externalTransferCount++;
                    const name = accMap.get(tx.to_account_id);
                    if (name) externalNames.add(name);
                } else if (isToInList && !isFromInList) {
                    externalTransferCount++;
                    const name = accMap.get(tx.account_id);
                    if (name) externalNames.add(name);
                }
            }
        }

        return {
            accounts,
            totalTransactions: txs.length,
            externalTransferCount,
            externalAccountNames: Array.from(externalNames)
        };
    } catch (e) {
        console.error("Failed to get selected accounts summary:", e);
        return { accounts: [], totalTransactions: 0, externalTransferCount: 0, externalAccountNames: [] };
    }
};

export const getAccountsByTypeSummary = async (type: AccountType): Promise<AccountsByTypeSummary> => {
    try {
        const db = await openDatabase();
        const accounts = await db.getAllAsync<Account>('SELECT * FROM accounts WHERE type = ?', [type]);
        if (accounts.length === 0) {
            return { accounts: [], totalTransactions: 0, externalTransferCount: 0, externalAccountNames: [] };
        }
        return await getSelectedAccountsSummary(accounts.map(a => a.id));
    } catch (e) {
        console.error("Failed to get accounts by type summary:", e);
        return { accounts: [], totalTransactions: 0, externalTransferCount: 0, externalAccountNames: [] };
    }
};

export const purgeSelectedAccounts = async (
    accountIds: number[],
    deleteAccounts: boolean = false,
    rollbackOtherAccounts: boolean = false
): Promise<{ affectedAccountsCount: number, deletedTransactionsCount: number }> => {
    if (!accountIds || accountIds.length === 0) {
        return { affectedAccountsCount: 0, deletedTransactionsCount: 0 };
    }
    const result = await runSerializedDbTransaction(async (db) => {
        const placeholders = accountIds.map(() => '?').join(',');
        const accounts = await db.getAllAsync<Account>(
            `SELECT * FROM accounts WHERE id IN (${placeholders})`,
            accountIds
        );
        if (accounts.length === 0) {
            return { affectedAccountsCount: 0, deletedTransactionsCount: 0 };
        }

        const validIds = accounts.map(a => a.id);
        const validPlaceholders = validIds.map(() => '?').join(',');

        const txs = await db.getAllAsync<Transaction>(
            `SELECT * FROM transactions WHERE account_id IN (${validPlaceholders}) OR to_account_id IN (${validPlaceholders})`,
            [...validIds, ...validIds]
        );

        for (const tx of txs) {
            if (tx.image_uri && (validIds.includes(tx.account_id) || tx.type === 'TRANSFER')) {
                await deleteOldImageSafely(tx.image_uri);
            }
        }

        if (rollbackOtherAccounts) {
            for (const tx of txs) {
                if (tx.type === 'TRANSFER' && txAffectsBalance(tx)) {
                    const isFromInList = validIds.includes(tx.account_id);
                    const isToInList = tx.to_account_id ? validIds.includes(tx.to_account_id) : false;

                    if (isFromInList && tx.to_account_id && !isToInList) {
                        await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, tx.to_account_id]);
                    } else if (isToInList && !isFromInList) {
                        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, tx.account_id]);
                    }
                }
            }
        }

        // Preserve INCOME/EXPENSE rows owned by surviving accounts that only reference purged accounts in to_account_id
        await db.runAsync(
            `UPDATE transactions SET to_account_id = NULL WHERE to_account_id IN (${validPlaceholders}) AND account_id NOT IN (${validPlaceholders}) AND type != 'TRANSFER'`,
            [...validIds, ...validIds]
        );
        await db.runAsync(
            `DELETE FROM transactions WHERE account_id IN (${validPlaceholders}) OR to_account_id IN (${validPlaceholders})`,
            [...validIds, ...validIds]
        );
        await db.runAsync(`DELETE FROM balance_adjustments WHERE account_id IN (${validPlaceholders})`, validIds);
        await db.runAsync(`DELETE FROM scheduled_payments WHERE account_id IN (${validPlaceholders})`, validIds);
        await db.runAsync(`DELETE FROM pending_approvals WHERE account_id IN (${validPlaceholders})`, validIds);

        if (deleteAccounts) {
            await db.runAsync(`DELETE FROM accounts WHERE id IN (${validPlaceholders})`, validIds);
        } else {
            await db.runAsync(`UPDATE accounts SET balance = 0.0, initial_balance = 0.0 WHERE id IN (${validPlaceholders})`, validIds);
        }

        for (const acc of accounts) {
            await insertActivityLogWithDb(db, {
                category: deleteAccounts ? 'ACCOUNT' : 'BALANCE',
                action: deleteAccounts ? 'ACCOUNT_DELETED' : 'ACCOUNT_CLEARED',
                title: `${deleteAccounts ? 'Bulk deleted' : 'Bulk cleared'} "${acc.name}"`,
                details: `${acc.type} account ${deleteAccounts ? 'deleted' : 'reset to 0'}.`,
                accountId: acc.id,
                accountName: acc.name,
                previousValue: String(acc.balance),
                newValue: '0',
                delta: round2(-acc.balance),
                source: 'Delete Account Data',
            });
        }

        return { affectedAccountsCount: accounts.length, deletedTransactionsCount: txs.length };
    });
    if (result.affectedAccountsCount > 0) {
        emitLedgerChange(['transactions', 'accounts']);
        triggerAutoBackupAfterTransaction();
    }
    return result;
};

export const purgeAccountsByType = async (
    type: AccountType,
    deleteAccounts: boolean = false,
    rollbackOtherAccounts: boolean = false
): Promise<{ affectedAccountsCount: number, deletedTransactionsCount: number }> => {
    const db = await openDatabase();
    const accounts = await db.getAllAsync<Account>('SELECT * FROM accounts WHERE type = ?', [type]);
    if (accounts.length === 0) {
        return { affectedAccountsCount: 0, deletedTransactionsCount: 0 };
    }
    return await purgeSelectedAccounts(accounts.map(a => a.id), deleteAccounts, rollbackOtherAccounts);
};

export const hasExistingAppData = async (): Promise<boolean> => {
    try {
        const db = await openDatabase();
        const txCount = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM transactions');
        if (txCount && txCount.count > 0) return true;
        const accCount = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM accounts');
        if (accCount && accCount.count > 0) return true;
        return false;
    } catch {
        return false;
    }
};

// ==========================================
// --- TRANSACTION OPERATIONS ---
// ==========================================

export const addTransaction = async (
    amount: number, type: TransactionType, accountId: number, title: string, categoryId?: number | null, notes?: string | null, imageUri?: string | null, date?: string | null, isAiGenerated: number = 0, affectsBalance: boolean = true
): Promise<number> => {
    if (!accountId || isNaN(accountId)) throw new Error("No valid account selected.");
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();
    const affectsFlag = affectsBalance ? 1 : 0;

    const { insertId, validCategoryId } = await runSerializedDbTransaction(async (db) => {
        await assertAccountExistsWithDb(db, Number(accountId), 'Selected account no longer exists.');
        const cleanCategoryId = await resolveValidCategoryIdWithDb(db, categoryId);
        const result = await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, image_uri, date, is_ai_generated, affects_balance) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [safeAmount, type ?? 'EXPENSE', Number(accountId), cleanCategoryId, title?.trim() || 'Untitled', notes?.trim() || null, imageUri || null, finalDate, isAiGenerated ? 1 : 0, affectsFlag]
        );
        if (affectsBalance) {
            const balanceModifier = type === 'EXPENSE' ? -safeAmount : safeAmount;
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [balanceModifier, Number(accountId)]);
        }
        return { insertId: result.lastInsertRowId, validCategoryId: cleanCategoryId };
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    if (type === 'EXPENSE' && validCategoryId) {
        checkAndNotifyBudgetCrossing(validCategoryId).catch(() => {});
    }
    return insertId;
};

export const addTransfer = async (
    amount: number, fromAccountId: number, toAccountId: number, title: string, notes?: string | null, date?: string | null, affectsBalance: boolean = true
): Promise<number> => {
    if (!fromAccountId || !toAccountId || fromAccountId === toAccountId) throw new Error("Invalid accounts.");
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();
    const affectsFlag = affectsBalance ? 1 : 0;

    const insertId = await runSerializedDbTransaction(async (db) => {
        await assertAccountExistsWithDb(db, Number(fromAccountId), 'Source account no longer exists.');
        await assertAccountExistsWithDb(db, Number(toAccountId), 'Destination account no longer exists.');
        const result = await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, to_account_id, title, notes, date, affects_balance) VALUES (?, 'TRANSFER', ?, ?, ?, ?, ?, ?)`,
            [safeAmount, fromAccountId, toAccountId, title?.trim() || 'Transfer', notes?.trim() || null, finalDate, affectsFlag]
        );
        if (affectsBalance) {
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, fromAccountId]);
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [safeAmount, toAccountId]);
        }
        return result.lastInsertRowId;
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    return insertId;
};

// ==========================================
// --- IOU TRANSACTION OPERATIONS ---
// ==========================================

/**
 * "I Paid for Them" (I_PAID): Deducts from my real account, increases IOU person's balance (they owe me).
 *   Stored as TRANSFER from sourceAccount → iouAccount.
 *
 * "They Paid for Me" (THEY_PAID): Only decreases IOU person's balance (I owe them, shown as negative).
 *   Stored as EXPENSE on iouAccount (my real accounts are NOT touched).
 */
export const addIouTransaction = async (
    amount: number,
    iouType: 'I_PAID' | 'THEY_PAID',
    iouAccountId: number,
    sourceAccountId: number | null,
    title: string,
    notes?: string | null,
    imageUri?: string | null,
    date?: string | null,
    categoryId?: number | null
): Promise<number> => {
    if (!iouAccountId || isNaN(iouAccountId)) throw new Error("No valid IOU person selected.");
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();

    const insertId = await runSerializedDbTransaction(async (db) => {
        const validCategoryId = await resolveValidCategoryIdWithDb(db, categoryId);
        if (iouType === 'I_PAID') {
            // I paid for them: money left my account, they now owe me
            if (!sourceAccountId) throw new Error("Select which of your accounts you paid from.");
            const result = await db.runAsync(
                `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, date) VALUES (?, 'TRANSFER', ?, ?, ?, ?, ?, ?, ?)`,
                [safeAmount, sourceAccountId, iouAccountId, validCategoryId, title?.trim() || 'IOU Payment', notes?.trim() || null, imageUri || null, finalDate]
            );
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, sourceAccountId]);
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [safeAmount, iouAccountId]);
            return result.lastInsertRowId;
        } else {
            // They paid for me: my money untouched, I now owe them (IOU goes negative), recorded with expense category
            const result = await db.runAsync(
                `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, image_uri, date) VALUES (?, 'EXPENSE', ?, ?, ?, ?, ?, ?)`,
                [safeAmount, iouAccountId, validCategoryId, title?.trim() || 'IOU Debt', notes?.trim() || null, imageUri || null, finalDate]
            );
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, iouAccountId]);
            return result.lastInsertRowId;
        }
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    return insertId;
};

export const updateIouTransaction = async (
    id: number,
    amount: number,
    iouType: 'I_PAID' | 'THEY_PAID',
    iouAccountId: number,
    sourceAccountId: number | null,
    title: string,
    date?: string | null,
    notes?: string | null,
    imageUri?: string | null,
    categoryId?: number | null
): Promise<void> => {
    if (!id || !iouAccountId) throw new Error("Invalid transaction or IOU person.");
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();

    await runSerializedDbTransaction(async (db) => {
        const oldTx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (!oldTx) throw new Error("Transaction not found");

        if (oldTx.image_uri && oldTx.image_uri !== imageUri) {
            await deleteOldImageSafely(oldTx.image_uri);
        }

        // Revert old transaction balances only if it previously affected balance
        if (txAffectsBalance(oldTx)) {
            if (oldTx.type === 'TRANSFER' && oldTx.to_account_id) {
                await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldTx.amount, oldTx.account_id]);
                await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [oldTx.amount, oldTx.to_account_id]);
            } else {
                const oldModifier = oldTx.type === 'EXPENSE' ? oldTx.amount : -oldTx.amount;
                await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldModifier, oldTx.account_id]);
            }
        }

        const validCategoryId = await resolveValidCategoryIdWithDb(db, categoryId);
        if (iouType === 'I_PAID') {
            if (!sourceAccountId) throw new Error("Select which account you paid from.");
            await db.runAsync(
                'UPDATE transactions SET amount = ?, type = ?, account_id = ?, to_account_id = ?, category_id = ?, title = ?, date = ?, notes = ?, image_uri = ?, affects_balance = 1 WHERE id = ?',
                [safeAmount, 'TRANSFER', sourceAccountId, iouAccountId, validCategoryId, title?.trim() || 'IOU Payment', finalDate, notes?.trim() || null, imageUri || null, id]
            );
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, sourceAccountId]);
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [safeAmount, iouAccountId]);
        } else {
            await db.runAsync(
                'UPDATE transactions SET amount = ?, type = ?, account_id = ?, to_account_id = NULL, category_id = ?, title = ?, date = ?, notes = ?, image_uri = ?, affects_balance = 1 WHERE id = ?',
                [safeAmount, 'EXPENSE', iouAccountId, validCategoryId, title?.trim() || 'IOU Debt', finalDate, notes?.trim() || null, imageUri || null, id]
            );
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, iouAccountId]);
        }
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
};

export const updateTransaction = async (
    id: number, newAmount: number, newType: TransactionType, newAccountId: number, title: string, date: string, newCategoryId?: number | null, imageUri?: string | null, notes?: string | null, affectsBalance: boolean = true
): Promise<void> => {
    if (!id || !newAccountId) throw new Error("Invalid ID.");
    const safeAmount = isNaN(newAmount) ? 0 : Number(newAmount);
    const affectsFlag = affectsBalance ? 1 : 0;

    const { oldTx, validCategoryId } = await runSerializedDbTransaction(async (db) => {
        const prevTx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (!prevTx) throw new Error("Transaction not found");

        if (newType === 'TRANSFER') throw new Error("Transfers cannot be updated directly.");

        // --- STORAGE LEAK FIX: If image was changed or removed, delete the old file from disk! ---
        if (prevTx.image_uri && prevTx.image_uri !== imageUri) {
            await deleteOldImageSafely(prevTx.image_uri);
        }

        if (txAffectsBalance(prevTx)) {
            if (prevTx.type === 'TRANSFER' && prevTx.to_account_id) {
                await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [prevTx.amount, prevTx.account_id]); 
                await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [prevTx.amount, prevTx.to_account_id]);
            } else {
                const oldModifier = prevTx.type === 'EXPENSE' ? prevTx.amount : -prevTx.amount;
                await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldModifier, prevTx.account_id]);
            }
        }

        if (affectsBalance) {
            const newModifier = newType === 'EXPENSE' ? -safeAmount : safeAmount;
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [newModifier, newAccountId]);
        }

        const cleanCategoryId = await resolveValidCategoryIdWithDb(db, newCategoryId);
        // --- FIX: Explicitly set to_account_id = NULL so transfers edited to expense/income don't leave orphaned foreign accounts ---
        await db.runAsync(
            'UPDATE transactions SET amount = ?, type = ?, account_id = ?, to_account_id = NULL, category_id = ?, title = ?, date = ?, notes = ?, image_uri = ?, affects_balance = ? WHERE id = ?',
            [safeAmount, newType, newAccountId, cleanCategoryId, title?.trim() || 'Untitled', date || new Date().toISOString(), notes?.trim() || null, imageUri || null, affectsFlag, id]
        );
        return { oldTx: prevTx, validCategoryId: cleanCategoryId };
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    const catToCheck = validCategoryId || oldTx.category_id;
    if (catToCheck) {
        checkAndNotifyBudgetCrossing(catToCheck).catch(() => {});
    }
};

export const updateTransfer = async (
    id: number,
    amount: number,
    from_account_id: number,
    to_account_id: number,
    title: string,
    date?: string | null,
    notes?: string | null,
    affectsBalance: boolean = true
): Promise<void> => {
    if (!id || !from_account_id || !to_account_id || from_account_id === to_account_id) {
        throw new Error("Invalid transfer parameters. Both accounts must be selected and different.");
    }
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();
    const affectsFlag = affectsBalance ? 1 : 0;

    await runSerializedDbTransaction(async (db) => {
        const oldTx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (!oldTx) throw new Error("Transfer not found");

        // Revert old transaction balances reliably regardless of former type
        if (txAffectsBalance(oldTx)) {
            if (oldTx.type === 'TRANSFER') {
                await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldTx.amount, oldTx.account_id]);
                if (oldTx.to_account_id) {
                    await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [oldTx.amount, oldTx.to_account_id]);
                }
            } else if (oldTx.type === 'EXPENSE') {
                await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldTx.amount, oldTx.account_id]);
            } else if (oldTx.type === 'INCOME') {
                await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [oldTx.amount, oldTx.account_id]);
            }
        }

        // Apply new transfer balances
        if (affectsBalance) {
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, from_account_id]);
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [safeAmount, to_account_id]);
        }

        await db.runAsync(
            `UPDATE transactions 
             SET amount = ?, type = 'TRANSFER', account_id = ?, to_account_id = ?, title = ?, date = ?, notes = ?, affects_balance = ? 
             WHERE id = ?`,
            [safeAmount, from_account_id, to_account_id, title?.trim() || 'Transfer', finalDate, notes?.trim() || null, affectsFlag, id]
        );
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
};

export const deleteTransaction = async (
    id: number, 
    permanent: boolean = false, 
    revertBalance: boolean = true
): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid ID.");
    const deletedTx = await runSerializedDbTransaction(async (db) => {
        const tx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (tx) {
            const txAffected = txAffectsBalance(tx);
            // Revert account balances UNLESS caller explicitly requested to preserve balances OR tx never affected balance
            if (revertBalance && txAffected) {
                if (tx.type === 'TRANSFER') {
                    await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, tx.account_id]); 
                    if (tx.to_account_id) {
                        await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, tx.to_account_id]);
                    }
                } else if (tx.type === 'EXPENSE') {
                    await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, tx.account_id]);
                } else if (tx.type === 'INCOME') {
                    await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, tx.account_id]);
                }
            }

            const accRow = await db.getFirstAsync<{ name: string }>('SELECT name FROM accounts WHERE id = ?', [tx.account_id]);
            const accountName = accRow?.name || null;

            if (permanent) {
                // Permanently delete: also delete receipt image from disk
                if (tx.image_uri) {
                    await deleteOldImageSafely(tx.image_uri);
                }
            } else {
                // Move to Recycle Bin: preserve complete record and retain receipt image
                let categoryName: string | null = null;
                if (tx.category_id) {
                    const cat = await db.getFirstAsync<{ name: string }>('SELECT name FROM categories WHERE id = ?', [tx.category_id]);
                    if (cat) categoryName = cat.name;
                }

                await db.runAsync(
                    `INSERT INTO recycle_bin (item_type, original_id, title, amount, type, account_name, category_name, payload, deleted_at)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        tx.type === 'TRANSFER' ? 'TRANSFER' : 'TRANSACTION',
                        tx.id,
                        tx.title,
                        tx.amount,
                        tx.type,
                        accountName,
                        categoryName,
                        JSON.stringify({ ...tx, _skip_balance_rollback: !revertBalance || !txAffected }),
                        new Date().toISOString()
                    ]
                );
            }

            await db.runAsync('DELETE FROM transactions WHERE id = ?', [id]);
            const revertedDelta = (!revertBalance || !txAffected)
                ? 0
                : tx.type === 'INCOME'
                    ? -tx.amount
                    : tx.amount;
            await insertActivityLogWithDb(db, {
                category: 'BALANCE',
                action: 'TX_DELETED',
                title: `Deleted ${tx.type.toLowerCase()} "${tx.title}"`,
                details: permanent
                    ? 'Permanently deleted transaction.'
                    : (!revertBalance || !txAffected)
                        ? 'Moved to Recycle Bin (current balances kept unchanged).'
                        : 'Moved to Recycle Bin.',
                accountId: tx.account_id,
                accountName,
                previousValue: String(tx.amount),
                delta: revertedDelta,
                source: permanent ? 'Permanent Delete' : 'Recycle Bin',
            });
        }
        return tx;
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    if (deletedTx && deletedTx.category_id) {
        checkAndNotifyBudgetCrossing(deletedTx.category_id).catch(() => {});
    }
};

export const deleteTransactions = async (
    ids: number[], 
    permanent: boolean = false, 
    revertBalance: boolean = true
): Promise<number> => {
    if (!ids || ids.length === 0) return 0;
    const { deletedCount, affectedCategories } = await runSerializedDbTransaction(async (db) => {
        let count = 0;
        const cats = new Set<number>();
        for (const id of ids) {
            if (!id || isNaN(id)) continue;
            const tx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
            if (tx) {
                const txAffected = txAffectsBalance(tx);
                if (revertBalance && txAffected) {
                    if (tx.type === 'TRANSFER') {
                        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, tx.account_id]); 
                        if (tx.to_account_id) {
                            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, tx.to_account_id]);
                        }
                    } else if (tx.type === 'EXPENSE') {
                        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, tx.account_id]);
                    } else if (tx.type === 'INCOME') {
                        await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, tx.account_id]);
                    }
                }

                const accRow = await db.getFirstAsync<{ name: string }>('SELECT name FROM accounts WHERE id = ?', [tx.account_id]);
                const accountName = accRow?.name || null;

                if (permanent) {
                    if (tx.image_uri) {
                        await deleteOldImageSafely(tx.image_uri);
                    }
                } else {
                    let categoryName: string | null = null;
                    if (tx.category_id) {
                        const cat = await db.getFirstAsync<{ name: string }>('SELECT name FROM categories WHERE id = ?', [tx.category_id]);
                        if (cat) categoryName = cat.name;
                    }

                    await db.runAsync(
                        `INSERT INTO recycle_bin (item_type, original_id, title, amount, type, account_name, category_name, payload, deleted_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                        [
                            tx.type === 'TRANSFER' ? 'TRANSFER' : 'TRANSACTION',
                            tx.id,
                            tx.title,
                            tx.amount,
                            tx.type,
                            accountName,
                            categoryName,
                            JSON.stringify({ ...tx, _skip_balance_rollback: !revertBalance || !txAffected }),
                            new Date().toISOString()
                        ]
                    );
                }

                await db.runAsync('DELETE FROM transactions WHERE id = ?', [id]);
                const revertedDelta = (!revertBalance || !txAffected)
                    ? 0
                    : tx.type === 'INCOME'
                        ? -tx.amount
                        : tx.amount;
                await insertActivityLogWithDb(db, {
                    category: 'BALANCE',
                    action: 'TX_DELETED',
                    title: `Deleted ${tx.type.toLowerCase()} "${tx.title}"`,
                    details: permanent
                        ? 'Permanently bulk deleted.'
                        : (!revertBalance || !txAffected)
                            ? 'Bulk moved to Recycle Bin (balances kept unchanged).'
                            : 'Bulk moved to Recycle Bin.',
                    accountId: tx.account_id,
                    accountName,
                    previousValue: String(tx.amount),
                    delta: revertedDelta,
                    source: permanent ? 'Permanent Delete' : 'Recycle Bin',
                });
                count++;
                if (tx.category_id) cats.add(tx.category_id);
            }
        }
        return { deletedCount: count, affectedCategories: cats };
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    affectedCategories.forEach(catId => {
        checkAndNotifyBudgetCrossing(catId).catch(() => {});
    });
    return deletedCount;
};

// ==========================================
// --- RECYCLE BIN SERVICES (No Expiry) ---
// ==========================================

export const getRecycleBinItems = async (): Promise<RecycleBinItem[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<RecycleBinItem>(
            'SELECT * FROM recycle_bin ORDER BY deleted_at DESC'
        );
    } catch {
        return [];
    }
};

export const getRecycleBinCount = async (): Promise<number> => {
    try {
        const db = await openDatabase();
        const row = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM recycle_bin');
        return row?.count ?? 0;
    } catch {
        return 0;
    }
};

export const restoreRecycleBinItem = async (binId: number): Promise<boolean> => {
    const { restoredCategoryId } = await runSerializedDbTransaction(async (db) => {
        const item = await db.getFirstAsync<RecycleBinItem>('SELECT * FROM recycle_bin WHERE id = ?', [binId]);
        if (!item) throw new Error('Item not found in Recycle Bin.');

        const tx = JSON.parse(item.payload) as Transaction;

        // Verify primary account exists; fallback to first available if it was deleted
        let targetAccountId = tx.account_id;
        const accCheck = await db.getFirstAsync<{ id: number }>('SELECT id FROM accounts WHERE id = ?', [targetAccountId]);
        if (!accCheck) {
            const fallbackAcc = await db.getFirstAsync<{ id: number }>('SELECT id FROM accounts LIMIT 1');
            if (!fallbackAcc) throw new Error('No account available to restore transaction to.');
            targetAccountId = fallbackAcc.id;
        }

        let targetToAccountId: number | null = tx.to_account_id ?? null;
        if (tx.type === 'TRANSFER' && targetToAccountId) {
            const toAccCheck = await db.getFirstAsync<{ id: number }>('SELECT id FROM accounts WHERE id = ?', [targetToAccountId]);
            if (!toAccCheck) {
                targetToAccountId = null;
            }
        }

        let targetCategoryId: number | null = tx.category_id ?? null;
        if (targetCategoryId) {
            const catCheck = await db.getFirstAsync<{ id: number }>('SELECT id FROM categories WHERE id = ?', [targetCategoryId]);
            if (!catCheck) targetCategoryId = null;
        }

        const txAffected = txAffectsBalance(tx);
        await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, is_ai_generated, affects_balance, date)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                tx.amount,
                tx.type,
                targetAccountId,
                targetToAccountId ?? null,
                targetCategoryId ?? null,
                tx.title,
                tx.notes ?? null,
                tx.image_uri ?? null,
                tx.is_ai_generated ?? 0,
                txAffected ? 1 : 0,
                tx.date || new Date().toISOString()
            ]
        );

        // Re-apply the restored transaction to account balance UNLESS it was deleted with skip_balance_rollback or was balance-neutral
        const skipBalanceRollback = Boolean((tx as any)._skip_balance_rollback);
        if (!skipBalanceRollback && txAffected) {
            if (tx.type === 'TRANSFER') {
                await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, targetAccountId]);
                if (targetToAccountId) {
                    await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, targetToAccountId]);
                }
            } else if (tx.type === 'EXPENSE') {
                await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, targetAccountId]);
            } else if (tx.type === 'INCOME') {
                await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, targetAccountId]);
            }
        }

        await db.runAsync('DELETE FROM recycle_bin WHERE id = ?', [binId]);
        return { restoredCategoryId: targetCategoryId };
    });

    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    if (restoredCategoryId) {
        checkAndNotifyBudgetCrossing(restoredCategoryId).catch(() => {});
    }
    return true;
};

export const restoreRecycleBinItems = async (binIds: number[]): Promise<number> => {
    if (!binIds || binIds.length === 0) return 0;
    const { restoredCount, affectedCategories } = await runSerializedDbTransaction(async (db) => {
        let count = 0;
        const cats = new Set<number>();
        for (const binId of binIds) {
            const item = await db.getFirstAsync<RecycleBinItem>('SELECT * FROM recycle_bin WHERE id = ?', [binId]);
            if (!item) continue;

            const tx = JSON.parse(item.payload) as Transaction;

            let targetAccountId = tx.account_id;
            const accCheck = await db.getFirstAsync<{ id: number }>('SELECT id FROM accounts WHERE id = ?', [targetAccountId]);
            if (!accCheck) {
                const fallbackAcc = await db.getFirstAsync<{ id: number }>('SELECT id FROM accounts LIMIT 1');
                if (!fallbackAcc) continue;
                targetAccountId = fallbackAcc.id;
            }

            let targetToAccountId: number | null = tx.to_account_id ?? null;
            if (tx.type === 'TRANSFER' && targetToAccountId) {
                const toAccCheck = await db.getFirstAsync<{ id: number }>('SELECT id FROM accounts WHERE id = ?', [targetToAccountId]);
                if (!toAccCheck) {
                    targetToAccountId = null;
                }
            }

            let targetCategoryId: number | null = tx.category_id ?? null;
            if (targetCategoryId) {
                const catCheck = await db.getFirstAsync<{ id: number }>('SELECT id FROM categories WHERE id = ?', [targetCategoryId]);
                if (!catCheck) targetCategoryId = null;
            }

            const txAffected = txAffectsBalance(tx);
            await db.runAsync(
                `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, is_ai_generated, affects_balance, date)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                [
                    tx.amount,
                    tx.type,
                    targetAccountId,
                    targetToAccountId ?? null,
                    targetCategoryId ?? null,
                    tx.title,
                    tx.notes ?? null,
                    tx.image_uri ?? null,
                    tx.is_ai_generated ?? 0,
                    txAffected ? 1 : 0,
                    tx.date || new Date().toISOString()
                ]
            );

            const skipBalanceRollback = Boolean((tx as any)._skip_balance_rollback);
            if (!skipBalanceRollback && txAffected) {
                if (tx.type === 'TRANSFER') {
                    await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, targetAccountId]);
                    if (targetToAccountId) {
                        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, targetToAccountId]);
                    }
                } else if (tx.type === 'EXPENSE') {
                    await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, targetAccountId]);
                } else if (tx.type === 'INCOME') {
                    await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, targetAccountId]);
                }
            }

            await db.runAsync('DELETE FROM recycle_bin WHERE id = ?', [binId]);
            count++;
            if (targetCategoryId) cats.add(targetCategoryId);
        }
        return { restoredCount: count, affectedCategories: cats };
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    affectedCategories.forEach(catId => {
        checkAndNotifyBudgetCrossing(catId).catch(() => {});
    });
    return restoredCount;
};

export const permanentlyDeleteRecycleBinItem = async (binId: number): Promise<void> => {
    const db = await openDatabase();
    const item = await db.getFirstAsync<RecycleBinItem>('SELECT * FROM recycle_bin WHERE id = ?', [binId]);
    if (item) {
        try {
            const payload = JSON.parse(item.payload);
            if (payload.image_uri) {
                await deleteOldImageSafely(payload.image_uri);
            }
        } catch { /* ignore parse error */ }
        await db.runAsync('DELETE FROM recycle_bin WHERE id = ?', [binId]);
    }
};

export const permanentlyDeleteRecycleBinItems = async (binIds: number[]): Promise<number> => {
    if (!binIds || binIds.length === 0) return 0;
    return runSerializedDbTransaction(async (db) => {
        let deletedCount = 0;
        for (const binId of binIds) {
            const item = await db.getFirstAsync<RecycleBinItem>('SELECT * FROM recycle_bin WHERE id = ?', [binId]);
            if (item) {
                try {
                    const payload = JSON.parse(item.payload);
                    if (payload.image_uri) {
                        await deleteOldImageSafely(payload.image_uri);
                    }
                } catch { /* ignore parse error */ }
                await db.runAsync('DELETE FROM recycle_bin WHERE id = ?', [binId]);
                deletedCount++;
            }
        }
        return deletedCount;
    });
};

export const emptyRecycleBin = async (): Promise<number> => {
    const db = await openDatabase();
    const items = await db.getAllAsync<RecycleBinItem>('SELECT * FROM recycle_bin');
    for (const item of items) {
        try {
            const payload = JSON.parse(item.payload);
            if (payload.image_uri) {
                await deleteOldImageSafely(payload.image_uri);
            }
        } catch { /* ignore parse error */ }
    }
    const result = await db.runAsync('DELETE FROM recycle_bin');
    return result.changes;
};

export const getTransactionsByAccount = async (accountId: number): Promise<Transaction[]> => {
    if (!accountId) return [];
    try {
        const db = await openDatabase();
        const rows = await db.getAllAsync<Transaction>(
            'SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ? ORDER BY date DESC, id DESC', [accountId, accountId]
        );
        return sortTransactionsChronoDesc(rows);
    } catch { return []; }
};

export const getAllTransactions = async (): Promise<Transaction[]> => {
    try {
        const db = await openDatabase();
        const rows = await db.getAllAsync<Transaction>('SELECT * FROM transactions ORDER BY date DESC, id DESC');
        return sortTransactionsChronoDesc(rows);
    } catch { return []; }
};

export const getTransactionById = async (id: number): Promise<Transaction | null> => {
    if (!id || isNaN(id)) return null;
    try {
        const db = await openDatabase();
        return (await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id])) ?? null;
    } catch {
        return null;
    }
};

export const getAiGeneratedTransactions = async (limit: number = 20): Promise<Transaction[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<Transaction>(
            'SELECT * FROM transactions WHERE is_ai_generated = 1 ORDER BY date DESC, id DESC LIMIT ?',
            [limit]
        );
    } catch { return []; }
};

export const deleteAiGeneratedTransactions = async (specificIds?: number[]): Promise<number> => {
    const list = await getAiGeneratedTransactions(50);
    const toDelete = specificIds && specificIds.length > 0
        ? list.filter(tx => specificIds.includes(tx.id))
        : list;
    
    let count = 0;
    for (const tx of toDelete) {
        try {
            await deleteTransaction(tx.id);
            count++;
        } catch (e) {
            console.warn('[deleteAiGeneratedTransactions] Failed to delete tx', tx.id, e);
        }
    }
    return count;
};

// ==========================================
// --- CATEGORY OPERATIONS ---
// ==========================================

export const getCategories = async (): Promise<Category[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<Category>('SELECT * FROM categories ORDER BY name ASC');
    } catch { return []; }
};

export const CATEGORY_SORT_MODE_KEY = '@category_sort_mode';
export const CATEGORY_CUSTOM_ORDER_KEY = '@category_custom_order';

export const getCategorySortMode = async (): Promise<CategorySortMode> => {
    try {
        const saved = await AsyncStorage.getItem(CATEGORY_SORT_MODE_KEY);
        if (saved === 'CUSTOM' || saved === 'MOST_EXPENSE' || saved === 'MOST_TRANSACTIONS') {
            return saved as CategorySortMode;
        }
        return 'ALPHABETICAL'; // Default is alphabetical order
    } catch {
        return 'ALPHABETICAL';
    }
};

export const setCategorySortMode = async (mode: CategorySortMode): Promise<void> => {
    try {
        await AsyncStorage.setItem(CATEGORY_SORT_MODE_KEY, mode);
    } catch (e) {
        console.error('Failed to set category sort mode:', e);
    }
};

export const getCategoryCustomOrder = async (): Promise<number[]> => {
    try {
        const saved = await AsyncStorage.getItem(CATEGORY_CUSTOM_ORDER_KEY);
        if (!saved) return [];
        return JSON.parse(saved);
    } catch {
        return [];
    }
};

export const setCategoryCustomOrder = async (orderIds: number[]): Promise<void> => {
    try {
        await AsyncStorage.setItem(CATEGORY_CUSTOM_ORDER_KEY, JSON.stringify(orderIds));
    } catch (e) {
        console.error('Failed to set category custom order:', e);
    }
};

export const getCategoryUsageStats = async (): Promise<Map<number, { totalExpense: number; transactionCount: number }>> => {
    try {
        const db = await openDatabase();
        const rows = await db.getAllAsync<{ category_id: number; total_expense: number; tx_count: number }>(`
            SELECT category_id, 
                   COALESCE(SUM(amount), 0) AS total_expense, 
                   COUNT(id) AS tx_count 
            FROM transactions 
            WHERE type = 'EXPENSE' AND category_id IS NOT NULL 
            GROUP BY category_id
        `);
        const statsMap = new Map<number, { totalExpense: number; transactionCount: number }>();
        for (const r of rows) {
            statsMap.set(r.category_id, {
                totalExpense: Number(r.total_expense) || 0,
                transactionCount: Number(r.tx_count) || 0,
            });
        }
        return statsMap;
    } catch (error) {
        console.error('Failed to fetch category usage stats:', error);
        return new Map();
    }
};

export const sortCategoriesList = (
    categories: Category[],
    mode: CategorySortMode,
    customOrder: number[] = [],
    statsMap: Map<number, { totalExpense: number; transactionCount: number }> = new Map()
): Category[] => {
    const list: Category[] = categories.map(cat => {
        const stat = statsMap.get(cat.id);
        return {
            ...cat,
            totalExpense: stat?.totalExpense ?? 0,
            transactionCount: stat?.transactionCount ?? 0,
        };
    });

    if (mode === 'ALPHABETICAL') {
        return list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    }

    if (mode === 'CUSTOM') {
        return list.sort((a, b) => {
            const indexA = customOrder.indexOf(a.id);
            const indexB = customOrder.indexOf(b.id);
            if (indexA !== -1 && indexB !== -1) {
                return indexA - indexB;
            }
            if (indexA !== -1) return -1;
            if (indexB !== -1) return 1;
            return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        });
    }

    if (mode === 'MOST_EXPENSE') {
        return list.sort((a, b) => {
            const expA = a.totalExpense ?? 0;
            const expB = b.totalExpense ?? 0;
            if (expB !== expA) {
                return expB - expA; // Highest expense spent first
            }
            return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        });
    }

    if (mode === 'MOST_TRANSACTIONS') {
        return list.sort((a, b) => {
            const countA = a.transactionCount ?? 0;
            const countB = b.transactionCount ?? 0;
            if (countB !== countA) {
                return countB - countA; // Most transaction occurrences first
            }
            return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
        });
    }

    return list;
};

export const getCategoriesOrdered = async (forcedMode?: CategorySortMode): Promise<Category[]> => {
    try {
        const [categories, sortMode, customOrder, statsMap] = await Promise.all([
            getCategories(),
            forcedMode || getCategorySortMode(),
            getCategoryCustomOrder(),
            getCategoryUsageStats(),
        ]);
        return sortCategoriesList(categories, sortMode, customOrder, statsMap);
    } catch (error) {
        console.error('Failed to get ordered categories:', error);
        return getCategories();
    }
};

export const addCategory = async (name: string, icon?: string, color?: string): Promise<number> => {
    const db = await openDatabase();
    const result = await db.runAsync(
        'INSERT INTO categories (name, icon, color) VALUES (?, ?, ?)',
        [name?.trim() || 'New Category', icon ?? 'folder', color ?? '#6200ee']
    );
    return result.lastInsertRowId;
};

export const updateCategory = async (id: number, name: string, icon?: string | null, color?: string | null): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid ID.");
    const db = await openDatabase();
    if (icon !== undefined && color !== undefined) {
        await db.runAsync('UPDATE categories SET name = ?, icon = ?, color = ? WHERE id = ?', [name?.trim() || 'Updated Category', icon, color, id]);
    } else if (icon !== undefined) {
        await db.runAsync('UPDATE categories SET name = ?, icon = ? WHERE id = ?', [name?.trim() || 'Updated Category', icon, id]);
    } else {
        await db.runAsync('UPDATE categories SET name = ? WHERE id = ?', [name?.trim() || 'Updated Category', id]);
    }
};

export const deleteCategory = async (id: number): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid ID.");
    await runSerializedDbTransaction(async (db) => {
        await db.runAsync('UPDATE transactions SET category_id = NULL WHERE category_id = ?', [id]);
        await db.runAsync('UPDATE scheduled_payments SET category_id = NULL WHERE category_id = ?', [id]);
        await db.runAsync('UPDATE pending_approvals SET category_id = NULL WHERE category_id = ?', [id]);
        await db.runAsync('DELETE FROM categories WHERE id = ?', [id]);
    });
};

// ==========================================
// --- SCHEDULED PAYMENTS & APPROVALS ---
// ==========================================

export const addScheduledPayment = async (
    amount: number,
    type: 'INCOME' | 'EXPENSE',
    account_id: number,
    title: string,
    frequency: string,
    next_due_date: string,
    category_id: number | null = null 
): Promise<number> => {
    return runSerializedDbTransaction(async (db) => {
        const accRow = await assertAccountExistsWithDb(db, account_id, 'Selected account no longer exists.');
        const validCategoryId = await resolveValidCategoryIdWithDb(db, category_id);
        const result = await db.runAsync(
            `INSERT INTO scheduled_payments (amount, type, account_id, title, frequency, next_due_date, category_id) 
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [amount, type, account_id, title, frequency, next_due_date, validCategoryId]
        );
        await insertActivityLogWithDb(db, {
            category: 'SCHEDULE',
            action: 'SCHEDULE_CREATED',
            title: `Created schedule "${title}"`,
            details: `${type} (${frequency}) reminder set.`,
            accountId: account_id,
            accountName: accRow?.name || null,
            newValue: String(amount),
            source: 'Scheduled Payments',
        });
        return result.lastInsertRowId;
    });
};

export const getScheduledPayments = async (): Promise<ScheduledPayment[]> => {
    try {
        const db = await openDatabase();
        // Auto-heal any schedules that were prematurely marked inactive while still pending in inbox
        await db.runAsync(`
            UPDATE scheduled_payments 
            SET is_active = 1,
                next_due_date = COALESCE(
                    (SELECT due_date FROM pending_approvals WHERE pending_approvals.schedule_id = scheduled_payments.id LIMIT 1),
                    next_due_date
                )
            WHERE id IN (SELECT schedule_id FROM pending_approvals WHERE schedule_id IS NOT NULL)
              AND is_active = 0
        `).catch(() => {});

        return await db.getAllAsync<ScheduledPayment>(`
            SELECT s.*, 
                   (SELECT p.due_date FROM pending_approvals p WHERE p.schedule_id = s.id ORDER BY p.due_date DESC LIMIT 1) as pending_due_date
            FROM scheduled_payments s
            ORDER BY s.next_due_date ASC
        `);
    } catch { return []; }
};

export const getScheduledPaymentById = async (id: number): Promise<ScheduledPayment | null> => {
    if (!id || isNaN(id)) return null;
    try {
        const db = await openDatabase();
        return (
            (await db.getFirstAsync<ScheduledPayment>(
                `SELECT s.*,
                        (SELECT p.due_date FROM pending_approvals p WHERE p.schedule_id = s.id ORDER BY p.due_date DESC LIMIT 1) as pending_due_date
                 FROM scheduled_payments s
                 WHERE s.id = ?`,
                [id]
            )) ?? null
        );
    } catch {
        return null;
    }
};

export const updateScheduledPayment = async (
    id: number,
    amount: number,
    type: 'INCOME' | 'EXPENSE',
    account_id: number,
    title: string,
    frequency: string,
    next_due_date: string,
    _end_date: string | null,
    is_active: number,
    category_id: number | null = null 
): Promise<void> => {
    await runSerializedDbTransaction(async (db) => {
        await assertAccountExistsWithDb(db, account_id, 'Selected account no longer exists.');
        const validCategoryId = await resolveValidCategoryIdWithDb(db, category_id);
        await db.runAsync(
            `UPDATE scheduled_payments 
             SET amount = ?, type = ?, account_id = ?, title = ?, frequency = ?, next_due_date = ?, is_active = ?, category_id = ?, last_resolved_due_date = NULL
             WHERE id = ?`,
            [amount, type, account_id, title, frequency, next_due_date, is_active, validCategoryId, id]
        );
    });
};

const getLaterIsoDate = (a?: string | null, b?: string | null): string | null => {
    const msA = a ? parseTxDate(a).getTime() : NaN;
    const msB = b ? parseTxDate(b).getTime() : NaN;
    if (!isNaN(msA) && !isNaN(msB)) return msA >= msB ? a! : b!;
    if (!isNaN(msA)) return a!;
    if (!isNaN(msB)) return b!;
    return null;
};

const isOccurrenceAlreadyResolved = (
    sched: ScheduledPayment,
    notificationDueDate?: string | null
): boolean => {
    if (sched.frequency === 'ONCE' && sched.is_active === 0) {
        return true;
    }
    if (!notificationDueDate || !sched.last_resolved_due_date) {
        return false;
    }
    const notifMs = parseTxDate(notificationDueDate).getTime();
    const resolvedMs = parseTxDate(sched.last_resolved_due_date).getTime();
    if (isNaN(notifMs) || isNaN(resolvedMs)) {
        return notificationDueDate === sched.last_resolved_due_date;
    }
    return notifMs <= resolvedMs + 1000;
};

export const deleteScheduledPayment = async (id: number): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid ID.");
    await runSerializedDbTransaction(async (db) => {
        const sched = await db.getFirstAsync<ScheduledPayment>('SELECT * FROM scheduled_payments WHERE id = ?', [id]);
        await db.runAsync('DELETE FROM pending_approvals WHERE schedule_id = ?', [id]);
        await db.runAsync('DELETE FROM scheduled_payments WHERE id = ?', [id]);
        if (sched) {
            await insertActivityLogWithDb(db, {
                category: 'SCHEDULE',
                action: 'SCHEDULE_DELETED',
                title: `Deleted schedule "${sched.title}"`,
                details: `Removed ${sched.type.toLowerCase()} (${sched.frequency}) schedule.`,
                accountId: sched.account_id,
                previousValue: String(sched.amount),
                source: 'Scheduled Payments',
            });
        }
    });
};

let processScheduledInFlight: Promise<void> | null = null;

export const processScheduledPayments = async (): Promise<void> => {
    if (processScheduledInFlight) {
        return processScheduledInFlight;
    }

    processScheduledInFlight = (async () => {
        try {
            await runSerializedDbTransaction(async (db) => {
                const now = new Date();
                const nowMs = now.getTime();
                const activeSchedules = await db.getAllAsync<ScheduledPayment>(
                    'SELECT * FROM scheduled_payments WHERE is_active = 1'
                );
                const dueSchedules = activeSchedules.filter((s) => {
                    const dueMs = parseTxDate(s.next_due_date).getTime();
                    return !isNaN(dueMs) && dueMs <= nowMs;
                });

                for (const schedule of dueSchedules) {
                    // Prevent duplicate pending entries for the same schedule
                    const existing = await db.getFirstAsync<PendingApproval>(
                        'SELECT id FROM pending_approvals WHERE schedule_id = ?',
                        [schedule.id]
                    );
                    if (existing) {
                        continue;
                    }
                    if (isOccurrenceAlreadyResolved(schedule, schedule.next_due_date)) {
                        continue;
                    }

                    const accCheck = await db.getFirstAsync<{ id: number }>(
                        'SELECT id FROM accounts WHERE id = ?',
                        [schedule.account_id]
                    );
                    if (!accCheck) {
                        continue;
                    }
                    const validCategoryId = await resolveValidCategoryIdWithDb(db, schedule.category_id);

                    try {
                        const insertRes = await db.runAsync(
                            `INSERT INTO pending_approvals (schedule_id, title, amount, type, due_date, account_id, category_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                            [schedule.id, schedule.title, schedule.amount, schedule.type, schedule.next_due_date, schedule.account_id, validCategoryId]
                        );

                        // Do NOT mark ONCE schedules as inactive (completed) before the user accepts them.
                        // A one-time schedule is only marked completed once approved or skipped.
                        if (schedule.frequency !== 'ONCE') {
                            const start = parseTxDate(schedule.next_due_date);
                            const anchorDay = start.getDate();
                            let nextDate = advanceScheduleDate(start, schedule.frequency, anchorDay);
                            let guard = 0;
                            while (nextDate.getTime() <= nowMs && guard < 600) {
                                nextDate = advanceScheduleDate(nextDate, schedule.frequency, anchorDay);
                                guard += 1;
                            }
                            await db.runAsync('UPDATE scheduled_payments SET next_due_date = ? WHERE id = ?', [nextDate.toISOString(), schedule.id]);
                        }

                        const dueDayKey = String(schedule.next_due_date || '').slice(0, 10);
                        await insertActivityLogWithDb(db, {
                            category: 'NOTIFICATION',
                            action: 'PAYMENT_DUE',
                            title: `Payment Due: ${schedule.title}`,
                            details: `Scheduled ${schedule.type === 'INCOME' ? 'income' : 'expense'} waiting for confirmation.`,
                            accountId: schedule.account_id,
                            delta: schedule.type === 'EXPENSE' ? -schedule.amount : schedule.amount,
                            source: 'Scheduled Payment',
                            isRead: false,
                            dedupeKey: `payment_due_${schedule.id}_${dueDayKey}`,
                            metadata: {
                                type: 'SCHEDULED_PAYMENT',
                                scheduleId: schedule.id,
                                pendingId: insertRes.lastInsertRowId,
                                title: schedule.title,
                                amount: schedule.amount,
                                paymentType: schedule.type,
                                accountId: schedule.account_id,
                                categoryId: validCategoryId,
                                dueDate: schedule.next_due_date,
                            },
                        });
                    } catch (error) {
                        console.error("Failed to push schedule to inbox:", schedule.id, error);
                    }
                }
            });
        } catch (error) {
            console.warn('processScheduledPayments skipped safely:', error);
        } finally {
            processScheduledInFlight = null;
        }
    })();

    return processScheduledInFlight;
};

export const getPendingApprovals = async (onlyDueNow: boolean = true): Promise<PendingApproval[]> => {
    try {
        const db = await openDatabase();
        const all = await db.getAllAsync<PendingApproval>('SELECT * FROM pending_approvals ORDER BY due_date ASC');
        if (onlyDueNow) {
            const nowTime = Date.now();
            return all.filter((p) => {
                const dueTime = parseTxDate(p.due_date).getTime();
                return dueTime <= nowTime;
            });
        }
        return all;
    } catch { return []; }
};

export const approvePendingPayment = async (pendingId: number): Promise<void> => {
    const result = await runSerializedDbTransaction(async (db) => {
        const pending = await db.getFirstAsync<PendingApproval>('SELECT * FROM pending_approvals WHERE id = ?', [pendingId]);
        if (!pending) throw new Error("Pending payment not found or already processed.");

        await assertAccountExistsWithDb(
            db,
            pending.account_id,
            'The account linked to this scheduled payment no longer exists. Please update or recreate the schedule.'
        );
        const validCategoryId = await resolveValidCategoryIdWithDb(db, pending.category_id);

        await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, date) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [pending.amount, pending.type, pending.account_id, validCategoryId, pending.title, 'Approved Scheduled Payment', new Date().toISOString()]
        );

        const balanceModifier = pending.type === 'EXPENSE' ? -pending.amount : pending.amount;
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [balanceModifier, pending.account_id]);

        // If this pending approval was for a ONCE schedule, now mark the schedule completed
        if (pending.schedule_id) {
            const sched = await db.getFirstAsync<ScheduledPayment>('SELECT * FROM scheduled_payments WHERE id = ?', [pending.schedule_id]);
            if (sched) {
                const resolvedIso = getLaterIsoDate(sched.last_resolved_due_date, pending.due_date) || new Date().toISOString();
                if (sched.frequency === 'ONCE') {
                    await db.runAsync(
                        'UPDATE scheduled_payments SET is_active = 0, last_resolved_due_date = ? WHERE id = ?',
                        [resolvedIso, sched.id]
                    );
                } else {
                    await db.runAsync(
                        'UPDATE scheduled_payments SET last_resolved_due_date = ? WHERE id = ?',
                        [resolvedIso, sched.id]
                    );
                }
            }
        }

        await db.runAsync('DELETE FROM pending_approvals WHERE id = ?', [pendingId]);
        return { pending, validCategoryId };
    });

    markNotificationsResolvedByPayment({
        pendingId,
        scheduleId: result.pending.schedule_id,
        resolvedAction: 'PAID',
    }).catch(() => {});
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    if (result.pending.type === 'EXPENSE' && result.validCategoryId) {
        checkAndNotifyBudgetCrossing(result.validCategoryId).catch(() => {});
    }
};

export interface NotificationPaymentAcceptParams {
    pendingId?: number;
    scheduleId?: number;
    accountId?: number;
    categoryId?: number | null;
    title: string;
    amount: number;
    paymentType?: 'INCOME' | 'EXPENSE';
    dueDate?: string;
}

export interface NotificationPaymentAcceptResult {
    status: 'APPROVED' | 'ALREADY_PROCESSED';
    title: string;
    amount: number;
    accountId: number;
    categoryId: number | null;
    paymentType: 'INCOME' | 'EXPENSE';
    scheduleId?: number;
    pendingId?: number;
}

export const approveScheduledPaymentFromNotification = async (
    params: NotificationPaymentAcceptParams
): Promise<NotificationPaymentAcceptResult> => {
    await processScheduledPayments();

    const outcome = await runSerializedDbTransaction<NotificationPaymentAcceptResult>(async (db) => {
        const pendingRows = await db.getAllAsync<PendingApproval>(
            'SELECT * FROM pending_approvals ORDER BY due_date ASC'
        );

        let targetPending =
            params.pendingId !== undefined
                ? pendingRows.find((p) => Number(p.id) === Number(params.pendingId))
                : undefined;
        if (!targetPending && params.scheduleId !== undefined) {
            targetPending = pendingRows.find((p) => Number(p.schedule_id) === Number(params.scheduleId));
        }
        if (!targetPending) {
            targetPending = pendingRows.find(
                (p) =>
                    p.title === params.title &&
                    Math.abs(Number(p.amount) - Number(params.amount)) < 0.01
            );
        }

        if (targetPending) {
            await assertAccountExistsWithDb(
                db,
                targetPending.account_id,
                'The account linked to this scheduled payment no longer exists. Please update or recreate the schedule.'
            );
            const validCategoryId = await resolveValidCategoryIdWithDb(db, targetPending.category_id);

            await db.runAsync(
                `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, date) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                    targetPending.amount,
                    targetPending.type,
                    targetPending.account_id,
                    validCategoryId,
                    targetPending.title,
                    'Approved Scheduled Payment',
                    new Date().toISOString(),
                ]
            );

            const balanceModifier = targetPending.type === 'EXPENSE' ? -targetPending.amount : targetPending.amount;
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [
                balanceModifier,
                targetPending.account_id,
            ]);

            if (targetPending.schedule_id) {
                const sched = await db.getFirstAsync<ScheduledPayment>(
                    'SELECT * FROM scheduled_payments WHERE id = ?',
                    [targetPending.schedule_id]
                );
                if (sched) {
                    const resolvedIso =
                        getLaterIsoDate(
                            sched.last_resolved_due_date,
                            getLaterIsoDate(params.dueDate, targetPending.due_date)
                        ) || new Date().toISOString();
                    if (sched.frequency === 'ONCE') {
                        await db.runAsync(
                            'UPDATE scheduled_payments SET is_active = 0, last_resolved_due_date = ? WHERE id = ?',
                            [resolvedIso, sched.id]
                        );
                    } else {
                        await db.runAsync(
                            'UPDATE scheduled_payments SET last_resolved_due_date = ? WHERE id = ?',
                            [resolvedIso, sched.id]
                        );
                    }
                }
            }

            await db.runAsync('DELETE FROM pending_approvals WHERE id = ?', [targetPending.id]);
            return {
                status: 'APPROVED',
                title: targetPending.title,
                amount: targetPending.amount,
                accountId: targetPending.account_id,
                categoryId: validCategoryId,
                paymentType: targetPending.type,
                scheduleId: targetPending.schedule_id ?? params.scheduleId,
                pendingId: targetPending.id,
            };
        }

        if (params.scheduleId !== undefined) {
            const sched = await db.getFirstAsync<ScheduledPayment>(
                'SELECT * FROM scheduled_payments WHERE id = ?',
                [params.scheduleId]
            );

            if (sched) {
                if (isOccurrenceAlreadyResolved(sched, params.dueDate)) {
                    return {
                        status: 'ALREADY_PROCESSED',
                        title: sched.title,
                        amount: sched.amount,
                        accountId: sched.account_id,
                        categoryId: sched.category_id ?? null,
                        paymentType: sched.type,
                        scheduleId: sched.id,
                        pendingId: params.pendingId,
                    };
                }

                await assertAccountExistsWithDb(
                    db,
                    sched.account_id,
                    'The account linked to this scheduled payment no longer exists. Please update or recreate the schedule.'
                );
                const validCategoryId = await resolveValidCategoryIdWithDb(db, sched.category_id);

                await db.runAsync(
                    `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, date) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [
                        sched.amount,
                        sched.type,
                        sched.account_id,
                        validCategoryId,
                        sched.title,
                        'Approved Scheduled Payment',
                        new Date().toISOString(),
                    ]
                );

                const balanceModifier = sched.type === 'EXPENSE' ? -sched.amount : sched.amount;
                await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [
                    balanceModifier,
                    sched.account_id,
                ]);

                const resolvedIso =
                    getLaterIsoDate(sched.last_resolved_due_date, params.dueDate || sched.next_due_date) ||
                    new Date().toISOString();

                if (sched.frequency === 'ONCE') {
                    await db.runAsync(
                        'UPDATE scheduled_payments SET is_active = 0, last_resolved_due_date = ? WHERE id = ?',
                        [resolvedIso, sched.id]
                    );
                } else {
                    const nowMs = Date.now();
                    const start = parseTxDate(params.dueDate || sched.next_due_date);
                    const anchorDay = isNaN(start.getTime()) ? new Date().getDate() : start.getDate();
                    let nextDate = advanceScheduleDate(
                        isNaN(start.getTime()) ? new Date() : start,
                        sched.frequency,
                        anchorDay
                    );
                    let guard = 0;
                    while (nextDate.getTime() <= nowMs && guard < 600) {
                        nextDate = advanceScheduleDate(nextDate, sched.frequency, anchorDay);
                        guard += 1;
                    }
                    await db.runAsync(
                        'UPDATE scheduled_payments SET next_due_date = ?, last_resolved_due_date = ? WHERE id = ?',
                        [nextDate.toISOString(), resolvedIso, sched.id]
                    );
                }

                await db.runAsync('DELETE FROM pending_approvals WHERE schedule_id = ?', [sched.id]);
                return {
                    status: 'APPROVED',
                    title: sched.title,
                    amount: sched.amount,
                    accountId: sched.account_id,
                    categoryId: validCategoryId,
                    paymentType: sched.type,
                    scheduleId: sched.id,
                    pendingId: params.pendingId,
                };
            }
        }

        if (params.accountId !== undefined) {
            await assertAccountExistsWithDb(
                db,
                Number(params.accountId),
                'The account linked to this scheduled payment no longer exists. Please create a new schedule.'
            );
            const validCategoryId = await resolveValidCategoryIdWithDb(db, params.categoryId);
            const paymentType = params.paymentType || 'EXPENSE';
            const cleanAmount = isNaN(Number(params.amount)) ? 0 : Number(params.amount);

            await db.runAsync(
                `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, date) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [
                    cleanAmount,
                    paymentType,
                    Number(params.accountId),
                    validCategoryId,
                    params.title?.trim() || 'Scheduled Payment',
                    'Approved via Scheduled Payment Notification',
                    new Date().toISOString(),
                ]
            );

            const balanceModifier = paymentType === 'EXPENSE' ? -cleanAmount : cleanAmount;
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [
                balanceModifier,
                Number(params.accountId),
            ]);

            return {
                status: 'APPROVED',
                title: params.title,
                amount: cleanAmount,
                accountId: Number(params.accountId),
                categoryId: validCategoryId,
                paymentType,
                scheduleId: params.scheduleId,
                pendingId: params.pendingId,
            };
        }

        throw new Error('This scheduled payment could not be found or was deleted.');
    });

    if (outcome.status === 'APPROVED') {
        emitLedgerChange(['transactions', 'accounts']);
        triggerAutoBackupAfterTransaction();
        if (outcome.paymentType === 'EXPENSE' && outcome.categoryId) {
            checkAndNotifyBudgetCrossing(outcome.categoryId).catch(() => {});
        }
    }

    return outcome;
};

export interface NotificationPaymentSkipResult {
    status: 'SKIPPED' | 'ALREADY_PROCESSED';
    title: string;
    amount: number;
    scheduleId?: number;
    pendingId?: number;
}

export const skipScheduledPaymentFromNotification = async (
    params: NotificationPaymentAcceptParams
): Promise<NotificationPaymentSkipResult> => {
    await processScheduledPayments();

    const outcome = await runSerializedDbTransaction<NotificationPaymentSkipResult>(async (db) => {
        const pendingRows = await db.getAllAsync<PendingApproval>(
            'SELECT * FROM pending_approvals ORDER BY due_date ASC'
        );

        let targetPending =
            params.pendingId !== undefined
                ? pendingRows.find((p) => Number(p.id) === Number(params.pendingId))
                : undefined;
        if (!targetPending && params.scheduleId !== undefined) {
            targetPending = pendingRows.find((p) => Number(p.schedule_id) === Number(params.scheduleId));
        }
        if (!targetPending) {
            targetPending = pendingRows.find(
                (p) =>
                    p.title === params.title &&
                    Math.abs(Number(p.amount) - Number(params.amount)) < 0.01
            );
        }

        if (targetPending) {
            if (targetPending.schedule_id) {
                const sched = await db.getFirstAsync<ScheduledPayment>(
                    'SELECT * FROM scheduled_payments WHERE id = ?',
                    [targetPending.schedule_id]
                );
                if (sched) {
                    const resolvedIso =
                        getLaterIsoDate(
                            sched.last_resolved_due_date,
                            getLaterIsoDate(params.dueDate, targetPending.due_date)
                        ) || new Date().toISOString();
                    if (sched.frequency === 'ONCE') {
                        await db.runAsync(
                            'UPDATE scheduled_payments SET is_active = 0, last_resolved_due_date = ? WHERE id = ?',
                            [resolvedIso, sched.id]
                        );
                    } else {
                        await db.runAsync(
                            'UPDATE scheduled_payments SET last_resolved_due_date = ? WHERE id = ?',
                            [resolvedIso, sched.id]
                        );
                    }
                }
            }
            await db.runAsync('DELETE FROM pending_approvals WHERE id = ?', [targetPending.id]);
            return {
                status: 'SKIPPED',
                title: targetPending.title,
                amount: targetPending.amount,
                scheduleId: targetPending.schedule_id ?? params.scheduleId,
                pendingId: targetPending.id,
            };
        }

        if (params.scheduleId !== undefined) {
            const sched = await db.getFirstAsync<ScheduledPayment>(
                'SELECT * FROM scheduled_payments WHERE id = ?',
                [params.scheduleId]
            );
            if (!sched) {
                return {
                    status: 'ALREADY_PROCESSED',
                    title: params.title,
                    amount: Number(params.amount),
                    scheduleId: params.scheduleId,
                    pendingId: params.pendingId,
                };
            }

            if (isOccurrenceAlreadyResolved(sched, params.dueDate)) {
                return {
                    status: 'ALREADY_PROCESSED',
                    title: sched.title,
                    amount: sched.amount,
                    scheduleId: sched.id,
                    pendingId: params.pendingId,
                };
            }

            const resolvedIso =
                getLaterIsoDate(sched.last_resolved_due_date, params.dueDate || sched.next_due_date) ||
                new Date().toISOString();
            if (sched.frequency === 'ONCE') {
                await db.runAsync(
                    'UPDATE scheduled_payments SET is_active = 0, last_resolved_due_date = ? WHERE id = ?',
                    [resolvedIso, sched.id]
                );
            } else {
                const nowMs = Date.now();
                const start = parseTxDate(params.dueDate || sched.next_due_date);
                const anchorDay = isNaN(start.getTime()) ? new Date().getDate() : start.getDate();
                let nextDate = advanceScheduleDate(
                    isNaN(start.getTime()) ? new Date() : start,
                    sched.frequency,
                    anchorDay
                );
                let guard = 0;
                while (nextDate.getTime() <= nowMs && guard < 600) {
                    nextDate = advanceScheduleDate(nextDate, sched.frequency, anchorDay);
                    guard += 1;
                }
                await db.runAsync(
                    'UPDATE scheduled_payments SET next_due_date = ?, last_resolved_due_date = ? WHERE id = ?',
                    [nextDate.toISOString(), resolvedIso, sched.id]
                );
            }

            await db.runAsync('DELETE FROM pending_approvals WHERE schedule_id = ?', [sched.id]);
            return {
                status: 'SKIPPED',
                title: sched.title,
                amount: sched.amount,
                scheduleId: sched.id,
                pendingId: params.pendingId,
            };
        }

        return {
            status: 'SKIPPED',
            title: params.title,
            amount: Number(params.amount),
            scheduleId: params.scheduleId,
            pendingId: params.pendingId,
        };
    });

    if (outcome.status === 'SKIPPED') {
        emitLedgerChange(['transactions', 'activity']);
    }

    return outcome;
};

export const rejectPendingPayment = async (pendingId: number): Promise<void> => {
    const pending = await runSerializedDbTransaction(async (db) => {
        const row = await db.getFirstAsync<PendingApproval>('SELECT * FROM pending_approvals WHERE id = ?', [pendingId]);
        if (row && row.schedule_id) {
            const sched = await db.getFirstAsync<ScheduledPayment>('SELECT * FROM scheduled_payments WHERE id = ?', [row.schedule_id]);
            if (sched) {
                const resolvedIso = getLaterIsoDate(sched.last_resolved_due_date, row.due_date) || new Date().toISOString();
                if (sched.frequency === 'ONCE') {
                    await db.runAsync(
                        'UPDATE scheduled_payments SET is_active = 0, last_resolved_due_date = ? WHERE id = ?',
                        [resolvedIso, sched.id]
                    );
                } else {
                    await db.runAsync(
                        'UPDATE scheduled_payments SET last_resolved_due_date = ? WHERE id = ?',
                        [resolvedIso, sched.id]
                    );
                }
            }
        }
        await db.runAsync('DELETE FROM pending_approvals WHERE id = ?', [pendingId]);
        return row;
    });
    if (pending) {
        markNotificationsResolvedByPayment({
            pendingId,
            scheduleId: pending.schedule_id,
            resolvedAction: 'SKIPPED',
        }).catch(() => {});
    }
};

export const snoozePendingApproval = async (pendingId: number, newDueDate: string): Promise<PendingApproval | null> => {
    const { pending, updated } = await runSerializedDbTransaction(async (db) => {
        const row = await db.getFirstAsync<PendingApproval>('SELECT * FROM pending_approvals WHERE id = ?', [pendingId]);
        await db.runAsync('UPDATE pending_approvals SET due_date = ? WHERE id = ?', [newDueDate, pendingId]);
        if (row && row.schedule_id) {
            // Also update parent schedule's next_due_date and ensure it is active (not marked completed)
            await db.runAsync(
                'UPDATE scheduled_payments SET next_due_date = ?, is_active = 1 WHERE id = ?',
                [newDueDate, row.schedule_id]
            );
        }
        const nextRow = await db.getFirstAsync<PendingApproval>('SELECT * FROM pending_approvals WHERE id = ?', [pendingId]);
        return { pending: row, updated: nextRow ?? null };
    });
    if (pending) {
        markNotificationsResolvedByPayment({
            pendingId,
            scheduleId: pending.schedule_id,
            resolvedAction: 'SNOOZED_1H',
        }).catch(() => {});
    }
    return updated;
};

export const delayScheduledPayment = async (scheduleId: number, newDueDate: string): Promise<ScheduledPayment | null> => {
    return runSerializedDbTransaction(async (db) => {
        await db.runAsync('UPDATE scheduled_payments SET next_due_date = ?, is_active = 1 WHERE id = ?', [newDueDate, scheduleId]);
        // Also update any pending approvals associated with this schedule if present
        await db.runAsync('UPDATE pending_approvals SET due_date = ? WHERE schedule_id = ?', [newDueDate, scheduleId]).catch(() => {});
        return (await db.getFirstAsync<ScheduledPayment>('SELECT * FROM scheduled_payments WHERE id = ?', [scheduleId])) ?? null;
    });
};

// ==========================================
// --- UTILITY ---
// ==========================================

export const factoryResetDatabase = async (): Promise<void> => {
    const db = await openDatabase();
    await db.execAsync('PRAGMA foreign_keys = OFF;');

    try {
        // Wipe local receipt images referenced by transactions & offline split expenses
        const txRows = await db.getAllAsync<{ image_uri: string | null }>(
            'SELECT image_uri FROM transactions WHERE image_uri IS NOT NULL'
        ).catch(() => []);
        for (const tx of txRows) {
            if (tx.image_uri) await deleteOldImageSafely(tx.image_uri);
        }

        const splitRows = await db.getAllAsync<{ receipt_uri: string | null }>(
            'SELECT receipt_uri FROM local_split_expenses WHERE receipt_uri IS NOT NULL'
        ).catch(() => []);
        for (const split of splitRows) {
            if (split.receipt_uri) await deleteOldImageSafely(split.receipt_uri);
        }

        // Drop all ledger, schedule, recycle bin, and offline split tables + reset schema version
        await db.execAsync(`
            DROP TABLE IF EXISTS pending_approvals;
            DROP TABLE IF EXISTS scheduled_payments;
            DROP TABLE IF EXISTS transactions;
            DROP TABLE IF EXISTS balance_adjustments;
            DROP TABLE IF EXISTS activity_logs;
            DROP TABLE IF EXISTS recycle_bin;
            DROP TABLE IF EXISTS category_budgets;
            DROP TABLE IF EXISTS merchant_rules;
            DROP TABLE IF EXISTS local_split_settlements;
            DROP TABLE IF EXISTS local_split_expense_splits;
            DROP TABLE IF EXISTS local_split_expenses;
            DROP TABLE IF EXISTS local_split_members;
            DROP TABLE IF EXISTS local_split_groups;
            DROP TABLE IF EXISTS accounts;
            DROP TABLE IF EXISTS categories;
            PRAGMA user_version = 0;
        `);
    } finally {
        await db.execAsync('PRAGMA foreign_keys = ON;').catch(() => {});
    }

    // Reset cached DB connection/init state so initializeDatabase() recreates fresh schema immediately
    await resetDatabaseConnection();
    await initializeDatabase();

    await AsyncStorage.multiRemove([
        '@account_order',
        CATEGORY_CUSTOM_ORDER_KEY,
        '@predefined_categories_v2_initialized',
        CLOUD_SPLIT_LINKS_STORAGE_KEY,
        LOCAL_SPLIT_EXTRA_TX_LINKS_KEY,
    ]).catch(() => {});
    await setupDefaultCategories();

    emitLedgerChange('all');
};

export { setupDefaultCategories } from './defaultCategories';

// ==========================================
// --- BUDGET MANAGEMENT OPERATIONS ---
// ==========================================

export const getCategoryBudgets = async (period?: BudgetPeriod): Promise<CategoryBudget[]> => {
    try {
        const db = await openDatabase();
        if (period) {
            return await db.getAllAsync<CategoryBudget>(
                `SELECT b.id, b.category_id, b.amount, b.period, b.created_at,
                        c.name as category_name, c.icon as category_icon, c.color as category_color
                 FROM category_budgets b
                 JOIN categories c ON b.category_id = c.id
                 WHERE b.period = ?
                 ORDER BY b.amount DESC, c.name ASC`,
                [period]
            );
        }
        return await db.getAllAsync<CategoryBudget>(
            `SELECT b.id, b.category_id, b.amount, b.period, b.created_at,
                    c.name as category_name, c.icon as category_icon, c.color as category_color
             FROM category_budgets b
             JOIN categories c ON b.category_id = c.id
             ORDER BY b.period ASC, b.amount DESC, c.name ASC`
        );
    } catch (e) {
        console.error("Error fetching category budgets:", e);
        return [];
    }
};

export const setCategoryBudget = async (categoryId: number, amount: number, period: BudgetPeriod): Promise<void> => {
    if (!categoryId || isNaN(amount) || amount <= 0) {
        throw new Error("Please select a category and enter a budget amount greater than 0.");
    }
    const db = await openDatabase();
    await db.runAsync(
        `INSERT INTO category_budgets (category_id, amount, period)
         VALUES (?, ?, ?)
         ON CONFLICT(category_id, period) DO UPDATE SET amount = excluded.amount`,
        [Number(categoryId), Number(amount), period]
    );
};

export const deleteCategoryBudget = async (id: number): Promise<void> => {
    if (!id) return;
    const db = await openDatabase();
    await db.runAsync('DELETE FROM category_budgets WHERE id = ?', [id]);
};

export const getBudgetProgress = async (
    period: BudgetPeriod = 'MONTHLY',
    refDate: Date = new Date()
): Promise<{ summary: BudgetPeriodSummary; items: CategoryBudgetProgress[] }> => {
    try {
        const budgets = await getCategoryBudgets(period);
        if (budgets.length === 0) {
            return {
                summary: {
                    period,
                    totalBudget: 0,
                    totalSpent: 0,
                    remaining: 0,
                    percentage: 0,
                    isOverBudget: false,
                    budgetsCount: 0,
                    overBudgetCount: 0,
                },
                items: [],
            };
        }

        // Calculate cycle boundaries
        let startDate: Date;
        let endDate: Date;

        const currentYear = refDate.getFullYear();
        const currentMonth = refDate.getMonth();
        const currentDate = refDate.getDate();

        if (period === 'WEEKLY') {
            const dayOfWeek = refDate.getDay();
            const distToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
            startDate = new Date(currentYear, currentMonth, currentDate + distToMonday, 0, 0, 0, 0);
            endDate = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + 6, 23, 59, 59, 999);
        } else if (period === 'YEARLY') {
            startDate = new Date(currentYear, 0, 1, 0, 0, 0, 0);
            endDate = new Date(currentYear, 11, 31, 23, 59, 59, 999);
        } else {
            // MONTHLY
            startDate = new Date(currentYear, currentMonth, 1, 0, 0, 0, 0);
            endDate = new Date(currentYear, currentMonth + 1, 0, 23, 59, 59, 999);
        }

        // Query only budgeted expense rows (avoids loading notes/receipts/transfers and avoids sorting full history)
        const db = await openDatabase();
        const categoryIds = Array.from(new Set(budgets.map(b => b.category_id)));
        const placeholders = categoryIds.map(() => '?').join(',');
        const expenseRows = await db.getAllAsync<{ category_id: number; amount: number; date: string }>(
            `SELECT category_id, amount, date
             FROM transactions
             WHERE category_id IN (${placeholders})
               AND type IN ('EXPENSE', 'DEBIT', 'expense', 'debit')`,
            categoryIds
        );

        const startMs = startDate.getTime();
        const endMs = endDate.getTime();
        const spentByCategory: Record<number, number> = {};
        for (const tx of expenseRows) {
            const txMs = parseTxDate(tx.date).getTime();
            if (!isNaN(txMs) && txMs >= startMs && txMs <= endMs) {
                spentByCategory[tx.category_id] = (spentByCategory[tx.category_id] || 0) + Math.abs(Number(tx.amount) || 0);
            }
        }

        let totalBudget = 0;
        let totalSpent = 0;
        let overBudgetCount = 0;

        const items: CategoryBudgetProgress[] = budgets.map(b => {
            const spent = spentByCategory[b.category_id] || 0;
            const remaining = Math.max(0, b.amount - spent);
            const percentage = b.amount > 0 ? (spent / b.amount) * 100 : 0;
            const isOverBudget = spent > b.amount;

            totalBudget += b.amount;
            totalSpent += spent;
            if (isOverBudget) overBudgetCount++;

            return {
                id: b.id,
                category_id: b.category_id,
                category_name: b.category_name || 'Category',
                category_icon: b.category_icon,
                category_color: b.category_color,
                amount: b.amount,
                period: b.period,
                spent,
                remaining,
                percentage,
                isOverBudget,
            };
        });

        const overallPercentage = totalBudget > 0 ? (totalSpent / totalBudget) * 100 : 0;
        const overallRemaining = Math.max(0, totalBudget - totalSpent);
        const isOverallOverBudget = totalSpent > totalBudget;

        const summary: BudgetPeriodSummary = {
            period,
            totalBudget,
            totalSpent,
            remaining: overallRemaining,
            percentage: overallPercentage,
            isOverBudget: isOverallOverBudget,
            budgetsCount: budgets.length,
            overBudgetCount,
        };

        return { summary, items };
    } catch (e) {
        console.error("Error computing budget progress:", e);
        return {
            summary: {
                period,
                totalBudget: 0,
                totalSpent: 0,
                remaining: 0,
                percentage: 0,
                isOverBudget: false,
                budgetsCount: 0,
                overBudgetCount: 0,
            },
            items: [],
        };
    }
};

// ==========================================
// --- GROUP TO LOCAL IOU SYNC OPERATIONS ---
// ==========================================

export interface GroupIouSyncResult {
    accountId: number;
    accountName: string;
    previousBalance: number;
    newBalance: number;
    direction: 'THEY_OWE_YOU' | 'YOU_OWE_THEM';
    amountAdded: number;
    transactionId?: number | null;
    transactionIds?: number[];
}

export const syncGroupBalanceToLocalIou = async (
    personName: string,
    amount: number,
    direction: 'THEY_OWE_YOU' | 'YOU_OWE_THEM',
    groupName: string,
    sourceAccountId?: number | null,
    sourceAllocations?: AccountAllocation[] | null,
    targetIouAccountId?: number | null
): Promise<GroupIouSyncResult> => {
    if (!personName || isNaN(amount) || amount <= 0) {
        throw new Error('Invalid person name or amount for IOU sync.');
    }
    const safeAmount = Math.round(amount * 100) / 100;
    const cleanSourceAccountId =
        direction === 'THEY_OWE_YOU' && sourceAccountId && sourceAccountId > 0
            ? Number(sourceAccountId)
            : null;
    const hasExplicitAllocations = Boolean(
        direction === 'THEY_OWE_YOU' && sourceAllocations && sourceAllocations.length > 0
    );
    const effectiveSources: AccountAllocation[] =
        direction === 'THEY_OWE_YOU'
            ? normalizeAllocations(safeAmount, sourceAllocations, cleanSourceAccountId)
            : [];
    if (hasExplicitAllocations) {
        const allocSum = round2(effectiveSources.reduce((s, a) => s + a.amount, 0));
        if (Math.abs(allocSum - safeAmount) > 0.01) {
            throw new Error(
                `Account split total (${allocSum.toFixed(2)}) must equal ${safeAmount.toFixed(2)}.`
            );
        }
    }
    const isMultiSource = direction === 'THEY_OWE_YOU' && effectiveSources.length > 1;
    const effectiveSingleSourceId =
        direction === 'THEY_OWE_YOU' && effectiveSources.length === 1
            ? effectiveSources[0].accountId
            : null;

    const syncResult = await runSerializedDbTransaction<GroupIouSyncResult>(async (db) => {
        const cleanName = personName.trim();
        let matchedAcc: Account | null = null;

        // 1. Prefer explicit user-selected or linked existing IOU account ID
        if (targetIouAccountId && Number(targetIouAccountId) > 0) {
            matchedAcc = await db.getFirstAsync<Account>(
                "SELECT * FROM accounts WHERE id = ? AND type = 'IOU' LIMIT 1;",
                [Number(targetIouAccountId)]
            );
        }

        // 2. Fast exact case-insensitive lookup (preserves existing DB behavior & mocks)
        if (!matchedAcc) {
            const exactAccs = await db.getAllAsync<Account>(
                "SELECT * FROM accounts WHERE type = 'IOU' AND LOWER(name) = LOWER(?) LIMIT 1;",
                [cleanName]
            );
            if (exactAccs.length > 0) {
                matchedAcc = exactAccs[0];
            }
        }

        // 3. Fallback: collapsed-whitespace / stripped "(IOU)" suffix safe unique match
        if (!matchedAcc) {
            const allIouAccs = await db.getAllAsync<Account>(
                "SELECT * FROM accounts WHERE type = 'IOU';"
            );
            matchedAcc = findExactIouAccountMatch(cleanName, allIouAccs);
        }

        let accountId: number;
        let resolvedName = cleanName;
        let prevBal = 0;
        let newBal = 0;
        const targetDelta = direction === 'THEY_OWE_YOU' ? safeAmount : -safeAmount;

        if (matchedAcc) {
            accountId = matchedAcc.id;
            resolvedName = matchedAcc.name;
            prevBal = matchedAcc.balance;
        } else {
            prevBal = 0;
            const insertRes = await db.runAsync(
                'INSERT INTO accounts (name, type, balance, initial_balance, currency) VALUES (?, ?, 0, 0, ?);',
                [cleanName, 'IOU', 'INR']
            );
            accountId = insertRes.lastInsertRowId;
        }

        const nowIso = new Date().toISOString();
        const note = `Synced from Group: ${groupName}`;
        const splitNote = `${note} [Account Split]`;
        const title = direction === 'THEY_OWE_YOU'
            ? `${resolvedName} owes you`
            : `You owe ${resolvedName}`;

        // Check for any existing synced transactions for this exact person and group
        const rawSyncTxs = await db.getAllAsync<Transaction>(
            `SELECT * FROM transactions 
             WHERE (account_id = ? OR to_account_id = ?)
               AND notes LIKE ?
             ORDER BY id ASC;`,
            [accountId, accountId, `%Synced from Group: ${groupName}%`]
        );
        // Prevent substring collisions (e.g. group "Goa" matching "Goa Trip")
        const existingSyncTxs = rawSyncTxs.filter((tx) => isExactGroupSyncNote(tx.notes, groupName));

        let syncTxId: number | null = null;
        let syncTxIds: number[] = [];

        if (isMultiSource) {
            const normalizePairKey = (accId: number, amt: number) => `${accId}:${round2(amt).toFixed(2)}`;
            const targetKeys = effectiveSources.map((s) => normalizePairKey(s.accountId, s.amount)).sort();
            const existingKeys = existingSyncTxs
                .map((t) => normalizePairKey(t.account_id, t.amount))
                .sort();
            const allAlreadyMatch =
                existingSyncTxs.length === effectiveSources.length &&
                existingSyncTxs.every(
                    (t) => txAffectsBalance(t) && t.type === 'TRANSFER' && t.to_account_id === accountId
                ) &&
                targetKeys.every((k, i) => k === existingKeys[i]);

            if (allAlreadyMatch) {
                return {
                    accountId,
                    accountName: resolvedName,
                    previousBalance: prevBal,
                    newBalance: prevBal,
                    direction,
                    amountAdded: 0,
                    transactionId: existingSyncTxs[0]?.id ?? null,
                    transactionIds: existingSyncTxs.map((t) => t.id),
                };
            }

            let oldDelta = 0;
            const primaryTx = existingSyncTxs[0] ?? null;
            for (let i = 0; i < existingSyncTxs.length; i++) {
                const txRow = existingSyncTxs[i];
                const txAffects = txAffectsBalance(txRow);
                const isSplitSlice = Boolean(txRow.notes?.includes('[Account Split]'));
                if (i === 0 || isSplitSlice) {
                    const rowDir =
                        txRow.type === 'EXPENSE' && txRow.account_id === accountId
                            ? 'YOU_OWE_THEM'
                            : 'THEY_OWE_YOU';
                    if (txAffects) {
                        oldDelta += rowDir === 'THEY_OWE_YOU' ? txRow.amount : -txRow.amount;
                    }
                }
                if (
                    txAffects &&
                    txRow.type === 'TRANSFER' &&
                    txRow.to_account_id === accountId &&
                    txRow.account_id &&
                    txRow.account_id !== accountId
                ) {
                    await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?;', [txRow.amount, txRow.account_id]);
                }
                if (i > 0) {
                    await db.runAsync('DELETE FROM transactions WHERE id = ?;', [txRow.id]);
                }
            }

            newBal = parseFloat((prevBal - oldDelta + targetDelta).toFixed(2));
            await db.runAsync('UPDATE accounts SET balance = ? WHERE id = ?;', [newBal, accountId]);
            if (Math.abs(newBal - prevBal) > 0.001) {
                await insertActivityLogWithDb(db, {
                    category: 'BALANCE',
                    action: 'GROUP_IOU_SYNCED',
                    title: `Synced group IOU "${resolvedName}"`,
                    details: `${primaryTx ? 'Updated' : 'Imported'} from CleverSplit group "${groupName}" across ${effectiveSources.length} accounts.`,
                    accountId,
                    accountName: resolvedName,
                    previousValue: String(prevBal),
                    newValue: String(newBal),
                    delta: round2(newBal - prevBal),
                    source: 'CleverSplit Sync',
                });
            }

            for (let i = 0; i < effectiveSources.length; i++) {
                const slice = effectiveSources[i];
                await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?;', [slice.amount, slice.accountId]);
                const srcRow = await db.getFirstAsync<{ name: string; balance: number }>(
                    'SELECT name, balance FROM accounts WHERE id = ?;',
                    [slice.accountId]
                );
                if (srcRow) {
                    await insertActivityLogWithDb(db, {
                        category: 'BALANCE',
                        action: 'GROUP_IOU_SOURCE_DEDUCTED',
                        title: `Lent ${slice.amount} to ${resolvedName}`,
                        details: `Transferred from "${srcRow.name}" for CleverSplit group "${groupName}".`,
                        accountId: slice.accountId,
                        accountName: srcRow.name,
                        previousValue: String(round2(srcRow.balance + slice.amount)),
                        newValue: String(srcRow.balance),
                        delta: round2(-slice.amount),
                        source: 'CleverSplit Sync',
                    });
                }

                if (i === 0 && primaryTx) {
                    await db.runAsync(
                        `UPDATE transactions 
                         SET amount = ?, type = 'TRANSFER', account_id = ?, to_account_id = ?, title = ?, notes = ?, date = ?, affects_balance = 1
                         WHERE id = ?;`,
                        [slice.amount, slice.accountId, accountId, title, splitNote, nowIso, primaryTx.id]
                    );
                    syncTxIds.push(primaryTx.id);
                } else {
                    const insRes = await db.runAsync(
                        `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, date)
                         VALUES (?, 'TRANSFER', ?, ?, NULL, ?, ?, NULL, ?);`,
                        [slice.amount, slice.accountId, accountId, title, splitNote, nowIso]
                    );
                    syncTxIds.push(insRes.lastInsertRowId);
                }
            }
            syncTxId = syncTxIds[0] ?? null;
        } else if (existingSyncTxs.length > 0) {
            // Self-heal: If previous runs created duplicate entries or multi-account split slices,
            // remove all extras and refund any bank/cash source deduction they carried.
            const primaryTx = existingSyncTxs[0];
            syncTxId = primaryTx.id;
            syncTxIds = [primaryTx.id];
            let extraSplitDelta = 0;
            for (let i = 1; i < existingSyncTxs.length; i++) {
                const dupTx = existingSyncTxs[i];
                const dupAffects = txAffectsBalance(dupTx);
                if (dupAffects && dupTx.notes?.includes('[Account Split]')) {
                    const dupDir =
                        dupTx.type === 'EXPENSE' && dupTx.account_id === accountId
                            ? 'YOU_OWE_THEM'
                            : 'THEY_OWE_YOU';
                    extraSplitDelta += dupDir === 'THEY_OWE_YOU' ? dupTx.amount : -dupTx.amount;
                }
                if (
                    dupAffects &&
                    dupTx.type === 'TRANSFER' &&
                    dupTx.to_account_id === accountId &&
                    dupTx.account_id &&
                    dupTx.account_id !== accountId
                ) {
                    await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?;', [dupTx.amount, dupTx.account_id]);
                }
                await db.runAsync('DELETE FROM transactions WHERE id = ?;', [dupTx.id]);
            }

            const oldAmount = primaryTx.amount;
            const oldAffects = txAffectsBalance(primaryTx);
            const oldDirection = (primaryTx.type === 'EXPENSE' && primaryTx.account_id === accountId)
                ? 'YOU_OWE_THEM'
                : 'THEY_OWE_YOU';
            const oldDelta =
                (oldAffects ? (oldDirection === 'THEY_OWE_YOU' ? oldAmount : -oldAmount) : 0) +
                extraSplitDelta;
            const prevSourceAccountId =
                primaryTx.type === 'TRANSFER' &&
                primaryTx.to_account_id === accountId &&
                primaryTx.account_id &&
                primaryTx.account_id !== accountId
                    ? primaryTx.account_id
                    : null;

            const alreadyMatchesSource =
                direction === 'YOU_OWE_THEM' ||
                !effectiveSingleSourceId ||
                prevSourceAccountId === effectiveSingleSourceId;

            if (oldAffects && oldAmount === safeAmount && oldDirection === direction && existingSyncTxs.length === 1 && alreadyMatchesSource) {
                // Exactly matches, already synced! Do not duplicate balance or transactions!
                return {
                    accountId,
                    accountName: resolvedName,
                    previousBalance: prevBal,
                    newBalance: prevBal,
                    direction,
                    amountAdded: 0,
                    transactionId: syncTxId,
                    transactionIds: syncTxIds,
                };
            }

            // If updating only direction/amount and caller didn't supply sourceAccountId, preserve any existing bank link
            const resolvedSourceAccountId =
                direction === 'THEY_OWE_YOU'
                    ? (effectiveSingleSourceId ?? prevSourceAccountId)
                    : null;

            // Reverse prior real bank/cash deduction if one existed and previously affected balances
            if (prevSourceAccountId && oldAffects) {
                await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?;', [oldAmount, prevSourceAccountId]);
            }
            // Apply new bank/cash deduction when transferring loan principal from personal account
            if (direction === 'THEY_OWE_YOU' && resolvedSourceAccountId) {
                await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?;', [safeAmount, resolvedSourceAccountId]);
            }

            // Adjust IOU balance: remove oldDelta and apply targetDelta
            newBal = parseFloat((prevBal - oldDelta + targetDelta).toFixed(2));
            await db.runAsync('UPDATE accounts SET balance = ? WHERE id = ?;', [newBal, accountId]);
            if (Math.abs(newBal - prevBal) > 0.001) {
                await insertActivityLogWithDb(db, {
                    category: 'BALANCE',
                    action: 'GROUP_IOU_SYNCED',
                    title: `Synced group IOU "${resolvedName}"`,
                    details: `Updated from CleverSplit group "${groupName}".`,
                    accountId,
                    accountName: resolvedName,
                    previousValue: String(prevBal),
                    newValue: String(newBal),
                    delta: round2(newBal - prevBal),
                    source: 'CleverSplit Sync',
                });
            }

            // Update primary transaction with correct amount, type, direction, and affects_balance = 1
            if (direction === 'THEY_OWE_YOU') {
                const txFromId = resolvedSourceAccountId ?? accountId;
                await db.runAsync(
                    `UPDATE transactions 
                     SET amount = ?, type = 'TRANSFER', account_id = ?, to_account_id = ?, title = ?, notes = ?, date = ?, affects_balance = 1
                     WHERE id = ?;`,
                    [safeAmount, txFromId, accountId, title, note, nowIso, primaryTx.id]
                );
            } else {
                await db.runAsync(
                    `UPDATE transactions 
                     SET amount = ?, type = 'EXPENSE', account_id = ?, to_account_id = NULL, title = ?, notes = ?, date = ?, affects_balance = 1
                     WHERE id = ?;`,
                    [safeAmount, accountId, title, note, nowIso, primaryTx.id]
                );
            }
        } else {
            // First-time sync of this group debt to this IOU account
            newBal = parseFloat((prevBal + targetDelta).toFixed(2));
            await db.runAsync('UPDATE accounts SET balance = ? WHERE id = ?;', [newBal, accountId]);
            await insertActivityLogWithDb(db, {
                category: 'BALANCE',
                action: 'GROUP_IOU_SYNCED',
                title: `Synced group IOU "${resolvedName}"`,
                details: `Imported from CleverSplit group "${groupName}".`,
                accountId,
                accountName: resolvedName,
                previousValue: String(prevBal),
                newValue: String(newBal),
                delta: round2(newBal - prevBal),
                source: 'CleverSplit Sync',
            });

            if (direction === 'THEY_OWE_YOU') {
                if (effectiveSingleSourceId) {
                    // Money lent from personal account to friend's IOU account
                    await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?;', [safeAmount, effectiveSingleSourceId]);
                    const srcRow = await db.getFirstAsync<{ name: string; balance: number }>(
                        'SELECT name, balance FROM accounts WHERE id = ?;',
                        [effectiveSingleSourceId]
                    );
                    if (srcRow) {
                        await insertActivityLogWithDb(db, {
                            category: 'BALANCE',
                            action: 'GROUP_IOU_SOURCE_DEDUCTED',
                            title: `Lent ${safeAmount} to ${resolvedName}`,
                            details: `Transferred from "${srcRow.name}" for CleverSplit group "${groupName}".`,
                            accountId: effectiveSingleSourceId,
                            accountName: srcRow.name,
                            previousValue: String(round2(srcRow.balance + safeAmount)),
                            newValue: String(srcRow.balance),
                            delta: round2(-safeAmount),
                            source: 'CleverSplit Sync',
                        });
                    }
                    const insRes = await db.runAsync(
                        `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, date)
                         VALUES (?, 'TRANSFER', ?, ?, NULL, ?, ?, NULL, ?);`,
                        [safeAmount, effectiveSingleSourceId, accountId, title, note, nowIso]
                    );
                    syncTxId = insRes.lastInsertRowId;
                } else {
                    // Standalone IOU ledger sync (no personal bank/cash deduction)
                    const insRes = await db.runAsync(
                        `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, date)
                         VALUES (?, 'TRANSFER', ?, ?, NULL, ?, ?, NULL, ?);`,
                        [safeAmount, accountId, accountId, title, note, nowIso]
                    );
                    syncTxId = insRes.lastInsertRowId;
                }
            } else {
                // You owe friend: recorded as EXPENSE on the friend's IOU account
                const insRes = await db.runAsync(
                    `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, date)
                     VALUES (?, 'EXPENSE', ?, NULL, NULL, ?, ?, NULL, ?);`,
                    [safeAmount, accountId, title, note, nowIso]
                );
                syncTxId = insRes.lastInsertRowId;
            }
            syncTxIds = syncTxId ? [syncTxId] : [];
        }

        return {
            accountId,
            accountName: resolvedName,
            previousBalance: prevBal,
            newBalance: newBal,
            direction,
            amountAdded: safeAmount,
            transactionId: syncTxId,
            transactionIds: syncTxIds,
        };
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    return syncResult;
};

export const syncMultipleGroupBalancesToLocalIou = async (
    items: {
        personName: string;
        amount: number;
        direction: 'THEY_OWE_YOU' | 'YOU_OWE_THEM';
        groupName?: string;
        sourceAccountId?: number | null;
        sourceAllocations?: AccountAllocation[] | null;
        targetIouAccountId?: number | null;
    }[],
    groupName: string,
    defaultSourceAccountId?: number | null
): Promise<GroupIouSyncResult[]> => {
    const results: GroupIouSyncResult[] = [];
    for (const item of items) {
        if (item.amount > 0 && item.personName) {
            const itemGroupName = item.groupName?.trim() || groupName;
            const hasAlloc = item.direction === 'THEY_OWE_YOU' && item.sourceAllocations && item.sourceAllocations.length > 0;
            const resolvedSource =
                item.direction === 'THEY_OWE_YOU' && !hasAlloc
                    ? (item.sourceAccountId ?? defaultSourceAccountId ?? null)
                    : null;
            const res = hasAlloc
                ? await syncGroupBalanceToLocalIou(
                    item.personName,
                    item.amount,
                    item.direction,
                    itemGroupName,
                    null,
                    item.sourceAllocations,
                    item.targetIouAccountId ?? null
                )
                : await syncGroupBalanceToLocalIou(
                    item.personName,
                    item.amount,
                    item.direction,
                    itemGroupName,
                    resolvedSource,
                    null,
                    item.targetIouAccountId ?? null
                );
            results.push(res);
        }
    }
    return results;
};
/**
 * Purges transactions for an IOU account up to and including the latest settlement (or a given cutoff date),
 * WITHOUT modifying any account balances.
 * This preserves the exact current balances across all accounts while cleaning past settlement history.
 */
export const clearIouTransactionsUpToSettlement = async (
    iouAccountId: number,
    cutoffDate?: string
): Promise<{ count: number; cutoffDate: string | null }> => {
    if (!iouAccountId || isNaN(iouAccountId)) throw new Error("Invalid account ID.");
    const res = await runSerializedDbTransaction(async (db) => {
        let finalCutoffDate = cutoffDate;
        if (!finalCutoffDate) {
            // Find the most recent settlement transaction for this IOU account
            const latestSettlement = await db.getFirstAsync<Transaction>(
                `SELECT * FROM transactions 
                 WHERE (account_id = ? OR to_account_id = ?) 
                   AND (type = 'TRANSFER' AND (account_id = ? OR LOWER(title) LIKE '%settle%'))
                 ORDER BY date DESC, id DESC LIMIT 1`,
                [iouAccountId, iouAccountId, iouAccountId]
            );
            if (!latestSettlement) {
                return { count: 0, cutoffDate: null };
            }
            finalCutoffDate = latestSettlement.date;
        }

        const txsToDelete = await db.getAllAsync<Transaction>(
            `SELECT * FROM transactions 
             WHERE (account_id = ? OR to_account_id = ?) 
               AND date <= ?`,
            [iouAccountId, iouAccountId, finalCutoffDate]
        );

        for (const tx of txsToDelete) {
            if (tx.image_uri) {
                await deleteOldImageSafely(tx.image_uri);
            }
        }

        const delRes = await db.runAsync(
            `DELETE FROM transactions 
             WHERE (account_id = ? OR to_account_id = ?) 
               AND date <= ?`,
            [iouAccountId, iouAccountId, finalCutoffDate]
        );

        const cutoffMs = parseTxDate(finalCutoffDate).getTime();
        const existingAdjs = await db.getAllAsync<BalanceAdjustment>(
            'SELECT * FROM balance_adjustments WHERE account_id = ?',
            [iouAccountId]
        );
        for (const adj of existingAdjs) {
            if (parseTxDate(adj.date).getTime() <= cutoffMs) {
                await db.runAsync('DELETE FROM balance_adjustments WHERE id = ?', [adj.id]);
            }
        }

        // Preserve current balance as the new opening balance baseline for this cleaned ledger
        await db.runAsync('UPDATE accounts SET initial_balance = balance WHERE id = ?', [iouAccountId]);
        return { count: delRes.changes, cutoffDate: finalCutoffDate };
    });
    if (res.cutoffDate !== null) {
        emitLedgerChange(['transactions', 'accounts']);
        triggerAutoBackupAfterTransaction();
    }
    return res;
};

/**
 * Clears all transaction history for an IOU account WITHOUT modifying its current balance.
 */
export const clearIouHistoryKeepBalance = async (iouAccountId: number): Promise<number> => {
    if (!iouAccountId || isNaN(iouAccountId)) throw new Error("Invalid account ID.");
    const changes = await runSerializedDbTransaction(async (db) => {
        const txs = await db.getAllAsync<Transaction>(
            'SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ?',
            [iouAccountId, iouAccountId]
        );
        for (const tx of txs) {
            if (tx.image_uri) await deleteOldImageSafely(tx.image_uri);
        }
        const res = await db.runAsync(
            'DELETE FROM transactions WHERE account_id = ? OR to_account_id = ?',
            [iouAccountId, iouAccountId]
        );
        await db.runAsync('DELETE FROM balance_adjustments WHERE account_id = ?', [iouAccountId]);

        // Preserve current balance as the new opening balance baseline for this cleaned ledger
        await db.runAsync('UPDATE accounts SET initial_balance = balance WHERE id = ?', [iouAccountId]);
        return res.changes;
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    return changes;
};

const computeAccountLedgerStats = (
    txs: Transaction[],
    accountId: number,
    accountType: AccountType
): { allTimeNet: number; allTimeTransactionCount: number } => {
    let allTimeNet = 0;
    let allTimeTransactionCount = 0;

    for (const tx of txs) {
        if (Number(tx.affects_balance) === 0) continue;
        const amt = Number(tx.amount) || 0;
        let delta = 0;
        let affectsBalance = false;

        if (tx.type === 'INCOME') {
            if (tx.account_id === accountId) {
                delta = amt;
                affectsBalance = true;
            }
        } else if (tx.type === 'EXPENSE') {
            if (tx.account_id === accountId) {
                delta = -amt;
                affectsBalance = true;
            }
        } else if (tx.type === 'TRANSFER') {
            if (tx.account_id === accountId && tx.to_account_id === accountId) {
                delta = accountType === 'IOU' ? amt : 0;
                affectsBalance = true;
            } else if (tx.to_account_id === accountId) {
                delta = amt;
                affectsBalance = true;
            } else if (tx.account_id === accountId) {
                delta = -amt;
                affectsBalance = true;
            }
        }

        if (!affectsBalance) continue;
        allTimeNet += delta;
        allTimeTransactionCount += 1;
    }

    return {
        allTimeNet: round2(allTimeNet),
        allTimeTransactionCount,
    };
};

// ==========================================
// --- BALANCE ADJUSTMENTS & POINT CALIBRATION ---
// ==========================================

export type AdjustmentPropagationMode = 'AFFECT_CURRENT_AND_LATER' | 'KEEP_CURRENT_ADJUST_OLDER';

export const updateBalanceAdjustment = async (
    adjId: number,
    updates: { delta?: number; date?: string; note?: string | null },
    propagateMode: AdjustmentPropagationMode = 'AFFECT_CURRENT_AND_LATER'
): Promise<void> => {
    await runSerializedDbTransaction(async (db) => {
        const adj = await db.getFirstAsync<BalanceAdjustment>(
            'SELECT * FROM balance_adjustments WHERE id = ?',
            [adjId]
        );
        if (!adj) throw new Error('Balance adjustment entry not found.');

        const account = await db.getFirstAsync<Account>(
            'SELECT * FROM accounts WHERE id = ?',
            [adj.account_id]
        );
        if (!account) throw new Error('Account not found.');

        const oldDelta = round2(Number(adj.delta) || 0);
        const newDelta = updates.delta !== undefined && !isNaN(updates.delta) ? round2(updates.delta) : oldDelta;
        const newDate = updates.date || adj.date;
        const newNote = updates.note !== undefined ? (updates.note?.trim() || null) : (adj.note ?? null);
        const newAdjNewBal = round2((Number(adj.previous_balance) || 0) + newDelta);
        const deltaChange = round2(newDelta - oldDelta);

        await db.runAsync(
            'UPDATE balance_adjustments SET delta = ?, new_balance = ?, date = ?, note = ? WHERE id = ?',
            [newDelta, newAdjNewBal, newDate, newNote, adjId]
        );

        const [txs, allAdjs] = await Promise.all([
            db.getAllAsync<Transaction>('SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ?', [account.id, account.id]),
            db.getAllAsync<BalanceAdjustment>('SELECT * FROM balance_adjustments WHERE account_id = ?', [account.id]),
        ]);
        const ledger = computeAccountLedgerStats(txs, account.id, account.type);
        const adjNet = round2(allAdjs.reduce((sum, a) => sum + (Number(a.delta) || 0), 0));
        const hasExplicitInitial = account.initial_balance !== undefined && account.initial_balance !== null;
        const oldAdjNet = round2(adjNet - deltaChange);
        const currentInitial = hasExplicitInitial
            ? Number(account.initial_balance)
            : round2(account.balance - ledger.allTimeNet - oldAdjNet);

        let newLiveBalance = account.balance;
        let newInitialBalance = currentInitial;
        if (propagateMode === 'AFFECT_CURRENT_AND_LATER') {
            newLiveBalance = round2(account.balance + deltaChange);
        } else {
            newInitialBalance = round2(currentInitial - deltaChange);
        }

        await db.runAsync(
            'UPDATE accounts SET balance = ?, initial_balance = ? WHERE id = ?',
            [newLiveBalance, newInitialBalance, account.id]
        );

        await insertActivityLogWithDb(db, {
            category: 'BALANCE',
            action: 'ADJUSTMENT_EDITED',
            title: `Edited balance adjustment on "${account.name}"`,
            details: propagateMode === 'AFFECT_CURRENT_AND_LATER'
                ? 'Updated adjustment and applied change to current & later balances.'
                : 'Updated adjustment while keeping current balance unchanged (updated older closing balances).',
            accountId: account.id,
            accountName: account.name,
            previousValue: String(oldDelta),
            newValue: String(newDelta),
            delta: propagateMode === 'AFFECT_CURRENT_AND_LATER' ? deltaChange : 0,
            source: 'Adjustments Editor',
        });
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
};

export const deleteBalanceAdjustment = async (
    adjId: number,
    propagateMode: AdjustmentPropagationMode = 'AFFECT_CURRENT_AND_LATER'
): Promise<void> => {
    await runSerializedDbTransaction(async (db) => {
        const adj = await db.getFirstAsync<BalanceAdjustment>(
            'SELECT * FROM balance_adjustments WHERE id = ?',
            [adjId]
        );
        if (!adj) throw new Error('Balance adjustment entry not found.');

        const account = await db.getFirstAsync<Account>(
            'SELECT * FROM accounts WHERE id = ?',
            [adj.account_id]
        );
        if (!account) throw new Error('Account not found.');

        const oldDelta = round2(Number(adj.delta) || 0);
        await db.runAsync('DELETE FROM balance_adjustments WHERE id = ?', [adjId]);

        const [txs, remainingAdjs] = await Promise.all([
            db.getAllAsync<Transaction>('SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ?', [account.id, account.id]),
            db.getAllAsync<BalanceAdjustment>('SELECT * FROM balance_adjustments WHERE account_id = ?', [account.id]),
        ]);
        const ledger = computeAccountLedgerStats(txs, account.id, account.type);
        const remainingAdjNet = round2(remainingAdjs.reduce((sum, a) => sum + (Number(a.delta) || 0), 0));
        const hasExplicitInitial = account.initial_balance !== undefined && account.initial_balance !== null;
        const oldAdjNet = round2(remainingAdjNet + oldDelta);
        const currentInitial = hasExplicitInitial
            ? Number(account.initial_balance)
            : round2(account.balance - ledger.allTimeNet - oldAdjNet);

        let newLiveBalance = account.balance;
        let newInitialBalance = currentInitial;
        if (propagateMode === 'AFFECT_CURRENT_AND_LATER') {
            newLiveBalance = round2(account.balance - oldDelta);
        } else {
            newInitialBalance = round2(currentInitial + oldDelta);
        }

        await db.runAsync(
            'UPDATE accounts SET balance = ?, initial_balance = ? WHERE id = ?',
            [newLiveBalance, newInitialBalance, account.id]
        );

        await insertActivityLogWithDb(db, {
            category: 'BALANCE',
            action: 'ADJUSTMENT_DELETED',
            title: `Removed balance adjustment on "${account.name}"`,
            details: propagateMode === 'AFFECT_CURRENT_AND_LATER'
                ? 'Removed manual adjustment and reverted its effect on current & later balances.'
                : 'Removed manual adjustment while keeping current balance fixed (updated older closing balances).',
            accountId: account.id,
            accountName: account.name,
            previousValue: String(oldDelta),
            newValue: '0',
            delta: propagateMode === 'AFFECT_CURRENT_AND_LATER' ? round2(-oldDelta) : 0,
            source: 'Adjustments Editor',
        });
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
};

export type CalibrationAnchor =
    | { kind: 'TX'; txId: number; position: 'AFTER' | 'BEFORE' }
    | { kind: 'DATE'; dateIso: string };

export type CalibrationMode =
    | 'FROM_HERE_FORWARD'
    | 'RESET_LATER_FROM_HERE'
    | 'WHOLE_TIMELINE'
    | 'UP_TO_HERE_ONLY';

export interface CalibrationSampleTx {
    id: number;
    title: string;
    date: string;
    beforeOld: number;
    afterOld: number;
    beforeNew: number;
    afterNew: number;
}

export interface CalibrationPreview {
    mode: CalibrationMode;
    currentBalanceAtPoint: number;
    targetBalance: number;
    diff: number;
    liveBalanceBefore: number;
    liveBalanceAfter: number;
    adjustmentsAfterCount: number;
    olderSample: CalibrationSampleTx | null;
    anchorSample: CalibrationSampleTx | null;
    laterSample: CalibrationSampleTx | null;
    deletedAdjustmentIds: number[];
    insertedAdjustment: { delta: number; date: string; previousBalance: number; newBalance: number } | null;
    newInitialBalance: number;
}

const extractAccountBalPair = (
    tx: Transaction,
    info: { accountBalance: number; accountBalanceBefore: number; toAccountBalance?: number; toAccountBalanceBefore?: number } | undefined,
    accountId: number
): { before: number; after: number } => {
    if (!info) return { before: 0, after: 0 };
    if (tx.type === 'TRANSFER' && tx.to_account_id === accountId && tx.account_id !== accountId) {
        return {
            before: info.toAccountBalanceBefore ?? info.accountBalanceBefore,
            after: info.toAccountBalance ?? info.accountBalance,
        };
    }
    return {
        before: info.accountBalanceBefore,
        after: info.accountBalance,
    };
};

export const computeCalibrationPlan = (
    account: Account,
    txs: Transaction[],
    adjs: BalanceAdjustment[],
    targetBalanceRaw: number,
    anchor: CalibrationAnchor,
    mode: CalibrationMode
): CalibrationPreview => {
    const targetBalance = round2(targetBalanceRaw);
    const anchorTx = anchor.kind === 'TX' ? (txs.find((t) => t.id === anchor.txId) || null) : null;
    const anchorMs = anchor.kind === 'TX'
        ? parseTxDate(anchorTx ? anchorTx.date : new Date()).getTime()
        : parseTxDate(anchor.dateIso).getTime();

    const isTxAfterCut = (tx: Transaction): boolean => {
        const tMs = parseTxDate(tx.date).getTime();
        if (anchor.kind === 'DATE') return tMs > anchorMs;
        if (!anchorTx) return tMs > anchorMs;
        if (anchor.position === 'AFTER') {
            return (tMs > anchorMs) || (tMs === anchorMs && (tx.id || 0) > (anchorTx.id || 0));
        }
        return (tMs > anchorMs) || (tMs === anchorMs && (tx.id || 0) >= (anchorTx.id || 0));
    };

    const isAdjAfterCut = (adj: BalanceAdjustment): boolean => {
        const aMs = parseTxDate(adj.date).getTime();
        if (anchor.kind === 'DATE') return aMs > anchorMs;
        return aMs >= anchorMs;
    };

    const txNetAfterCut = round2(
        txs.filter(isTxAfterCut).reduce((sum, tx) => sum + getTxDeltaForAccount(tx, account.id, account.type), 0)
    );
    const adjsAfterCut = adjs.filter(isAdjAfterCut);
    const adjNetAfterCut = round2(adjsAfterCut.reduce((sum, a) => sum + (Number(a.delta) || 0), 0));

    const currentBalanceAtPoint = round2(account.balance - txNetAfterCut - adjNetAfterCut);
    const diff = round2(targetBalance - currentBalanceAtPoint);

    const allTimeTxNet = round2(
        txs.reduce((sum, tx) => sum + getTxDeltaForAccount(tx, account.id, account.type), 0)
    );
    const totalAdjNet = round2(adjs.reduce((sum, a) => sum + (Number(a.delta) || 0), 0));
    const hasExplicitInitial = account.initial_balance !== undefined && account.initial_balance !== null;
    const currentInitial = hasExplicitInitial
        ? Number(account.initial_balance)
        : round2(account.balance - allTimeTxNet - totalAdjNet);

    let liveBalanceAfter = account.balance;
    let newInitialBalance = currentInitial;
    let deletedAdjustmentIds: number[] = [];
    let insertedAdjustment: CalibrationPreview['insertedAdjustment'] = null;

    if (mode === 'FROM_HERE_FORWARD') {
        liveBalanceAfter = round2(account.balance + diff);
        if (Math.abs(diff) > 0.001) {
            const adjIso = anchor.kind === 'TX'
                ? new Date(anchorMs - 1).toISOString()
                : new Date(anchorMs).toISOString();
            insertedAdjustment = {
                delta: diff,
                date: adjIso,
                previousBalance: currentBalanceAtPoint,
                newBalance: targetBalance,
            };
        }
    } else if (mode === 'RESET_LATER_FROM_HERE') {
        deletedAdjustmentIds = adjsAfterCut.map((a) => a.id);
        liveBalanceAfter = round2(targetBalance + txNetAfterCut);
        const keptAdjNet = round2(totalAdjNet - adjNetAfterCut);
        newInitialBalance = round2(liveBalanceAfter - allTimeTxNet - keptAdjNet);
    } else if (mode === 'WHOLE_TIMELINE') {
        liveBalanceAfter = round2(account.balance + diff);
        newInitialBalance = round2(currentInitial + diff);
    } else if (mode === 'UP_TO_HERE_ONLY') {
        liveBalanceAfter = account.balance;
        newInitialBalance = round2(currentInitial + diff);
        if (Math.abs(diff) > 0.001) {
            const adjIso = anchor.kind === 'TX'
                ? new Date(anchor.position === 'AFTER' ? anchorMs + 1 : anchorMs - 1).toISOString()
                : new Date(anchorMs).toISOString();
            insertedAdjustment = {
                delta: round2(-diff),
                date: adjIso,
                previousBalance: targetBalance,
                newBalance: currentBalanceAtPoint,
            };
        }
    }

    // Build real before/after transaction balance preview using computeTxBalanceMap
    const oldAccMap = new Map<number, Account>([[account.id, account]]);
    const oldBalMap = computeTxBalanceMap(txs, [account], oldAccMap, adjs);

    const simAcc: Account = { ...account, balance: liveBalanceAfter, initial_balance: newInitialBalance };
    const simAccMap = new Map<number, Account>([[account.id, simAcc]]);
    const deletedSet = new Set(deletedAdjustmentIds);
    const simAdjs: BalanceAdjustment[] = adjs.filter((a) => !deletedSet.has(a.id));
    if (insertedAdjustment) {
        simAdjs.push({
            id: -1,
            account_id: account.id,
            previous_balance: insertedAdjustment.previousBalance,
            new_balance: insertedAdjustment.newBalance,
            delta: insertedAdjustment.delta,
            date: insertedAdjustment.date,
            note: 'Preview Calibration',
        });
    }
    const newBalMap = computeTxBalanceMap(txs, [simAcc], simAccMap, simAdjs);

    const sortedDesc = sortTransactionsChronoDesc(txs);
    const olderTxObj = sortedDesc.find((t) => !isTxAfterCut(t) && (!anchorTx || t.id !== anchorTx.id)) || null;
    const laterTxsAsc = sortedDesc.filter((t) => isTxAfterCut(t) && (!anchorTx || t.id !== anchorTx.id));
    const laterTxObj = laterTxsAsc.length > 0 ? laterTxsAsc[laterTxsAsc.length - 1] : null;

    const toSample = (tx: Transaction | null): CalibrationSampleTx | null => {
        if (!tx) return null;
        const oldPair = extractAccountBalPair(tx, oldBalMap[tx.id], account.id);
        const newPair = extractAccountBalPair(tx, newBalMap[tx.id], account.id);
        return {
            id: tx.id,
            title: tx.title,
            date: tx.date,
            beforeOld: oldPair.before,
            afterOld: oldPair.after,
            beforeNew: newPair.before,
            afterNew: newPair.after,
        };
    };

    return {
        mode,
        currentBalanceAtPoint,
        targetBalance,
        diff,
        liveBalanceBefore: account.balance,
        liveBalanceAfter,
        adjustmentsAfterCount: adjsAfterCut.length,
        olderSample: toSample(olderTxObj),
        anchorSample: toSample(anchorTx),
        laterSample: toSample(laterTxObj),
        deletedAdjustmentIds,
        insertedAdjustment,
        newInitialBalance,
    };
};

export const previewAccountPointCalibration = async (
    accountId: number,
    targetBalance: number,
    anchor: CalibrationAnchor,
    mode: CalibrationMode
): Promise<CalibrationPreview | null> => {
    const db = await openDatabase();
    const account = await db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [accountId]);
    if (!account) return null;

    const [txs, adjs] = await Promise.all([
        db.getAllAsync<Transaction>('SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ?', [accountId, accountId]),
        db.getAllAsync<BalanceAdjustment>('SELECT * FROM balance_adjustments WHERE account_id = ?', [accountId]),
    ]);
    return computeCalibrationPlan(account, txs, adjs, targetBalance, anchor, mode);
};

export const calibrateAccountBalanceAtPoint = async (
    accountId: number,
    targetBalance: number,
    anchor: CalibrationAnchor,
    mode: CalibrationMode,
    customNote?: string | null
): Promise<CalibrationPreview> => {
    const plan = await runSerializedDbTransaction(async (db) => {
        const account = await db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [accountId]);
        if (!account) throw new Error('Account not found.');

        const [txs, adjs] = await Promise.all([
            db.getAllAsync<Transaction>('SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ?', [accountId, accountId]),
            db.getAllAsync<BalanceAdjustment>('SELECT * FROM balance_adjustments WHERE account_id = ?', [accountId]),
        ]);

        const computedPlan = computeCalibrationPlan(account, txs, adjs, targetBalance, anchor, mode);

        if (computedPlan.deletedAdjustmentIds.length > 0) {
            const ph = computedPlan.deletedAdjustmentIds.map(() => '?').join(',');
            await db.runAsync(`DELETE FROM balance_adjustments WHERE id IN (${ph})`, computedPlan.deletedAdjustmentIds);
        }

        if (computedPlan.insertedAdjustment) {
            const noteText = customNote?.trim() || (
                mode === 'UP_TO_HERE_ONLY'
                    ? 'Point calibration (current balance preserved)'
                    : 'Point calibration (applied forward)'
            );
            await db.runAsync(
                'INSERT INTO balance_adjustments (account_id, previous_balance, new_balance, delta, date, note) VALUES (?, ?, ?, ?, ?, ?)',
                [
                    accountId,
                    computedPlan.insertedAdjustment.previousBalance,
                    computedPlan.insertedAdjustment.newBalance,
                    computedPlan.insertedAdjustment.delta,
                    computedPlan.insertedAdjustment.date,
                    noteText,
                ]
            );
        }

        await db.runAsync(
            'UPDATE accounts SET balance = ?, initial_balance = ? WHERE id = ?',
            [computedPlan.liveBalanceAfter, computedPlan.newInitialBalance, accountId]
        );

        const modeDescMap: Record<CalibrationMode, string> = {
            FROM_HERE_FORWARD: 'Updated from this point onward (older balances preserved).',
            RESET_LATER_FROM_HERE: `Recalculated later balances cleanly from ${computedPlan.targetBalance}${computedPlan.deletedAdjustmentIds.length > 0 ? ` (cleared ${computedPlan.deletedAdjustmentIds.length} manual adjustment(s))` : ''}.`,
            WHOLE_TIMELINE: 'Shifted entire account timeline (older, selected point & current balance).',
            UP_TO_HERE_ONLY: 'Adjusted up to this point only (current balance kept unchanged).',
        };

        await insertActivityLogWithDb(db, {
            category: 'BALANCE',
            action: 'BALANCE_CALIBRATED',
            title: `Calibrated balance for "${account.name}"`,
            details: modeDescMap[mode],
            accountId,
            accountName: account.name,
            previousValue: String(computedPlan.liveBalanceBefore),
            newValue: String(computedPlan.liveBalanceAfter),
            delta: round2(computedPlan.liveBalanceAfter - computedPlan.liveBalanceBefore),
            source: 'Point Calibration',
        });

        return computedPlan;
    });
    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    return plan;
};

// ==========================================
// --- ONE-TIME SPLIT BILL (NO GROUP NEEDED) ---
// ==========================================

export type OneTimeSplitSettlement = 'IOU' | 'PAID_NOW';

export interface OneTimeSplitParticipant {
    name: string;
    amount: number;
    existingIouAccountId?: number | null;
    settlement: OneTimeSplitSettlement;
    receivedAccountId?: number | null;
}

export interface OneTimeSplitBillInput {
    title: string;
    totalAmount: number;
    yourShare: number;
    sourceAccountId: number;
    categoryId?: number | null;
    notes?: string | null;
    imageUri?: string | null;
    date?: string | null;
    affectsBalance?: boolean;
    currencySymbol?: string;
    participants: OneTimeSplitParticipant[];
}

export interface OneTimeSplitBillResult {
    expenseTxId: number | null;
    transferTxIds: number[];
    createdIouAccounts: { id: number; name: string }[];
    iouAccountsUsed: { id: number; name: string; amount: number }[];
    paidNowSameAccountCount: number;
    paidNowOtherAccountCount: number;
}

export const recordOneTimeSplitBill = async (
    input: OneTimeSplitBillInput
): Promise<OneTimeSplitBillResult> => {
    const sourceAccountId = Number(input.sourceAccountId);
    if (!sourceAccountId || Number.isNaN(sourceAccountId)) {
        throw new Error('No valid payment account selected.');
    }

    const totalMinor = toMinorUnits(input.totalAmount);
    if (totalMinor <= 0) {
        throw new Error('Total bill amount must be greater than zero.');
    }

    const yourShareMinor = toMinorUnits(Math.max(0, input.yourShare));
    const validParticipants = (input.participants || [])
        .map((p) => ({
            name: String(p.name || '').trim(),
            amountMinor: toMinorUnits(p.amount),
            existingIouAccountId: p.existingIouAccountId ? Number(p.existingIouAccountId) : null,
            settlement: p.settlement === 'PAID_NOW' ? ('PAID_NOW' as const) : ('IOU' as const),
            receivedAccountId: p.receivedAccountId ? Number(p.receivedAccountId) : null,
        }))
        .filter((p) => p.name.length > 0 && p.amountMinor > 0);

    if (validParticipants.length === 0) {
        throw new Error('Add at least one friend with a share greater than zero.');
    }

    const friendsTotalMinor = validParticipants.reduce((sum, p) => sum + p.amountMinor, 0);
    if (yourShareMinor + friendsTotalMinor !== totalMinor) {
        throw new Error('Split shares must add up exactly to the total bill amount.');
    }

    const affectsBalance = input.affectsBalance !== false;
    const affectsFlag = affectsBalance ? 1 : 0;
    const cleanTitle = input.title?.trim() || 'Split Bill';
    const finalDate = input.date || new Date().toISOString();
    const userNote = input.notes?.trim() || '';
    const categoryId = input.categoryId ? Number(input.categoryId) : null;

    const result = await runSerializedDbTransaction(async (db) => {
        const sourceAccount = await db.getFirstAsync<Account>(
            'SELECT * FROM accounts WHERE id = ?',
            [sourceAccountId]
        );
        if (!sourceAccount) {
            throw new Error('Selected payment account not found.');
        }
        if (sourceAccount.type === 'IOU') {
            throw new Error('Please choose a bank, cash, or wallet account you paid from.');
        }

        const currency = sourceAccount.currency || 'INR';
        const symbol = input.currencySymbol || (currency === 'INR' ? '₹' : `${currency} `);
        const fmt = (minor: number) => `${symbol}${fromMinorUnits(minor).toFixed(2)}`;

        const createdIouAccounts: { id: number; name: string }[] = [];
        const iouAccountsUsed: { id: number; name: string; amount: number }[] = [];
        const iouCacheByName = new Map<string, { id: number; name: string }>();
        const realAccCache = new Map<number, Account>([[sourceAccount.id, sourceAccount]]);

        const resolvedParticipants: {
            name: string;
            amountMinor: number;
            amount: number;
            settlement: OneTimeSplitSettlement;
            iouAccount?: { id: number; name: string };
            receivedAccount?: Account;
        }[] = [];

        for (const p of validParticipants) {
            const amount = fromMinorUnits(p.amountMinor);
            if (p.settlement === 'IOU') {
                let resolvedIou: { id: number; name: string } | null = null;
                if (p.existingIouAccountId) {
                    const existingById = await db.getFirstAsync<Account>(
                        "SELECT * FROM accounts WHERE id = ? AND type = 'IOU'",
                        [p.existingIouAccountId]
                    );
                    if (existingById) {
                        resolvedIou = { id: existingById.id, name: existingById.name };
                    }
                }

                const nameKey = p.name.toLowerCase();
                if (!resolvedIou) {
                    const cached = iouCacheByName.get(nameKey);
                    if (cached) resolvedIou = cached;
                }
                if (!resolvedIou) {
                    const existingByName = await db.getFirstAsync<Account>(
                        "SELECT * FROM accounts WHERE type = 'IOU' AND LOWER(name) = LOWER(?) LIMIT 1",
                        [p.name]
                    );
                    if (existingByName) {
                        resolvedIou = { id: existingByName.id, name: existingByName.name };
                    }
                }
                if (!resolvedIou) {
                    const insertAcc = await db.runAsync(
                        'INSERT INTO accounts (name, type, balance, initial_balance, currency) VALUES (?, ?, 0, 0, ?)',
                        [p.name, 'IOU', currency]
                    );
                    resolvedIou = { id: insertAcc.lastInsertRowId, name: p.name };
                    createdIouAccounts.push(resolvedIou);
                }
                iouCacheByName.set(nameKey, resolvedIou);
                iouAccountsUsed.push({ id: resolvedIou.id, name: resolvedIou.name, amount });
                resolvedParticipants.push({
                    name: p.name,
                    amountMinor: p.amountMinor,
                    amount,
                    settlement: 'IOU',
                    iouAccount: resolvedIou,
                });
            } else {
                const targetId = p.receivedAccountId || sourceAccountId;
                let targetAcc = realAccCache.get(targetId);
                if (!targetAcc) {
                    const fetched = await db.getFirstAsync<Account>(
                        'SELECT * FROM accounts WHERE id = ?',
                        [targetId]
                    );
                    if (!fetched) {
                        throw new Error(`Receiving account not found for ${p.name}.`);
                    }
                    targetAcc = fetched;
                    realAccCache.set(targetId, targetAcc);
                }
                resolvedParticipants.push({
                    name: p.name,
                    amountMinor: p.amountMinor,
                    amount,
                    settlement: 'PAID_NOW',
                    receivedAccount: targetAcc,
                });
            }
        }

        const breakdownLines: string[] = [
            `One-time split: ${fmt(totalMinor)} paid from ${sourceAccount.name}`,
        ];
        if (yourShareMinor > 0) {
            breakdownLines.push(`You: ${fmt(yourShareMinor)}`);
        }
        for (const p of resolvedParticipants) {
            if (p.settlement === 'IOU') {
                breakdownLines.push(`${p.name}: ${fmt(p.amountMinor)} (IOU — settle later)`);
            } else if (p.receivedAccount && p.receivedAccount.id !== sourceAccountId) {
                breakdownLines.push(`${p.name}: ${fmt(p.amountMinor)} (Paid now → ${p.receivedAccount.name})`);
            } else {
                breakdownLines.push(`${p.name}: ${fmt(p.amountMinor)} (Paid now → ${sourceAccount.name})`);
            }
        }
        const expenseNotes = userNote
            ? `${userNote}\n${breakdownLines.join('\n')}`
            : breakdownLines.join('\n');

        let expenseTxId: number | null = null;
        let attachedImage = false;
        let sourceDeltaMinor = 0;

        if (yourShareMinor > 0) {
            const yourShareAmt = fromMinorUnits(yourShareMinor);
            const expRes = await db.runAsync(
                `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, image_uri, date, is_ai_generated, affects_balance)
                 VALUES (?, 'EXPENSE', ?, ?, ?, ?, ?, ?, 0, ?)`,
                [
                    yourShareAmt,
                    sourceAccountId,
                    categoryId,
                    cleanTitle,
                    expenseNotes,
                    input.imageUri || null,
                    finalDate,
                    affectsFlag,
                ]
            );
            expenseTxId = expRes.lastInsertRowId;
            attachedImage = Boolean(input.imageUri);
            if (affectsBalance) {
                await db.runAsync(
                    'UPDATE accounts SET balance = balance - ? WHERE id = ?',
                    [yourShareAmt, sourceAccountId]
                );
                sourceDeltaMinor -= yourShareMinor;
            }
        }

        const transferTxIds: number[] = [];
        let paidNowSameAccountCount = 0;
        let paidNowOtherAccountCount = 0;

        for (const p of resolvedParticipants) {
            if (p.settlement === 'IOU' && p.iouAccount) {
                const transferImage = !attachedImage && input.imageUri ? input.imageUri : null;
                if (transferImage) attachedImage = true;
                const txNoteBase = `One-time split of ${fmt(totalMinor)} • ${p.name}'s share (Settle later / IOU)`;
                const txNote = userNote ? `${userNote}\n${txNoteBase}` : txNoteBase;

                const trRes = await db.runAsync(
                    `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, date, affects_balance)
                     VALUES (?, 'TRANSFER', ?, ?, ?, ?, ?, ?, ?, ?)`,
                    [
                        p.amount,
                        sourceAccountId,
                        p.iouAccount.id,
                        categoryId,
                        `${cleanTitle} (Split)`,
                        txNote,
                        transferImage,
                        finalDate,
                        affectsFlag,
                    ]
                );
                transferTxIds.push(trRes.lastInsertRowId);
                if (affectsBalance) {
                    await db.runAsync(
                        'UPDATE accounts SET balance = balance - ? WHERE id = ?',
                        [p.amount, sourceAccountId]
                    );
                    await db.runAsync(
                        'UPDATE accounts SET balance = balance + ? WHERE id = ?',
                        [p.amount, p.iouAccount.id]
                    );
                    sourceDeltaMinor -= p.amountMinor;
                }
            } else if (p.settlement === 'PAID_NOW' && p.receivedAccount) {
                if (p.receivedAccount.id === sourceAccountId) {
                    paidNowSameAccountCount += 1;
                } else {
                    const txNoteBase = `One-time split of ${fmt(totalMinor)} • ${p.name} paid ${fmt(p.amountMinor)} now into ${p.receivedAccount.name}`;
                    const txNote = userNote ? `${userNote}\n${txNoteBase}` : txNoteBase;

                    const trRes = await db.runAsync(
                        `INSERT INTO transactions (amount, type, account_id, to_account_id, title, notes, date, affects_balance)
                         VALUES (?, 'TRANSFER', ?, ?, ?, ?, ?, ?)`,
                        [
                            p.amount,
                            sourceAccountId,
                            p.receivedAccount.id,
                            `${cleanTitle} split — repaid by ${p.name}`,
                            txNote,
                            finalDate,
                            affectsFlag,
                        ]
                    );
                    transferTxIds.push(trRes.lastInsertRowId);
                    paidNowOtherAccountCount += 1;
                    if (affectsBalance) {
                        await db.runAsync(
                            'UPDATE accounts SET balance = balance - ? WHERE id = ?',
                            [p.amount, sourceAccountId]
                        );
                        await db.runAsync(
                            'UPDATE accounts SET balance = balance + ? WHERE id = ?',
                            [p.amount, p.receivedAccount.id]
                        );
                        sourceDeltaMinor -= p.amountMinor;
                    }
                }
            }
        }

        const updatedSource = await db.getFirstAsync<{ balance: number }>(
            'SELECT balance FROM accounts WHERE id = ?',
            [sourceAccountId]
        );
        const liveAfter = updatedSource?.balance ?? sourceAccount.balance;
        const netDelta = fromMinorUnits(sourceDeltaMinor);

        await insertActivityLogWithDb(db, {
            category: 'BALANCE',
            action: 'ONE_TIME_SPLIT_RECORDED',
            title: `Split "${cleanTitle}" (${fmt(totalMinor)})`,
            details: `${resolvedParticipants.length} friend${resolvedParticipants.length > 1 ? 's' : ''}: ${iouAccountsUsed.length} IOU, ${paidNowSameAccountCount + paidNowOtherAccountCount} paid now.${affectsBalance ? '' : ' (Balance unchanged)'}`,
            accountId: sourceAccountId,
            accountName: sourceAccount.name,
            previousValue: String(sourceAccount.balance),
            newValue: String(liveAfter),
            delta: netDelta,
            source: 'One-Time Split Bill',
        });

        return {
            expenseTxId,
            transferTxIds,
            createdIouAccounts,
            iouAccountsUsed,
            paidNowSameAccountCount,
            paidNowOtherAccountCount,
        };
    });

    emitLedgerChange(['transactions', 'accounts']);
    triggerAutoBackupAfterTransaction();
    if (yourShareMinor > 0 && categoryId) {
        checkAndNotifyBudgetCrossing(categoryId).catch(() => {});
    }
    return result;
};
