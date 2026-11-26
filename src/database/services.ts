// src/database/services.ts
import { openDatabase } from './db';
import { 
    Account, BalanceAdjustment, Transaction, AccountType, TransactionType, Category, CategorySortMode,
    ScheduledPayment, PendingApproval, BudgetPeriod, CategoryBudget, 
    CategoryBudgetProgress, BudgetPeriodSummary, RecycleBinItem 
} from '../types/database';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { triggerAutoBackupAfterTransaction } from '../services/AutoBackupService';
import { checkAndNotifyBudgetCrossing } from '../services/BudgetAlertService';
import { insertActivityLogWithDb } from '../services/ActivityLogService';
import { parseTxDate, sortTransactionsChronoDesc, round2 } from '../utils/balanceTimeline';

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

export const updateAccount = async (
    id: number,
    name: string,
    type: AccountType,
    balance: number,
    initialBalance?: number,
    balanceUpdateMode: BalanceUpdateMode = 'ADJUSTMENT'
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

    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const existing = await db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [id]);
        if (!existing) {
            await db.runAsync(
                'UPDATE accounts SET name = ?, type = ?, balance = ? WHERE id = ?',
                [cleanName, cleanType, safeBalance, id]
            );
            await db.execAsync('COMMIT;');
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
            const nowIso = new Date().toISOString();
            await db.runAsync(
                'INSERT INTO balance_adjustments (account_id, previous_balance, new_balance, delta, date, note) VALUES (?, ?, ?, ?, ?, ?)',
                [id, existing.balance, safeBalance, delta, nowIso, 'Balance updated in Manage Accounts']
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

        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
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
        const accountRow = await db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [id]);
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
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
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
    const db = await openDatabase();
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();

    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const result = await db.runAsync(
            "INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, date) VALUES (?, 'INCOME', ?, ?, ?, ?, ?, ?)",
            [safeAmount, Number(targetAccountId), Number(personAccountId), categoryId ? Number(categoryId) : null, title?.trim() || 'Income Received', notes?.trim() || null, finalDate]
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

export const addPocketMoneyTransaction = addDirectIncomeTransaction;

export const clearAccountTransactions = async (id: number, rollbackOtherAccounts: boolean = false): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid account ID.");
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const accountRow = await db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [id]);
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
    amount: number, type: TransactionType, accountId: number, title: string, categoryId?: number | null, notes?: string | null, imageUri?: string | null, date?: string | null, isAiGenerated: number = 0
): Promise<number> => {
    if (!accountId || isNaN(accountId)) throw new Error("No valid account selected.");
    const db = await openDatabase();
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();
    
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const result = await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, image_uri, date, is_ai_generated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [safeAmount, type ?? 'EXPENSE', Number(accountId), categoryId ? Number(categoryId) : null, title?.trim() || 'Untitled', notes?.trim() || null, imageUri || null, finalDate, isAiGenerated ? 1 : 0]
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

        // --- FIX: Explicitly set to_account_id = NULL so transfers edited to expense/income don't leave orphaned foreign accounts ---
        await db.runAsync(
            'UPDATE transactions SET amount = ?, type = ?, account_id = ?, to_account_id = NULL, category_id = ?, title = ?, date = ?, notes = ?, image_uri = ? WHERE id = ?',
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
    if (!id || !from_account_id || !to_account_id || from_account_id === to_account_id) {
        throw new Error("Invalid transfer parameters. Both accounts must be selected and different.");
    }
    const db = await openDatabase();
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const finalDate = date || new Date().toISOString();

    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const oldTx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (!oldTx) throw new Error("Transfer not found");

        // Revert old transaction balances reliably regardless of former type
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

        // Apply new transfer balances
        await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, from_account_id]);
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [safeAmount, to_account_id]);

        await db.runAsync(
            `UPDATE transactions 
             SET amount = ?, type = 'TRANSFER', account_id = ?, to_account_id = ?, title = ?, date = ?, notes = ? 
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

export const deleteTransaction = async (
    id: number, 
    permanent: boolean = false, 
    revertBalance: boolean = true
): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Invalid ID.");
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const tx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (tx) {
            // Revert account balances UNLESS caller explicitly requested to preserve balances (e.g. IOU cleanup)
            if (revertBalance) {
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
                        JSON.stringify({ ...tx, _skip_balance_rollback: !revertBalance }),
                        new Date().toISOString()
                    ]
                );
            }

            await db.runAsync('DELETE FROM transactions WHERE id = ?', [id]);
            const revertedDelta = !revertBalance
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
                    : 'Moved to Recycle Bin (recoverable for 7 days).',
                accountId: tx.account_id,
                accountName,
                previousValue: String(tx.amount),
                delta: revertedDelta,
                source: permanent ? 'Permanent Delete' : 'Recycle Bin',
            });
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

export const deleteTransactions = async (
    ids: number[], 
    permanent: boolean = false, 
    revertBalance: boolean = true
): Promise<number> => {
    if (!ids || ids.length === 0) return 0;
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    let deletedCount = 0;
    const affectedCategories = new Set<number>();
    try {
        for (const id of ids) {
            if (!id || isNaN(id)) continue;
            const tx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
            if (tx) {
                if (revertBalance) {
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
                            JSON.stringify({ ...tx, _skip_balance_rollback: !revertBalance }),
                            new Date().toISOString()
                        ]
                    );
                }

                await db.runAsync('DELETE FROM transactions WHERE id = ?', [id]);
                const revertedDelta = !revertBalance
                    ? 0
                    : tx.type === 'INCOME'
                        ? -tx.amount
                        : tx.amount;
                await insertActivityLogWithDb(db, {
                    category: 'BALANCE',
                    action: 'TX_DELETED',
                    title: `Deleted ${tx.type.toLowerCase()} "${tx.title}"`,
                    details: permanent ? 'Permanently bulk deleted.' : 'Bulk moved to Recycle Bin.',
                    accountId: tx.account_id,
                    accountName,
                    previousValue: String(tx.amount),
                    delta: revertedDelta,
                    source: permanent ? 'Permanent Delete' : 'Recycle Bin',
                });
                deletedCount++;
                if (tx.category_id) affectedCategories.add(tx.category_id);
            }
        }
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
        affectedCategories.forEach(catId => {
            checkAndNotifyBudgetCrossing(catId).catch(() => {});
        });
        return deletedCount;
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

// ==========================================
// --- RECYCLE BIN SERVICES (7-Day Safety Net) ---
// ==========================================

export const purgeExpiredRecycleBinItems = async (retentionDays: number = 7): Promise<number> => {
    try {
        const db = await openDatabase();
        const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
        const expiredItems = await db.getAllAsync<RecycleBinItem>(
            'SELECT * FROM recycle_bin WHERE deleted_at <= ?',
            [cutoffDate]
        );

        for (const item of expiredItems) {
            try {
                const payload = JSON.parse(item.payload);
                if (payload.image_uri) {
                    await deleteOldImageSafely(payload.image_uri);
                }
            } catch { /* ignore parse error */ }
        }

        const result = await db.runAsync('DELETE FROM recycle_bin WHERE deleted_at <= ?', [cutoffDate]);
        return result.changes;
    } catch (error) {
        console.warn('[RecycleBin] Purge expired error:', error);
        return 0;
    }
};

export const getRecycleBinItems = async (): Promise<RecycleBinItem[]> => {
    try {
        await purgeExpiredRecycleBinItems(7).catch(() => {});
        const db = await openDatabase();
        return await db.getAllAsync<RecycleBinItem>(
            'SELECT * FROM recycle_bin ORDER BY deleted_at DESC'
        );
    } catch (error) {
        return [];
    }
};

export const getRecycleBinCount = async (): Promise<number> => {
    try {
        await purgeExpiredRecycleBinItems(7).catch(() => {});
        const db = await openDatabase();
        const row = await db.getFirstAsync<{ count: number }>('SELECT COUNT(*) as count FROM recycle_bin');
        return row?.count ?? 0;
    } catch {
        return 0;
    }
};

export const restoreRecycleBinItem = async (binId: number): Promise<boolean> => {
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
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

        await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, is_ai_generated, date)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
                tx.date || new Date().toISOString()
            ]
        );

        // Re-apply the restored transaction to account balance UNLESS it was deleted with skip_balance_rollback
        const skipBalanceRollback = Boolean((tx as any)._skip_balance_rollback);
        if (!skipBalanceRollback) {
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
        await db.execAsync('COMMIT;');

        triggerAutoBackupAfterTransaction();
        if (targetCategoryId) {
            checkAndNotifyBudgetCrossing(targetCategoryId).catch(() => {});
        }
        return true;
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

export const restoreRecycleBinItems = async (binIds: number[]): Promise<number> => {
    if (!binIds || binIds.length === 0) return 0;
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    let restoredCount = 0;
    const affectedCategories = new Set<number>();
    try {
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

            await db.runAsync(
                `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, is_ai_generated, date)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
                    tx.date || new Date().toISOString()
                ]
            );

            const skipBalanceRollback = Boolean((tx as any)._skip_balance_rollback);
            if (!skipBalanceRollback) {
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
            restoredCount++;
            if (targetCategoryId) affectedCategories.add(targetCategoryId);
        }
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
        affectedCategories.forEach(catId => {
            checkAndNotifyBudgetCrossing(catId).catch(() => {});
        });
        return restoredCount;
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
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
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    let deletedCount = 0;
    try {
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
        await db.execAsync('COMMIT;');
        return deletedCount;
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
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
    } catch (error) { return []; }
};

