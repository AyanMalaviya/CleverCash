// src/database/services.ts
import { openDatabase } from './db';
import { Account, Transaction, AccountType, TransactionType, Category, RecurringTransaction } from '../types/database';

// --- ACCOUNT OPERATIONS ---

export const addAccount = async (
    name: string, 
    type: AccountType, 
    balance: number = 0.0
): Promise<number> => {
    const db = await openDatabase();
    
    // Strict sanitization
    const safeName = name ? name.trim() : 'Unnamed Account';
    const safeType = type ? type : 'CASH';
    const safeBalance = isNaN(balance) ? 0 : balance;
    const safeCurrency = 'INR';

    const result = await db.runAsync(
        'INSERT INTO accounts (name, type, balance, currency) VALUES (?, ?, ?, ?)',
        [safeName, safeType, safeBalance, safeCurrency]
    );
    return result.lastInsertRowId;
};

export const getAccounts = async (): Promise<Account[]> => {
    const db = await openDatabase();
    return await db.getAllAsync<Account>('SELECT * FROM accounts');
};

export const updateAccount = async (
    id: number, 
    name: string, 
    type: AccountType, 
    balance: number
): Promise<void> => {
    const db = await openDatabase();
    const safeName = name ? name.trim() : 'Unnamed Account';
    const safeType = type ? type : 'CASH';
    const safeBalance = isNaN(balance) ? 0 : balance;

    await db.runAsync(
        'UPDATE accounts SET name = ?, type = ?, balance = ? WHERE id = ?',
        [safeName, safeType, safeBalance, id]
    );
};

export const deleteAccount = async (id: number): Promise<void> => {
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
    amount: number,
    type: TransactionType,
    accountId: number,
    title: string,
    categoryId?: number | null,
    notes?: string | null
): Promise<number> => {
    const db = await openDatabase();
    
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const result = await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, category_id, title, notes) 
             VALUES (?, ?, ?, ?, ?, ?)`,
            [amount, type, accountId, categoryId || null, title, notes || null]
        );

        const balanceModifier = type === 'EXPENSE' ? -amount : amount;
        await db.runAsync(
            'UPDATE accounts SET balance = balance + ? WHERE id = ?',
            [balanceModifier, accountId]
        );

        await db.execAsync('COMMIT;');
        return result.lastInsertRowId;
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        console.error("Failed to add transaction:", error);
        throw error;
    }
};

export const addTransfer = async (
    amount: number,
    fromAccountId: number,
    toAccountId: number,
    title: string,
    notes?: string | null
): Promise<number> => {
    const db = await openDatabase();
    
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        // Log the transfer transaction
        const result = await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, to_account_id, title, notes) 
             VALUES (?, 'TRANSFER', ?, ?, ?, ?)`,
            [amount, fromAccountId, toAccountId, title, notes || null]
        );

        // Deduct from Source Account
        await db.runAsync(
            'UPDATE accounts SET balance = balance - ? WHERE id = ?',
            [amount, fromAccountId]
        );

        // Add to Destination Account
        await db.runAsync(
            'UPDATE accounts SET balance = balance + ? WHERE id = ?',
            [amount, toAccountId]
        );

        await db.execAsync('COMMIT;');
        return result.lastInsertRowId;
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        console.error("Failed to execute transfer:", error);
        throw error;
    }
};

export const deleteTransaction = async (id: number): Promise<void> => {
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const tx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        
        if (tx) {
            if (tx.type === 'TRANSFER' && tx.to_account_id) {
                // Reverse the transfer
                await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [tx.amount, tx.account_id]); // Refund source
                await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [tx.amount, tx.to_account_id]); // Deduct destination
            } else {
                // Reverse standard income/expense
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
    const db = await openDatabase();
    return await db.getAllAsync<Transaction>(
        'SELECT * FROM transactions WHERE account_id = ? OR to_account_id = ? ORDER BY date DESC',
        [accountId, accountId]
    );
};

export const getAllTransactions = async (): Promise<Transaction[]> => {
    const db = await openDatabase();
    return await db.getAllAsync<Transaction>('SELECT * FROM transactions ORDER BY date DESC LIMIT 500');
};

export const setupTestAccount = async (): Promise<void> => {
    const accounts = await getAccounts();
    if (accounts.length === 0) {
        await addAccount('Main Bank', 'BANK', 2500.00);
        await addAccount('Pocket Cash', 'CASH', 300.00);
    }
    await setupDefaultCategories();
};

// --- CATEGORY OPERATIONS ---

export const getCategories = async (): Promise<Category[]> => {
    const db = await openDatabase();
    return await db.getAllAsync<Category>('SELECT * FROM categories ORDER BY name ASC');
};

export const addCategory = async (name: string, icon?: string, color?: string): Promise<number> => {
    const db = await openDatabase();
    const safeName = name ? name.trim() : 'New Category';
    const safeIcon = icon ? icon : 'folder';
    const safeColor = color ? color : '#6200ee';

    const result = await db.runAsync(
        'INSERT INTO categories (name, icon, color) VALUES (?, ?, ?)',
        [safeName, safeIcon, safeColor]
    );
    return result.lastInsertRowId;
};

