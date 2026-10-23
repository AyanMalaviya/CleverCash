// src/database/services.ts
import { openDatabase } from './db';
import { 
    Account, Transaction, AccountType, TransactionType, Category, CategorySortMode,
    ScheduledPayment, PendingApproval, BudgetPeriod, CategoryBudget, 
    CategoryBudgetProgress, BudgetPeriodSummary 
} from '../types/database';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { triggerAutoBackupAfterTransaction } from '../services/AutoBackupService';
import { checkAndNotifyBudgetCrossing } from '../services/BudgetAlertService';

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

// --- HELPER: ROBUST DATE PARSER FOR SQLITE & EXPORTED/RESTORED DATES ---
export const parseTxDate = (val: any): Date => {
    if (!val) return new Date();
    if (val instanceof Date) return isNaN(val.getTime()) ? new Date() : val;
    if (typeof val === 'number') return new Date(val);
    if (typeof val === 'string') {
        const trimmed = val.trim();
        const num = Number(trimmed);
        if (!isNaN(num) && num > 1000000000) {
            return new Date(num > 1000000000000 ? num : num * 1000);
        }
        // Match DD/MM/YYYY or DD-MM-YYYY
        const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
        if (dmyMatch) {
            const day = parseInt(dmyMatch[1], 10);
            const month = parseInt(dmyMatch[2], 10) - 1;
            const year = parseInt(dmyMatch[3], 10);
            const parsedDmy = new Date(year, month, day);
            if (!isNaN(parsedDmy.getTime())) return parsedDmy;
        }
        // SQLite CURRENT_TIMESTAMP is "YYYY-MM-DD HH:MM:SS" (in UTC).
        // Adding 'Z' ensures JS treats it as UTC and converts correctly to user timezone.
        if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
            const utcIso = trimmed.replace(' ', 'T') + 'Z';
            const parsed = new Date(utcIso);
            if (!isNaN(parsed.getTime())) return parsed;
        }
        const normalized = trimmed.includes(' ') && !trimmed.includes('T') ? trimmed.replace(' ', 'T') : trimmed;
        const parsed = new Date(normalized);
        if (!isNaN(parsed.getTime())) return parsed;
    }
    const fallback = new Date(val);
    return isNaN(fallback.getTime()) ? new Date() : fallback;
};

// ==========================================
// --- ACCOUNT OPERATIONS ---
// ==========================================

export const addAccount = async (name: string, type: AccountType, balance: number = 0.0): Promise<number> => {
    try {
        const db = await openDatabase();
        const result = await db.runAsync(
            'INSERT INTO accounts (name, type, balance, currency) VALUES (?, ?, ?, ?)',
            [name?.trim() || 'Unnamed Account', type ?? 'CASH', isNaN(balance) ? 0 : Number(balance), 'INR']
        );
        return result.lastInsertRowId;
    } catch (error: any) {
        throw new Error("The database is currently busy. Please wait a second and try again.");
    }
};

export const getAccounts = async (): Promise<Account[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<Account>('SELECT * FROM accounts');
    } catch (error: any) { return []; }
};