export const getAllTransactions = async (): Promise<Transaction[]> => {
    try {
        const db = await openDatabase();
        const rows = await db.getAllAsync<Transaction>('SELECT * FROM transactions ORDER BY date DESC, id DESC');
        return sortTransactionsChronoDesc(rows);
    } catch (error) { return []; }
};

export const getAiGeneratedTransactions = async (limit: number = 20): Promise<Transaction[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<Transaction>(
            'SELECT * FROM transactions WHERE is_ai_generated = 1 ORDER BY date DESC, id DESC LIMIT ?',
            [limit]
        );
    } catch (error) { return []; }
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
    const accRow = await db.getFirstAsync<{ name: string }>('SELECT name FROM accounts WHERE id = ?', [account_id]);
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
        // Prevent duplicate pending entries for the same schedule
        const existing = await db.getFirstAsync<PendingApproval>(
            'SELECT id FROM pending_approvals WHERE schedule_id = ?',
            [schedule.id]
        );
        if (existing) {
            continue;
        }

        await db.execAsync('BEGIN TRANSACTION;');
        try {
            await db.runAsync(
                `INSERT INTO pending_approvals (schedule_id, title, amount, type, due_date, account_id, category_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [schedule.id, schedule.title, schedule.amount, schedule.type, schedule.next_due_date, schedule.account_id, schedule.category_id ?? null]
            );

            // Do NOT mark ONCE schedules as inactive (completed) before the user accepts them.
            // A one-time schedule is only marked completed once approved or skipped.
            if (schedule.frequency !== 'ONCE') {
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

        // If this pending approval was for a ONCE schedule, now mark the schedule completed
        if (pending.schedule_id) {
            const sched = await db.getFirstAsync<ScheduledPayment>('SELECT * FROM scheduled_payments WHERE id = ?', [pending.schedule_id]);
            if (sched && sched.frequency === 'ONCE') {
                await db.runAsync('UPDATE scheduled_payments SET is_active = 0 WHERE id = ?', [sched.id]);
            }
        }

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
    const pending = await db.getFirstAsync<PendingApproval>('SELECT * FROM pending_approvals WHERE id = ?', [pendingId]);
    if (pending && pending.schedule_id) {
        const sched = await db.getFirstAsync<ScheduledPayment>('SELECT * FROM scheduled_payments WHERE id = ?', [pending.schedule_id]);
        if (sched && sched.frequency === 'ONCE') {
            await db.runAsync('UPDATE scheduled_payments SET is_active = 0 WHERE id = ?', [sched.id]);
        }
    }
    await db.runAsync('DELETE FROM pending_approvals WHERE id = ?', [pendingId]);
};

export const snoozePendingApproval = async (pendingId: number, newDueDate: string): Promise<PendingApproval | null> => {
    const db = await openDatabase();
    const pending = await db.getFirstAsync<PendingApproval>('SELECT * FROM pending_approvals WHERE id = ?', [pendingId]);
    await db.runAsync('UPDATE pending_approvals SET due_date = ? WHERE id = ?', [newDueDate, pendingId]);
    if (pending && pending.schedule_id) {
        // Also update parent schedule's next_due_date and ensure it is active (not marked completed)
        await db.runAsync(
            'UPDATE scheduled_payments SET next_due_date = ?, is_active = 1 WHERE id = ?',
            [newDueDate, pending.schedule_id]
        );
    }
    return await db.getFirstAsync<PendingApproval>('SELECT * FROM pending_approvals WHERE id = ?', [pendingId]);
};

export const delayScheduledPayment = async (scheduleId: number, newDueDate: string): Promise<ScheduledPayment | null> => {
    const db = await openDatabase();
    await db.runAsync('UPDATE scheduled_payments SET next_due_date = ?, is_active = 1 WHERE id = ?', [newDueDate, scheduleId]);
    // Also update any pending approvals associated with this schedule if present
    await db.runAsync('UPDATE pending_approvals SET due_date = ? WHERE schedule_id = ?', [newDueDate, scheduleId]).catch(() => {});
    return await db.getFirstAsync<ScheduledPayment>('SELECT * FROM scheduled_payments WHERE id = ?', [scheduleId]);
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
        await db.runAsync('DROP TABLE IF EXISTS balance_adjustments;');
        await db.runAsync('DROP TABLE IF EXISTS activity_logs;');
        await db.runAsync('DROP TABLE IF EXISTS recycle_bin;');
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
    const safeAmount = Math.round(amount * 100) / 100;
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
        const targetDelta = direction === 'THEY_OWE_YOU' ? safeAmount : -safeAmount;

        if (existingAccs.length > 0) {
            const acc = existingAccs[0];
            accountId = acc.id;
            prevBal = acc.balance;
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
        const title = direction === 'THEY_OWE_YOU'
            ? `${cleanName} owes you`
            : `You owe ${cleanName}`;

        // Check for any existing synced transactions for this exact person and group
        const existingSyncTxs = await db.getAllAsync<Transaction>(
            `SELECT * FROM transactions 
             WHERE (account_id = ? OR to_account_id = ?)
               AND notes LIKE ?
             ORDER BY id ASC;`,
            [accountId, accountId, `%Synced from Group: ${groupName}%`]
        );

        if (existingSyncTxs.length > 0) {
            // Self-heal: If previous runs created duplicate entries, remove all extras
            const primaryTx = existingSyncTxs[0];
            for (let i = 1; i < existingSyncTxs.length; i++) {
                await db.runAsync('DELETE FROM transactions WHERE id = ?;', [existingSyncTxs[i].id]);
            }

            const oldAmount = primaryTx.amount;
            const oldDirection = (primaryTx.type === 'EXPENSE' && primaryTx.account_id === accountId)
                ? 'YOU_OWE_THEM'
                : 'THEY_OWE_YOU';
            const oldDelta = oldDirection === 'THEY_OWE_YOU' ? oldAmount : -oldAmount;

            if (oldAmount === safeAmount && oldDirection === direction && existingSyncTxs.length === 1) {
                // Exactly matches, already synced! Do not duplicate balance or transactions!
                await db.execAsync('COMMIT;');
                return {
                    accountId,
                    accountName: cleanName,
                    previousBalance: prevBal,
                    newBalance: prevBal,
                    direction,
                    amountAdded: 0,
                };
            }

            // Adjust balance: remove oldDelta and apply targetDelta
            newBal = parseFloat((prevBal - oldDelta + targetDelta).toFixed(2));
            await db.runAsync('UPDATE accounts SET balance = ? WHERE id = ?;', [newBal, accountId]);
            if (Math.abs(newBal - prevBal) > 0.001) {
                await insertActivityLogWithDb(db, {
                    category: 'BALANCE',
                    action: 'GROUP_IOU_SYNCED',
                    title: `Synced group IOU "${cleanName}"`,
                    details: `Updated from CleverSplit group "${groupName}".`,
                    accountId,
                    accountName: cleanName,
                    previousValue: String(prevBal),
                    newValue: String(newBal),
                    delta: round2(newBal - prevBal),
                    source: 'CleverSplit Sync',
                });
            }

            // Update primary transaction with correct amount, type and direction
            if (direction === 'THEY_OWE_YOU') {
                await db.runAsync(
                    `UPDATE transactions 
                     SET amount = ?, type = 'TRANSFER', account_id = ?, to_account_id = ?, title = ?, notes = ?, date = ?
                     WHERE id = ?;`,
                    [safeAmount, accountId, accountId, title, note, nowIso, primaryTx.id]
                );
            } else {
                await db.runAsync(
                    `UPDATE transactions 
                     SET amount = ?, type = 'EXPENSE', account_id = ?, to_account_id = NULL, title = ?, notes = ?, date = ?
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
                title: `Synced group IOU "${cleanName}"`,
                details: `Imported from CleverSplit group "${groupName}".`,
                accountId,
                accountName: cleanName,
                previousValue: String(prevBal),
                newValue: String(newBal),
                delta: round2(newBal - prevBal),
                source: 'CleverSplit Sync',
            });

            if (direction === 'THEY_OWE_YOU') {
                // Money lent to friend: recorded as TRANSFER into friend's IOU account
                await db.runAsync(
                    `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, date)
                     VALUES (?, 'TRANSFER', ?, ?, NULL, ?, ?, NULL, ?);`,
                    [safeAmount, accountId, accountId, title, note, nowIso]
                );
            } else {
                // You owe friend: recorded as EXPENSE on the friend's IOU account
                await db.runAsync(
                    `INSERT INTO transactions (amount, type, account_id, to_account_id, category_id, title, notes, image_uri, date)
                     VALUES (?, 'EXPENSE', ?, NULL, NULL, ?, ?, NULL, ?);`,
                    [safeAmount, accountId, title, note, nowIso]
                );
            }
        }

        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
        return {
            accountId,
            accountName: cleanName,
            previousBalance: prevBal,
            newBalance: newBal,
            direction,
            amountAdded: safeAmount,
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
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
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
                await db.execAsync('ROLLBACK;');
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

        const res = await db.runAsync(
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
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
        return { count: res.changes, cutoffDate: finalCutoffDate };
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

/**
 * Clears all transaction history for an IOU account WITHOUT modifying its current balance.
 */
export const clearIouHistoryKeepBalance = async (iouAccountId: number): Promise<number> => {
    if (!iouAccountId || isNaN(iouAccountId)) throw new Error("Invalid account ID.");
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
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
        await db.execAsync('COMMIT;');
        triggerAutoBackupAfterTransaction();
        return res.changes;
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

// ==========================================
// --- ACCOUNT BALANCE AUDIT & RECONCILIATION ---
// ==========================================

export interface AccountAuditFilterOptions {
    startDate?: Date | null;
    endDate?: Date | null;
}

export interface AccountAuditSummary {
    accountId: number;
    accountName: string;
    accountType: AccountType;
    storedBalance: number;
    totalIncome: number;
    totalExpense: number;
    totalTransferOut: number;
    totalTransferIn: number;
    totalPocketMoneyIn: number;
    netTransactionSum: number;
    initialBalance: number;
    inferredInitialBalance: boolean;
    expectedBalance: number;
    drift: number;
    hasDrift: boolean;
    transactionCount: number;
    // Period-aware breakdown fields
    isFiltered: boolean;
    periodOpeningBalance: number;
    periodClosingBalance: number;
    afterPeriodNet: number;
    beforeTransactionCount: number;
    afterTransactionCount: number;
    allTimeNet: number;
    allTimeTransactionCount: number;
    totalAdjustments: number;
    periodAdjustments: number;
}

interface ComputedLedgerStats {
    totalIncome: number;
    totalExpense: number;
    totalTransferOut: number;
    totalTransferIn: number;
    totalPocketMoneyIn: number;
    netTransactionSum: number;
    transactionCount: number;
    beforeNet: number;
    afterNet: number;
    beforeTransactionCount: number;
    afterTransactionCount: number;
    allTimeNet: number;
    allTimeTransactionCount: number;
}

/**
 * Computes signed ledger effects for a single account directly from its rows so that
 * self-transfers (e.g. group IOU THEY_OWE_YOU syncs), gift-income metadata (`to_account_id`),
 * and mixed SQLite date strings match balance mutations 1:1.
 */
const computeAccountLedgerStats = (
    txs: Transaction[],
    accountId: number,
    accountType: AccountType,
    filter?: AccountAuditFilterOptions
): ComputedLedgerStats => {
    const startMs = filter?.startDate ? filter.startDate.getTime() : null;
    const endMs = filter?.endDate ? filter.endDate.getTime() : null;

    let totalIncome = 0;
    let totalExpense = 0;
    let totalTransferOut = 0;
    let totalTransferIn = 0;
    let totalPocketMoneyIn = 0;
    let netTransactionSum = 0;
    let transactionCount = 0;

    let beforeNet = 0;
    let afterNet = 0;
    let beforeTransactionCount = 0;
    let afterTransactionCount = 0;
    let allTimeNet = 0;
    let allTimeTransactionCount = 0;

    for (const tx of txs) {
        const amt = Number(tx.amount) || 0;
        let delta = 0;
        let affectsBalance = false;
        let bucket: 'INC' | 'EXP' | 'TF_IN' | 'TF_OUT' | 'NONE' = 'NONE';

        if (tx.type === 'INCOME') {
            if (tx.account_id === accountId) {
                delta = amt;
                affectsBalance = true;
                bucket = 'INC';
            } else if (tx.to_account_id === accountId) {
                // Pocket money metadata link to a person IOU account never mutates balance
                totalPocketMoneyIn += amt;
            }
        } else if (tx.type === 'EXPENSE') {
            if (tx.account_id === accountId) {
                delta = -amt;
                affectsBalance = true;
                bucket = 'EXP';
            }
        } else if (tx.type === 'TRANSFER') {
            if (tx.account_id === accountId && tx.to_account_id === accountId) {
                // Group sync THEY_OWE_YOU records a self-transfer that credited the IOU balance by +amt
                delta = accountType === 'IOU' ? amt : 0;
                affectsBalance = true;
                bucket = accountType === 'IOU' ? 'TF_IN' : 'NONE';
            } else if (tx.to_account_id === accountId) {
                delta = amt;
                affectsBalance = true;
                bucket = 'TF_IN';
            } else if (tx.account_id === accountId) {
                delta = -amt;
                affectsBalance = true;
                bucket = 'TF_OUT';
            }
        }

        if (!affectsBalance) continue;

        allTimeNet += delta;
        allTimeTransactionCount += 1;

        const txMs = parseTxDate(tx.date).getTime();
        if (startMs !== null && txMs < startMs) {
            beforeNet += delta;
            beforeTransactionCount += 1;
            continue;
        }
        if (endMs !== null && txMs > endMs) {
            afterNet += delta;
            afterTransactionCount += 1;
            continue;
        }

        if (bucket === 'INC') totalIncome += amt;
        else if (bucket === 'EXP') totalExpense += amt;
        else if (bucket === 'TF_IN') totalTransferIn += amt;
        else if (bucket === 'TF_OUT') totalTransferOut += amt;

        netTransactionSum += delta;
        transactionCount += 1;
    }

    const round2 = (n: number) => Math.round(n * 100) / 100;
    return {
        totalIncome: round2(totalIncome),
        totalExpense: round2(totalExpense),
        totalTransferOut: round2(totalTransferOut),
        totalTransferIn: round2(totalTransferIn),
        totalPocketMoneyIn: round2(totalPocketMoneyIn),
        netTransactionSum: round2(netTransactionSum),
        transactionCount,
        beforeNet: round2(beforeNet),
        afterNet: round2(afterNet),
        beforeTransactionCount,
        afterTransactionCount,
        allTimeNet: round2(allTimeNet),
        allTimeTransactionCount,
    };
};

export const getAccountAuditSummary = async (
    accountId: number,
    filter?: AccountAuditFilterOptions
): Promise<AccountAuditSummary | null> => {
    if (!accountId || isNaN(accountId)) return null;
    const db = await openDatabase();

    const account = await db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', [accountId]);
    if (!account) return null;

    const [txs, adjustments] = await Promise.all([
        db.getAllAsync<Transaction>(
            'SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ?',
            [accountId, accountId]
        ),
        db.getAllAsync<BalanceAdjustment>(
            'SELECT * FROM balance_adjustments WHERE account_id = ?',
            [accountId]
        ),
    ]);

    const stats = computeAccountLedgerStats(txs, accountId, account.type, filter);

    const startMs = filter?.startDate ? filter.startDate.getTime() : null;
    const endMs = filter?.endDate ? filter.endDate.getTime() : null;
    let totalAdjustments = 0;
    let beforeAdjustments = 0;
    let afterAdjustments = 0;
    let periodAdjustments = 0;
    for (const adj of adjustments) {
        const d = Number(adj.delta) || 0;
        totalAdjustments += d;
        const adjMs = parseTxDate(adj.date).getTime();
        if (startMs !== null && adjMs < startMs) {
            beforeAdjustments += d;
        } else if (endMs !== null && adjMs > endMs) {
            afterAdjustments += d;
        } else {
            periodAdjustments += d;
        }
    }
    totalAdjustments = round2(totalAdjustments);
    beforeAdjustments = round2(beforeAdjustments);
    afterAdjustments = round2(afterAdjustments);
    periodAdjustments = round2(periodAdjustments);

    const hasExplicitInitial = account.initial_balance !== undefined && account.initial_balance !== null;
    // Legacy accounts created before initial_balance or directly edited earlier when zero transactions exist
    // had SQLite DEFAULT 0.0; if there are no transactions and stored balance != 0, treat stored balance as opening.
    const isZeroTxLegacyOrDirect =
        stats.allTimeTransactionCount === 0 &&
        adjustments.length === 0 &&
        Math.abs(account.balance) > 0.009 &&
        (!hasExplicitInitial || Math.abs(account.initial_balance || 0) <= 0.009);

    let initialBalance = 0;
    let inferredInitialBalance = false;
    if (isZeroTxLegacyOrDirect) {
        initialBalance = Math.round(account.balance * 100) / 100;
        inferredInitialBalance = true;
    } else if (hasExplicitInitial) {
        initialBalance = account.initial_balance as number;
    } else {
        initialBalance = account.type === 'IOU'
            ? 0.0
            : Math.round((account.balance - stats.allTimeNet - totalAdjustments) * 100) / 100;
        inferredInitialBalance = account.type !== 'IOU';
    }

    const expectedBalance = Math.round((initialBalance + stats.allTimeNet + totalAdjustments) * 100) / 100;
    const drift = Math.round((account.balance - expectedBalance) * 100) / 100;
    const hasDrift = Math.abs(drift) > 0.009;

    const isFiltered = Boolean(filter?.startDate || filter?.endDate);
    const periodOpeningBalance = Math.round((initialBalance + stats.beforeNet + beforeAdjustments) * 100) / 100;
    const periodClosingBalance = Math.round((periodOpeningBalance + stats.netTransactionSum + periodAdjustments) * 100) / 100;

    return {
        accountId: account.id,
        accountName: account.name,
        accountType: account.type,
        storedBalance: account.balance,
        totalIncome: stats.totalIncome,
        totalExpense: stats.totalExpense,
        totalTransferOut: stats.totalTransferOut,
        totalTransferIn: stats.totalTransferIn,
        totalPocketMoneyIn: stats.totalPocketMoneyIn,
        netTransactionSum: stats.netTransactionSum,
        initialBalance,
        inferredInitialBalance,
        expectedBalance,
        drift,
        hasDrift,
        transactionCount: stats.transactionCount,
        isFiltered,
        periodOpeningBalance,
        periodClosingBalance,
        afterPeriodNet: round2(stats.afterNet + afterAdjustments),
        beforeTransactionCount: stats.beforeTransactionCount,
        afterTransactionCount: stats.afterTransactionCount,
        allTimeNet: stats.allTimeNet,
        allTimeTransactionCount: stats.allTimeTransactionCount,
        totalAdjustments,
        periodAdjustments,
    };
};

export const auditAllAccounts = async (
    filter?: AccountAuditFilterOptions
): Promise<AccountAuditSummary[]> => {
    const db = await openDatabase();
    const accounts = await db.getAllAsync<Account>('SELECT * FROM accounts ORDER BY type, name');
    const results: AccountAuditSummary[] = [];
    for (const acc of accounts) {
        const summary = await getAccountAuditSummary(acc.id, filter);
        if (summary) results.push(summary);
    }
    return results;
};

/**
 * Re-aligns an account's stored balance by setting it to (initialBalance + allTimeNet + totalAdjustments).
 * Always computes over all-time transactions regardless of UI period filters.
 */
export const recalculateAndSetAccountBalance = async (
    accountId: number,
    initialBalance?: number
): Promise<{ previousBalance: number; newBalance: number }> => {
    const summary = await getAccountAuditSummary(accountId);
    if (!summary) throw new Error("Account not found.");
    const db = await openDatabase();

    const initBal = initialBalance !== undefined ? initialBalance : summary.initialBalance;
    const calculatedNewBal = Math.round((initBal + summary.allTimeNet + summary.totalAdjustments) * 100) / 100;

    await db.runAsync('UPDATE accounts SET balance = ?, initial_balance = ? WHERE id = ?', [calculatedNewBal, initBal, accountId]);
    await insertActivityLogWithDb(db, {
        category: 'BALANCE',
        action: 'BALANCE_RECONCILED',
        title: `Reconciled "${summary.accountName}"`,
        details: 'Matched stored balance to opening balance + recorded ledger transactions.',
        accountId,
        accountName: summary.accountName,
        previousValue: String(summary.storedBalance),
        newValue: String(calculatedNewBal),
        delta: round2(calculatedNewBal - summary.storedBalance),
        source: 'Verify Balances',
    });
    triggerAutoBackupAfterTransaction();

    return {
        previousBalance: summary.storedBalance,
        newBalance: calculatedNewBal,
    };
};

/**
 * Accepts the account's current stored balance as ground truth (e.g. started with an existing
 * balance before tracking transactions, or directly adjusted earlier) and syncs initial_balance
 * so initial_balance + allTimeNet + totalAdjustments === storedBalance.
 */
export const syncAccountOpeningFromCurrentBalance = async (
    accountId: number
): Promise<{ previousInitialBalance: number; newInitialBalance: number; currentBalance: number }> => {
    const summary = await getAccountAuditSummary(accountId);
    if (!summary) throw new Error("Account not found.");
    const db = await openDatabase();

    const newInitialBalance = Math.round((summary.storedBalance - summary.allTimeNet - summary.totalAdjustments) * 100) / 100;
    await db.runAsync('UPDATE accounts SET initial_balance = ? WHERE id = ?', [newInitialBalance, accountId]);
    await insertActivityLogWithDb(db, {
        category: 'BALANCE',
        action: 'OPENING_BALANCE_SYNCED',
        title: `Synced opening balance for "${summary.accountName}"`,
        details: `Accepted current balance ${summary.storedBalance}; updated starting balance.`,
        accountId,
        accountName: summary.accountName,
        previousValue: String(summary.initialBalance),
        newValue: String(newInitialBalance),
        delta: round2(newInitialBalance - summary.initialBalance),
        source: 'Verify Balances',
    });
    triggerAutoBackupAfterTransaction();

    return {
        previousInitialBalance: summary.initialBalance,
        newInitialBalance,
        currentBalance: summary.storedBalance,
    };
};
