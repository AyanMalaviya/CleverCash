// src/database/services.ts
import { openDatabase } from './db';
import { Account, Transaction, AccountType, TransactionType, Category, RecurringTransaction } from '../types/database';

// --- ACCOUNT OPERATIONS ---

export const addAccount = async (name: string, type: AccountType, balance: number = 0.0): Promise<number> => {
    try {
        const db = await openDatabase();
        
        const safeName = name?.trim() || 'Unnamed Account';
        const safeType = type ?? 'CASH';
        const safeBalance = isNaN(balance) ? 0 : Number(balance);
        const safeCurrency = 'INR';

        const result = await db.runAsync(
            'INSERT INTO accounts (name, type, balance, currency) VALUES (?, ?, ?, ?)',
            [safeName, safeType, safeBalance, safeCurrency]
        );
        return result.lastInsertRowId;
    } catch (error: any) {
        console.error("Native SQLite Driver Error Intercepted:", error);
        throw new Error("The database is currently busy. Please wait a second and try again.");
    }
};

export const getAccounts = async (): Promise<Account[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<Account>('SELECT * FROM accounts');
    } catch (error: any) {
        console.error("Safe catch - getAccounts:", error.message);
        return []; 
    }
};

export const updateAccount = async (id: number, name: string, type: AccountType, balance: number): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Update Account: Invalid account ID.");
    
    const db = await openDatabase();
    const safeName = name?.trim() || 'Unnamed Account';
    const safeType = type ?? 'CASH';
    const safeBalance = isNaN(balance) ? 0 : Number(balance);

    await db.runAsync(
        'UPDATE accounts SET name = ?, type = ?, balance = ? WHERE id = ?',
        [safeName, safeType, safeBalance, id]
    );
};

export const deleteAccount = async (id: number): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Delete Account: Invalid account ID.");
    
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        await db.runAsync('DELETE FROM transactions WHERE account_id = ? OR to_account_id = ?', [id, id]);
        await db.runAsync('DELETE FROM recurring_transactions WHERE account_id = ?', [id]);
        await db.runAsync('DELETE FROM accounts WHERE id = ?', [id]);
        await db.execAsync('COMMIT;');
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        console.error("Failed to delete account:", error);
        throw error;
    }
};

// --- TRANSACTION OPERATIONS ---

export const addTransaction = async (
    amount: number, type: TransactionType, accountId: number, title: string, categoryId?: number | null, notes?: string | null
): Promise<number> => {
    if (!accountId || isNaN(accountId)) throw new Error("Add Transaction: No valid account selected.");

    const db = await openDatabase();
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    const safeType = type ?? 'EXPENSE';
    const safeAccountId = Number(accountId);
    const safeCategoryId = categoryId ? Number(categoryId) : null; 
    const safeTitle = title?.trim() || 'Untitled';
    const safeNotes = notes?.trim() || null;

    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const result = await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, category_id, title, notes) VALUES (?, ?, ?, ?, ?, ?)`,
            [safeAmount, safeType, safeAccountId, safeCategoryId, safeTitle, safeNotes]
        );

        const balanceModifier = safeType === 'EXPENSE' ? -safeAmount : safeAmount;
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [balanceModifier, safeAccountId]);

        await db.execAsync('COMMIT;');
        return result.lastInsertRowId;
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        console.error("Failed to add transaction:", error);
        throw error;
    }
};

export const addTransfer = async (
    amount: number, fromAccountId: number, toAccountId: number, title: string, notes?: string | null
): Promise<number> => {
    if (!fromAccountId || isNaN(fromAccountId)) throw new Error("Transfer: Invalid source account.");
    if (!toAccountId || isNaN(toAccountId)) throw new Error("Transfer: Invalid destination account.");
    if (fromAccountId === toAccountId) throw new Error("Transfer: Source and destination cannot be the same.");

    const db = await openDatabase();
    const safeAmount = isNaN(amount) ? 0 : Number(amount);
    
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const result = await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, to_account_id, title, notes) VALUES (?, 'TRANSFER', ?, ?, ?, ?)`,
            [safeAmount, fromAccountId, toAccountId, title?.trim() || 'Transfer', notes?.trim() || null]
        );

        await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [safeAmount, fromAccountId]);
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [safeAmount, toAccountId]);

        await db.execAsync('COMMIT;');
        return result.lastInsertRowId;
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        console.error("Failed to execute transfer:", error);
        throw error;
    }
};