export const updateCategory = async (id: number, name: string): Promise<void> => {
    const db = await openDatabase();
    const safeName = name ? name.trim() : 'Updated Category';
    
    await db.runAsync(
        'UPDATE categories SET name = ? WHERE id = ?',
        [safeName, id]
    );
};

export const deleteCategory = async (id: number): Promise<void> => {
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
        const defaultCategories = [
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

        for (const cat of defaultCategories) {
            await addCategory(cat.name, cat.icon, cat.color);
        }
    }
};

// --- RECURRING TRANSACTIONS ---

export const addRecurringTransaction = async (
    amount: number,
    type: 'INCOME' | 'EXPENSE',
    accountId: number,
    title: string,
    frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY',
    nextDueDate: string,
    categoryId?: number | null
): Promise<number> => {
    const db = await openDatabase();
    const result = await db.runAsync(
        `INSERT INTO recurring_transactions (amount, type, account_id, category_id, title, frequency, next_due_date) 
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [amount, type, accountId, categoryId || null, title, frequency, nextDueDate]
    );
    return result.lastInsertRowId;
};

export const processRecurringTransactions = async (): Promise<void> => {
    const db = await openDatabase();
    const now = new Date();
    
    const dueRecurring = await db.getAllAsync<RecurringTransaction>(
        'SELECT * FROM recurring_transactions WHERE is_active = 1 AND next_due_date <= ?',
        [now.toISOString()]
    );

    for (const rt of dueRecurring) {
        await db.execAsync('BEGIN TRANSACTION;');
        try {
            await db.runAsync(
                `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, date) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [rt.amount, rt.type, rt.account_id, rt.category_id, rt.title, 'Automated recurring log', rt.next_due_date]
            );

            const balanceModifier = rt.type === 'EXPENSE' ? -rt.amount : rt.amount;
            await db.runAsync(
                'UPDATE accounts SET balance = balance + ? WHERE id = ?',
                [balanceModifier, rt.account_id]
            );

            const currentDue = new Date(rt.next_due_date);
            if (rt.frequency === 'DAILY') currentDue.setDate(currentDue.getDate() + 1);
            else if (rt.frequency === 'WEEKLY') currentDue.setDate(currentDue.getDate() + 7);
            else if (rt.frequency === 'MONTHLY') currentDue.setMonth(currentDue.getMonth() + 1);
            else if (rt.frequency === 'YEARLY') currentDue.setFullYear(currentDue.getFullYear() + 1);

            await db.runAsync(
                'UPDATE recurring_transactions SET next_due_date = ? WHERE id = ?',
                [currentDue.toISOString(), rt.id]
            );

            await db.execAsync('COMMIT;');
        } catch (error) {
            await db.execAsync('ROLLBACK;');
            console.error("Failed to process recurring transaction:", rt.id, error);
        }
    }
};

export const getRecurringTransactions = async (): Promise<RecurringTransaction[]> => {
    const db = await openDatabase();
    return await db.getAllAsync<RecurringTransaction>(
        'SELECT * FROM recurring_transactions ORDER BY next_due_date ASC'
    );
};

export const deleteRecurringTransaction = async (id: number): Promise<void> => {
    const db = await openDatabase();
    await db.runAsync('DELETE FROM recurring_transactions WHERE id = ?', [id]);
};

export const updateTransaction = async (
    id: number,
    newAmount: number,
    newType: TransactionType,
    newAccountId: number,
    title: string,
    date: string,
    newCategoryId?: number | null
): Promise<void> => {
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const oldTx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (!oldTx) throw new Error("Transaction not found");

        if (oldTx.type === 'TRANSFER' && oldTx.to_account_id) {
            // Unwind old transfer
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldTx.amount, oldTx.account_id]); 
            await db.runAsync('UPDATE accounts SET balance = balance - ? WHERE id = ?', [oldTx.amount, oldTx.to_account_id]);
        } else {
            // Unwind old income/expense
            const oldModifier = oldTx.type === 'EXPENSE' ? oldTx.amount : -oldTx.amount;
            await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldModifier, oldTx.account_id]);
        }

        if (newType === 'TRANSFER') {
            throw new Error("Transfers cannot be updated yet. Please delete and recreate.");
        }

        // Apply new income/expense
        const newModifier = newType === 'EXPENSE' ? -newAmount : newAmount;
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [newModifier, newAccountId]);

        await db.runAsync(
            'UPDATE transactions SET amount = ?, type = ?, account_id = ?, category_id = ?, title = ?, date = ? WHERE id = ?',
            [newAmount, newType, newAccountId, newCategoryId || null, title, date, id]
        );

        await db.execAsync('COMMIT;');
    } catch (error) {
        await db.execAsync('ROLLBACK;');
        throw error;
    }
};

export const factoryResetDatabase = async (): Promise<void> => {
    const db = await openDatabase();
    await db.execAsync('PRAGMA foreign_keys = OFF;');
    await db.runAsync('DROP TABLE IF EXISTS transactions;');
    await db.runAsync('DROP TABLE IF EXISTS recurring_transactions;');
    await db.runAsync('DROP TABLE IF EXISTS accounts;');
    await db.runAsync('DROP TABLE IF EXISTS categories;');
    await db.runAsync('DROP TABLE IF EXISTS merchant_rules;');
    await db.execAsync('PRAGMA foreign_keys = ON;');
};