export const updateAccount = async (id: number, name: string, type: AccountType, balance: number): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid account ID.");
    const db = await openDatabase();
    await db.runAsync(
        'UPDATE accounts SET name = ?, type = ?, balance = ? WHERE id = ?',
        [name?.trim() || 'Unnamed Account', type ?? 'CASH', isNaN(balance) ? 0 : Number(balance), id]
    );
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
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const txs = await db.getAllAsync<Transaction>('SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ?', [id, id]);
        for (const tx of txs) {
            if (tx.image_uri) await deleteOldImageSafely(tx.image_uri);
        }

        if (rollbackOtherAccounts) {
            for (const tx of txs) {
                if (tx.type === 'TRANSFER') {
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

        await db.runAsync('DELETE FROM transactions WHERE account_id = ? OR to_account_id = ?', [id, id]);
        await db.runAsync('DELETE FROM scheduled_payments WHERE account_id = ?', [id]);
        await db.runAsync('DELETE FROM pending_approvals WHERE account_id = ?', [id]);
        await db.runAsync('DELETE FROM accounts WHERE id = ?', [id]);
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

export const addPocketMoneyTransaction = async (
    amount: number,
    personAccountId: number,
    targetAccountId: number,
    title: string,
    categoryId?: number | null,
    notes?: string | null,
    date?: string | null
): Promise<number> => {
    if (!personAccountId || !targetAccountId) throw new Error("Select both the person and your receiving account.");
    const db = await openDatabase();
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();

    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const result = await db.runAsync(
            "INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, date) VALUES (?, 'INCOME', ?, ?, ?, ?, ?, ?)",
            [safeAmount, Number(targetAccountId), Number(personAccountId), categoryId ? Number(categoryId) : null, title?.trim() || 'Pocket Money', notes?.trim() || null, finalDate]
        );
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [safeAmount, Number(targetAccountId)]);
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
        return result.lastInsertRowId;
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

export const clearAccountTransactions = async (id: number, rollbackOtherAccounts: boolean = false): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid account ID.");
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const txs = await db.getAllAsync<Transaction>('SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ?', [id, id]);
        for (const tx of txs) {
            if (tx.image_uri) await deleteOldImageSafely(tx.image_uri);
        }

        if (rollbackOtherAccounts) {
            for (const tx of txs) {
                if (tx.type === 'TRANSFER') {
                    if (tx.account_id === id && tx.to_account_id && tx.to_account_id !== id) {
                        await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, tx.to_account_id]);
                    } else if (tx.to_account_id === id && tx.account_id && tx.account_id !== id) {
                        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, tx.account_id]);
                    }
                }
            }
        }

        await db.runAsync('DELETE FROM transactions WHERE account_id = ? OR to_account_id = ?', [id, id]);
        await db.runAsync('DELETE FROM scheduled_payments WHERE account_id = ?', [id]);
        await db.runAsync('DELETE FROM pending_approvals WHERE account_id = ?', [id]);
        await db.runAsync('UPDATE accounts SET balance = 0.0 WHERE id = ?', [id]);
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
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
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const placeholders = accountIds.map(() => '?').join(',');
        const accounts = await db.getAllAsync<Account>(
            `SELECT * FROM accounts WHERE id IN (${placeholders})`,
            accountIds
        );
        if (accounts.length === 0) {
            await db.execAsync('COMMIT;');
            return { affectedAccountsCount: 0, deletedTransactionsCount: 0 };
        }

        const validIds = accounts.map(a => a.id);
        const validPlaceholders = validIds.map(() => '?').join(',');

        const txs = await db.getAllAsync<Transaction>(
            `SELECT * FROM transactions WHERE account_id IN (${validPlaceholders}) OR to_account_id IN (${validPlaceholders})`,
            [...validIds, ...validIds]
        );

        for (const tx of txs) {
            if (tx.image_uri) await deleteOldImageSafely(tx.image_uri);
        }

        if (rollbackOtherAccounts) {
            for (const tx of txs) {
                if (tx.type === 'TRANSFER') {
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

        await db.runAsync(
            `DELETE FROM transactions WHERE account_id IN (${validPlaceholders}) OR to_account_id IN (${validPlaceholders})`,
            [...validIds, ...validIds]
        );
        await db.runAsync(`DELETE FROM scheduled_payments WHERE account_id IN (${validPlaceholders})`, validIds);
        await db.runAsync(`DELETE FROM pending_approvals WHERE account_id IN (${validPlaceholders})`, validIds);

        if (deleteAccounts) {
            await db.runAsync(`DELETE FROM accounts WHERE id IN (${validPlaceholders})`, validIds);
        } else {
            await db.runAsync(`UPDATE accounts SET balance = 0.0 WHERE id IN (${validPlaceholders})`, validIds);
        }

        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
        return { affectedAccountsCount: accounts.length, deletedTransactionsCount: txs.length };
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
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
    amount: number, type: TransactionType, accountId: number, title: string, categoryId?: number | null, notes?: string | null, imageUri?: string | null, date?: string | null
): Promise<number> => {
    if (!accountId || isNaN(accountId)) throw new Error("No valid account selected.");
    const db = await openDatabase();
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();
    
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const result = await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, image_uri, date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [safeAmount, type ?? 'EXPENSE', Number(accountId), categoryId ? Number(categoryId) : null, title?.trim() || 'Untitled', notes?.trim() || null, imageUri || null, finalDate]
        );
        const balanceModifier = type === 'EXPENSE' ? -safeAmount : safeAmount;
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [balanceModifier, Number(accountId)]);
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
        if (type === 'EXPENSE' && categoryId) {
            checkAndNotifyBudgetCrossing(categoryId).catch(() => {});
        }
        return result.lastInsertRowId;
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

export const addTransfer = async (
    amount: number, fromAccountId: number, toAccountId: number, title: string, notes?: string | null, date?: string | null
): Promise<number> => {
    if (!fromAccountId || !toAccountId || fromAccountId === toAccountId) throw new Error("Invalid accounts.");
    const db = await openDatabase();
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();
    
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const result = await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, to_account_id, title, notes, date) VALUES (?, 'TRANSFER', ?, ?, ?, ?, ?)`,
            [safeAmount, fromAccountId, toAccountId, title?.trim() || 'Transfer', notes?.trim() || null, finalDate]
        );
        await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, fromAccountId]);
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [safeAmount, toAccountId]);
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
        return result.lastInsertRowId;
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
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
    const db = await openDatabase();
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();

    await db.execAsync('BEGIN TRANSACTION;');
    try {
        if (iouType === 'I_PAID') {
            // I paid for them: money left my account, they now owe me
            if (!sourceAccountId) throw new Error("Select which of your accounts you paid from.");
            const result = await db.runAsync(
                `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, date) VALUES (?, 'TRANSFER', ?, ?, ?, ?, ?, ?, ?)`,
                [safeAmount, sourceAccountId, iouAccountId, categoryId ? Number(categoryId) : null, title?.trim() || 'IOU Payment', notes?.trim() || null, imageUri || null, finalDate]
            );
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, sourceAccountId]);
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [safeAmount, iouAccountId]);
            await db.execAsync('COMMIT;');
            triggerAutoBackupAfterTransaction();
            return result.lastInsertRowId;
        } else {
            // They paid for me: my money untouched, I now owe them (IOU goes negative), recorded with expense category
            const result = await db.runAsync(
                `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, image_uri, date) VALUES (?, 'EXPENSE', ?, ?, ?, ?, ?, ?)`,
                [safeAmount, iouAccountId, categoryId ? Number(categoryId) : null, title?.trim() || 'IOU Debt', notes?.trim() || null, imageUri || null, finalDate]
            );
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, iouAccountId]);
            await db.execAsync('COMMIT;');
            triggerAutoBackupAfterTransaction();
            return result.lastInsertRowId;
        }
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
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
    const db = await openDatabase();
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();

    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const oldTx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (!oldTx) throw new Error("Transaction not found");

        if (oldTx.image_uri && oldTx.image_uri !== imageUri) {
            await deleteOldImageSafely(oldTx.image_uri);
        }

        // Revert old transaction balances
        if (oldTx.type === 'TRANSFER' && oldTx.to_account_id) {
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldTx.amount, oldTx.account_id]);
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [oldTx.amount, oldTx.to_account_id]);
        } else {
            const oldModifier = oldTx.type === 'EXPENSE' ? oldTx.amount : -oldTx.amount;
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldModifier, oldTx.account_id]);
        }

        if (iouType === 'I_PAID') {
            if (!sourceAccountId) throw new Error("Select which account you paid from.");
            await db.runAsync(
                'UPDATE transactions SET amount = ?, type = ?, account_id = ?, to_account_id = ?, category_id = ?, title = ?, date = ?, notes = ?, image_uri = ? WHERE id = ?',
                [safeAmount, 'TRANSFER', sourceAccountId, iouAccountId, categoryId ? Number(categoryId) : null, title?.trim() || 'IOU Payment', finalDate, notes?.trim() || null, imageUri || null, id]
            );
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, sourceAccountId]);
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [safeAmount, iouAccountId]);
        } else {
            await db.runAsync(
                'UPDATE transactions SET amount = ?, type = ?, account_id = ?, to_account_id = NULL, category_id = ?, title = ?, date = ?, notes = ?, image_uri = ? WHERE id = ?',
                [safeAmount, 'EXPENSE', iouAccountId, categoryId ? Number(categoryId) : null, title?.trim() || 'IOU Debt', finalDate, notes?.trim() || null, imageUri || null, id]
            );
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, iouAccountId]);
        }

        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

export const updateTransaction = async (
    id: number, newAmount: number, newType: TransactionType, newAccountId: number, title: string, date: string, newCategoryId?: number | null, imageUri?: string | null, notes?: string | null
): Promise<void> => {
    if (!id || !newAccountId) throw new Error("Invalid ID.");
    const db = await openDatabase();
    const safeAmount = isNaN(newAmount) ? 0 : Number(newAmount);
    
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const oldTx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (!oldTx) throw new Error("Transaction not found");

        // --- STORAGE LEAK FIX: If image was changed or removed, delete the old file from disk! ---
        if (oldTx.image_uri && oldTx.image_uri !== imageUri) {
            await deleteOldImageSafely(oldTx.image_uri);
        }

        if (oldTx.type === 'TRANSFER' && oldTx.to_account_id) {
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldTx.amount, oldTx.account_id]); 
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [oldTx.amount, oldTx.to_account_id]);
        } else {
            const oldModifier = oldTx.type === 'EXPENSE' ? oldTx.amount : -oldTx.amount;
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldModifier, oldTx.account_id]);
        }

        if (newType === 'TRANSFER') throw new Error("Transfers cannot be updated directly.");

        const newModifier = newType === 'EXPENSE' ? -safeAmount : safeAmount;
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [newModifier, newAccountId]);

        // --- FIX: Included notes and image_uri in the SQL Update Statement ---
        await db.runAsync(
            'UPDATE transactions SET amount = ?, type = ?, account_id = ?, category_id = ?, title = ?, date = ?, notes = ?, image_uri = ? WHERE id = ?',
            [safeAmount, newType, newAccountId, newCategoryId ? Number(newCategoryId) : null, title?.trim() || 'Untitled', date || new Date().toISOString(), notes?.trim() || null, imageUri || null, id]
        );
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
        const catToCheck = newCategoryId || oldTx.category_id;
        if (catToCheck) {
            checkAndNotifyBudgetCrossing(catToCheck).catch(() => {});
        }
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

export const updateTransfer = async (
    id: number,
    amount: number,
    from_account_id: number,
    to_account_id: number,
    title: string,
    date?: string | null,
    notes?: string | null
): Promise<void> => {
    if (!id || !from_account_id || !to_account_id) throw new Error("Invalid transfer parameters.");
    const db = await openDatabase();
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();

    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const oldTx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (!oldTx) throw new Error("Transfer not found");

        // Revert old transfer balances
        if (oldTx.type === 'TRANSFER' && oldTx.to_account_id) {
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldTx.amount, oldTx.account_id]);
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [oldTx.amount, oldTx.to_account_id]);
        }

        // Apply new transfer balances
        await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, from_account_id]);
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [safeAmount, to_account_id]);

        await db.runAsync(
            `UPDATE transactions 
             SET amount = ?, account_id = ?, to_account_id = ?, title = ?, date = ?, notes = ? 
             WHERE id = ?`,
            [safeAmount, from_account_id, to_account_id, title?.trim() || 'Transfer', finalDate, notes?.trim() || null, id]
        );
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

export const deleteTransaction = async (id: number): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid ID.");
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const tx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (tx) {
            // --- STORAGE LEAK FIX: Delete image when transaction is permanently deleted ---
            if (tx.image_uri) {
                await deleteOldImageSafely(tx.image_uri);
            }

            if (tx.type === 'TRANSFER' && tx.to_account_id) {
                await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, tx.account_id]); 
                await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, tx.to_account_id]);
            } else {
                const balanceModifier = tx.type === 'EXPENSE' ? tx.amount : -tx.amount;
                await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [balanceModifier, tx.account_id]);
            }
            await db.runAsync('DELETE FROM transactions WHERE id = ?', [id]);
        }
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
        if (tx && tx.category_id) {
            checkAndNotifyBudgetCrossing(tx.category_id).catch(() => {});
        }
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

export const getTransactionsByAccount = async (accountId: number): Promise<Transaction[]> => {
    if (!accountId) return [];
    try {
        const db = await openDatabase();
        return await db.getAllAsync<Transaction>(
            'SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ? ORDER BY date DESC, id DESC', [accountId, accountId]
        );
    } catch (error) { return []; }
};

export const getAllTransactions = async (): Promise<Transaction[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<Transaction>('SELECT * FROM transactions ORDER BY date DESC, id DESC');
    } catch (error) { return []; }
};

// ==========================================
// --- CATEGORY OPERATIONS ---
// ==========================================

export const getCategories = async (): Promise<Category[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<Category>('SELECT * FROM categories ORDER BY name ASC');
    } catch (error) { return []; }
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
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        await db.runAsync('UPDATE transactions SET category_id = NULL WHERE category_id = ?', [id]);
        await db.runAsync('UPDATE scheduled_payments SET category_id = NULL WHERE category_id = ?', [id]);
        await db.runAsync('UPDATE pending_approvals SET category_id = NULL WHERE category_id = ?', [id]);
        await db.runAsync('DELETE FROM categories WHERE id = ?', [id]);
        await db.execAsync('COMMIT;');
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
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
    const db = await openDatabase();
    const result = await db.runAsync(
        `INSERT INTO scheduled_payments (amount, type, account_id, title, frequency, next_due_date, category_id) 
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [amount, type, account_id, title, frequency, next_due_date, category_id]
    );
    return result.lastInsertRowId;
};