export const updateTransaction = async (
    id: number, newAmount: number, newType: TransactionType, newAccountId: number, title: string, date: string, newCategoryId?: number | null
): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Update Transaction: Invalid transaction ID.");
    if (!newAccountId || isNaN(newAccountId)) throw new Error("Update Transaction: Invalid account ID.");

    const db = await openDatabase();
    const safeAmount = isNaN(newAmount) ? 0 : Number(newAmount);
    
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const oldTx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (!oldTx) throw new Error("Transaction not found");

        if (oldTx.type === 'TRANSFER' && oldTx.to_account_id) {
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldTx.amount, oldTx.account_id]); 
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [oldTx.amount, oldTx.to_account_id]);
        } else {
            const oldModifier = oldTx.type === 'EXPENSE' ? oldTx.amount : -oldTx.amount;
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldModifier, oldTx.account_id]);
        }

        if (newType === 'TRANSFER') throw new Error("Transfers cannot be updated directly. Please delete and recreate.");

        const newModifier = newType === 'EXPENSE' ? -safeAmount : safeAmount;
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [newModifier, newAccountId]);

        await db.runAsync(
            'UPDATE transactions SET amount = ?, type = ?, account_id = ?, category_id = ?, title = ?, date = ? WHERE id = ?',
            [safeAmount, newType, newAccountId, newCategoryId ? Number(newCategoryId) : null, title?.trim() || 'Untitled', date || new Date().toISOString(), id]
        );

        await db.execAsync('COMMIT;');
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        console.error("Failed to update transaction:", error);
        throw error;
    }
};

export const deleteTransaction = async (id: number): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Delete Transaction: Invalid transaction ID.");

    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const tx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (tx) {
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
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        console.error("Failed to delete transaction:", error);
        throw error;
    }
};

export const getTransactionsByAccount = async (accountId: number): Promise<Transaction[]> => {
    if (!accountId || isNaN(accountId)) return [];
    try {
        const db = await openDatabase();
        return await db.getAllAsync<Transaction>(
            'SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ? ORDER BY date DESC', [accountId, accountId]
        );
    } catch (error: any) {
        console.error("Safe catch - getTransactionsByAccount:", error.message);
        return [];
    }
};

export const getAllTransactions = async (): Promise<Transaction[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<Transaction>('SELECT * FROM transactions ORDER BY date DESC LIMIT 500');
    } catch (error: any) {
        console.error("Safe catch - getAllTransactions:", error.message);
        return [];
    }
};

// --- CATEGORY OPERATIONS ---

export const getCategories = async (): Promise<Category[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<Category>('SELECT * FROM categories ORDER BY name ASC');
    } catch (error: any) {
        console.error("Safe catch - getCategories:", error.message);
        return [];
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

export const updateCategory = async (id: number, name: string): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Update Category: Invalid category ID.");
    const db = await openDatabase();
    await db.runAsync('UPDATE categories SET name = ? WHERE id = ?', [name?.trim() || 'Updated Category', id]);
};

export const deleteCategory = async (id: number): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Delete Category: Invalid category ID.");
    
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        await db.runAsync('UPDATE transactions SET category_id = NULL WHERE category_id = ?', [id]);
        await db.runAsync('UPDATE recurring_transactions SET category_id = NULL WHERE category_id = ?', [id]);
        await db.runAsync('DELETE FROM categories WHERE id = ?', [id]);
        await db.execAsync('COMMIT;');
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        console.error("Failed to delete category:", error);
        throw error;
    }
};

export const setupDefaultCategories = async (): Promise<void> => {
    const categories = await getCategories();
    if (categories.length === 0) {
        const defaults = [
            { name: 'Income & Allowance', icon: 'cash-multiple', color: '#4caf50' },
            { name: 'Investments', icon: 'trending-up', color: '#3f51b5' },
            { name: 'Food', icon: 'silverware-fork-knife', color: '#ff5722' },
            { name: 'Groceries', icon: 'cart-outline', color: '#ff9800' },
            { name: 'Transport', icon: 'train-car', color: '#2196f3' },
            { name: 'Utilities', icon: 'lightning-bolt', color: '#9c27b0' },
            { name: 'Shopping', icon: 'shopping-outline', color: '#e91e63' },
            { name: 'Entertainment', icon: 'movie-open-outline', color: '#673ab7' },
            { name: 'Health', icon: 'medical-bag', color: '#d32f2f' },
            { name: 'Miscellaneous', icon: 'dots-horizontal-circle-outline', color: '#9e9e9e' }
        ];
        for (const cat of defaults) {
            await addCategory(cat.name, cat.icon, cat.color);
        }
    }
};

// --- RECURRING TRANSACTIONS ---

export const addRecurringTransaction = async (
    amount: number, type: 'INCOME' | 'EXPENSE', accountId: number, title: string, frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY', nextDueDate: string, categoryId?: number | null
): Promise<number> => {
    if (!accountId || isNaN(accountId)) throw new Error("Recurring: Invalid account ID.");
    
    const db = await openDatabase();
    const result = await db.runAsync(
        `INSERT INTO recurring_transactions (amount, type, account_id, category_id, title, frequency, next_due_date) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [isNaN(amount) ? 0 : Number(amount), type ?? 'EXPENSE', accountId, categoryId ? Number(categoryId) : null, title?.trim() || 'Recurring', frequency, nextDueDate]
    );
    return result.lastInsertRowId;
};

export const processRecurringTransactions = async (): Promise<void> => {
    const db = await openDatabase();
    const now = new Date();
    
    const dueRecurring = await db.getAllAsync<RecurringTransaction>(
        'SELECT * FROM recurring_transactions WHERE is_active = 1 AND next_due_date <= ?', [now.toISOString()]
    );

    for (const rt of dueRecurring) {
        await db.execAsync('BEGIN TRANSACTION;');
        try {
            await db.runAsync(
                `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, date) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [rt.amount, rt.type, rt.account_id, rt.category_id, rt.title, 'Automated recurring log', rt.next_due_date]
            );

            const balanceModifier = rt.type === 'EXPENSE' ? -rt.amount : rt.amount;
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [balanceModifier, rt.account_id]);

            const currentDue = new Date(rt.next_due_date);
            if (rt.frequency === 'DAILY') currentDue.setDate(currentDue.getDate() + 1);
            else if (rt.frequency === 'WEEKLY') currentDue.setDate(currentDue.getDate() + 7);
            else if (rt.frequency === 'MONTHLY') currentDue.setMonth(currentDue.getMonth() + 1);
            else if (rt.frequency === 'YEARLY') currentDue.setFullYear(currentDue.getFullYear() + 1);

            await db.runAsync('UPDATE recurring_transactions SET next_due_date = ? WHERE id = ?', [currentDue.toISOString(), rt.id]);
            await db.execAsync('COMMIT;');
        } catch (error) {
            await db.execAsync('ROLLBACK;');
            console.error("Failed to process recurring transaction:", rt.id, error);
        }
    }
};

export const getRecurringTransactions = async (): Promise<RecurringTransaction[]> => {
    try {
        const db = await openDatabase();
        return await db.getAllAsync<RecurringTransaction>('SELECT * FROM recurring_transactions ORDER BY next_due_date ASC');
    } catch (error: any) {
        console.error("Safe catch - getRecurringTransactions:", error.message);
        return [];
    }
};

export const deleteRecurringTransaction = async (id: number): Promise<void> => {
    if (!id || isNaN(id)) throw new Error("Delete Recurring: Invalid ID.");
    const db = await openDatabase();
    await db.runAsync('DELETE FROM recurring_transactions WHERE id = ?', [id]);
};

// --- UTILITY ---
export const factoryResetDatabase = async (): Promise<void> => {
    try {
        const db = await openDatabase();
        await db.execAsync('PRAGMA foreign_keys = OFF;');
        await db.runAsync('DROP TABLE IF EXISTS transactions;');
        await db.runAsync('DROP TABLE IF EXISTS recurring_transactions;');
        await db.runAsync('DROP TABLE IF EXISTS accounts;');
        await db.runAsync('DROP TABLE IF EXISTS categories;');
        await db.runAsync('DROP TABLE IF EXISTS merchant_rules;');
        await db.execAsync('PRAGMA foreign_keys = ON;');
    } catch (error: any) {
        console.error("Factory Reset failed gracefully:", error);
    }
};