export const getScheduledPayments = async (): Promise<ScheduledPayment[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<ScheduledPayment>('SELECT * FROM scheduled_payments ORDER BY next_due_date ASC');
    } catch (error) { return []; }
};

export const updateScheduledPayment = async (
    id: number,
    amount: number,
    type: 'INCOME' | 'EXPENSE',
    account_id: number,
    title: string,
    frequency: string,
    next_due_date: string,
    end_date: string | null,
    is_active: number,
    category_id: number | null = null 
): Promise<void> => {
    const db = await openDatabase();
    await db.runAsync(
        `UPDATE scheduled_payments 
         SET amount = ?, type = ?, account_id = ?, title = ?, frequency = ?, next_due_date = ?, is_active = ?, category_id = ?
         WHERE id = ?`,
        [amount, type, account_id, title, frequency, next_due_date, is_active, category_id ?? null, id]
    );
};

export const deleteScheduledPayment = async (id: number): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid ID.");
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        await db.runAsync('DELETE FROM pending_approvals WHERE schedule_id = ?', [id]);
        await db.runAsync('DELETE FROM scheduled_payments WHERE id = ?', [id]);
        await db.execAsync('COMMIT;');
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

export const processScheduledPayments = async (): Promise<void> => {
    const db = await openDatabase();
    const now = new Date();
    const dueSchedules = await db.getAllAsync<ScheduledPayment>(
        'SELECT * FROM scheduled_payments WHERE is_active = 1 AND next_due_date <= ?', [now.toISOString()]
    );

    for (const schedule of dueSchedules) {
        await db.execAsync('BEGIN TRANSACTION;');
        try {
            await db.runAsync(
                `INSERT INTO pending_approvals (schedule_id, title, amount, type, due_date, account_id, category_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [schedule.id, schedule.title, schedule.amount, schedule.type, schedule.next_due_date, schedule.account_id, schedule.category_id ?? null]
            );

            if (schedule.frequency === 'ONCE') {
                await db.runAsync('UPDATE scheduled_payments SET is_active = 0 WHERE id = ?', [schedule.id]);
            } else {
                const nextDate = new Date(schedule.next_due_date);
                if (schedule.frequency === 'DAILY') nextDate.setDate(nextDate.getDate() + 1);
                else if (schedule.frequency === 'WEEKLY') nextDate.setDate(nextDate.getDate() + 7);
                else if (schedule.frequency === 'MONTHLY') nextDate.setMonth(nextDate.getMonth() + 1);
                else if (schedule.frequency === 'YEARLY') nextDate.setFullYear(nextDate.getFullYear() + 1);
                await db.runAsync('UPDATE scheduled_payments SET next_due_date = ? WHERE id = ?', [nextDate.toISOString(), schedule.id]);
            }
            await db.execAsync('COMMIT;');
        } catch (error) {
            await db.execAsync('ROLLBACK;');
            console.error("Failed to push schedule to inbox:", schedule.id, error);
        }
    }
};

export const getPendingApprovals = async (): Promise<PendingApproval[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<PendingApproval>('SELECT * FROM pending_approvals ORDER BY due_date ASC');
    } catch (error) { return []; }
};

export const approvePendingPayment = async (pendingId: number): Promise<void> => {
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const pending = await db.getFirstAsync<PendingApproval>('SELECT * FROM pending_approvals WHERE id = ?', [pendingId]);
        if (!pending) throw new Error("Pending payment not found");

        await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, date) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [pending.amount, pending.type, pending.account_id, pending.category_id ?? null, pending.title, 'Approved Scheduled Payment', new Date().toISOString()]
        );

        const balanceModifier = pending.type === 'EXPENSE' ? -pending.amount : pending.amount;
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [balanceModifier, pending.account_id]);

        await db.runAsync('DELETE FROM pending_approvals WHERE id = ?', [pendingId]);
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

export const rejectPendingPayment = async (pendingId: number): Promise<void> => {
    const db = await openDatabase();
    await db.runAsync('DELETE FROM pending_approvals WHERE id = ?', [pendingId]);
};

// ==========================================
// --- UTILITY ---
// ==========================================

export const factoryResetDatabase = async (): Promise<void> => {
    try {
        const db = await openDatabase();
        await db.execAsync('PRAGMA foreign_keys = OFF;');
        
        // --- STORAGE LEAK FIX: Wipe all local images before dropping tables ---
        const allTxs = await db.getAllAsync<Transaction>('SELECT image_uri FROM transactions WHERE image_uri IS NOT NULL');
        for (const tx of allTxs) {
            if (tx.image_uri) await deleteOldImageSafely(tx.image_uri);
        }

        await db.runAsync('DROP TABLE IF EXISTS transactions;');
        await db.runAsync('DROP TABLE IF EXISTS pending_approvals;'); 
        await db.runAsync('DROP TABLE IF EXISTS scheduled_payments;'); 
        await db.runAsync('DROP TABLE IF EXISTS category_budgets;');
        await db.runAsync('DROP TABLE IF EXISTS accounts;');
        await db.runAsync('DROP TABLE IF EXISTS categories;');
        await db.runAsync('DROP TABLE IF EXISTS merchant_rules;');
        await db.execAsync('PRAGMA foreign_keys = ON;');
    } catch (error: any) {
        console.error("Factory Reset failed gracefully:", error);
    }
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
        const allTxs = await getAllTransactions();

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

        // Tally expense transactions for each category within cycle
        const spentByCategory: Record<number, number> = {};
        for (const tx of allTxs) {
            const rawType = String(tx.type || '').trim().toUpperCase();
            if ((rawType === 'EXPENSE' || rawType === 'DEBIT') && tx.category_id) {
                const txDate = parseTxDate(tx.date);
                if (txDate >= startDate && txDate <= endDate) {
                    spentByCategory[tx.category_id] = (spentByCategory[tx.category_id] || 0) + Math.abs(Number(tx.amount) || 0);
                }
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
}

export const syncGroupBalanceToLocalIou = async (
    personName: string,
    amount: number,
    direction: 'THEY_OWE_YOU' | 'YOU_OWE_THEM',
    groupName: string
): Promise<GroupIouSyncResult> => {
    if (!personName || isNaN(amount) || amount <= 0) {
        throw new Error('Invalid person name or amount for IOU sync.');
    }
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const cleanName = personName.trim();
        // Check if IOU account with this name already exists
        const existingAccs = await db.getAllAsync<Account>(
            "SELECT * FROM accounts WHERE type = 'IOU' AND LOWER(name) = LOWER(?) LIMIT 1;",
            [cleanName]
        );

        let accountId: number;
        let prevBal = 0;
        let newBal = 0;
        const delta = direction === 'THEY_OWE_YOU' ? amount : -amount;

        if (existingAccs.length > 0) {
            const acc = existingAccs[0];
            accountId = acc.id;
            prevBal = acc.balance;
            newBal = parseFloat((prevBal + delta).toFixed(2));
            await db.runAsync(
                'UPDATE accounts SET balance = ? WHERE id = ?;',
                [newBal, accountId]
            );
        } else {
            prevBal = 0;
            newBal = parseFloat(delta.toFixed(2));
            const insertRes = await db.runAsync(
                'INSERT INTO accounts (name, type, balance, currency) VALUES (?, ?, ?, ?);',
                [cleanName, 'IOU', newBal, 'INR']
            );
            accountId = insertRes.lastInsertRowId;
        }

        const nowIso = new Date().toISOString();
        const txType = direction === 'THEY_OWE_YOU' ? 'INCOME' : 'EXPENSE';
        const title = direction === 'THEY_OWE_YOU'
            ? `${cleanName} owes you`
            : `You owe ${cleanName}`;
        const note = `Synced from Group: ${groupName}`;

        await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, date)
             VALUES (?, ?, ?, NULL, NULL, ?, ?, NULL, ?);`,
            [amount, txType, accountId, title, note, nowIso]
        );

        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
        return {
            accountId,
            accountName: cleanName,
            previousBalance: prevBal,
            newBalance: newBal,
            direction,
            amountAdded: amount,
        };
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

export const syncMultipleGroupBalancesToLocalIou = async (
    items: Array<{
        personName: string;
        amount: number;
        direction: 'THEY_OWE_YOU' | 'YOU_OWE_THEM';
    }>,
    groupName: string
): Promise<GroupIouSyncResult[]> => {
    const results: GroupIouSyncResult[] = [];
    for (const item of items) {
        if (item.amount > 0 && item.personName) {
            const res = await syncGroupBalanceToLocalIou(item.personName, item.amount, item.direction, groupName);
            results.push(res);
        }
    }
    return results;
};