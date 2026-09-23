// src/database/services.ts
import { openDatabase } from './db';
import { Account, Transaction, AccountType, TransactionType, Category } from '../types/database';


// --- ACCOUNT OPERATIONS ---

export const addAccount = async (
    name: string, 
    type: AccountType, 
    balance: number = 0.0, 
    currency: string = 'USD'
): Promise<number> => {
    const db = await openDatabase();
    const result = await db.runAsync(
        'INSERT INTO accounts (name, type, balance, currency) VALUES (?, ?, ?, ?)',
        [name, type, balance, currency]
    );
    return result.lastInsertRowId;
};

export const getAccounts = async (): Promise<Account[]> => {
    const db = await openDatabase();
    // Using getAllAsync maps the SQLite rows directly to our TypeScript interface
    return await db.getAllAsync<Account>('SELECT * FROM accounts');
};

// --- TRANSACTION OPERATIONS ---

export const addTransaction = async (
    amount: number,
    type: TransactionType,
    accountId: number,
    title: string,
    categoryId?: number,
    notes?: string
): Promise<number> => {
    const db = await openDatabase();
    
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const result = await db.runAsync(
            `INSERT INTO transactions (amount, type, account_id, category_id, title, notes) 
             VALUES (?, ?, ?, ?, ?, ?)`,
            [amount, type, accountId, categoryId || null, title, notes || null]
        );

        // Update the corresponding account balance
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

// Add to the bottom of src/database/services.ts

export const deleteTransaction = async (id: number): Promise<void> => {
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        // 1. Fetch the transaction to know how much to refund the account
        const tx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        
        if (tx) {
            // 2. Reverse the balance calculation
            const balanceModifier = tx.type === 'EXPENSE' ? tx.amount : -tx.amount;
            await db.runAsync(
                'UPDATE accounts SET balance = balance + ? WHERE id = ?',
                [balanceModifier, tx.account_id]
            );
            
            // 3. Delete the record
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
        'SELECT * FROM transactions WHERE account_id = ? ORDER BY date DESC',
        [accountId]
    );
};


export const getAllTransactions = async (): Promise<Transaction[]> => {
    const db = await openDatabase();
    return await db.getAllAsync<Transaction>('SELECT * FROM transactions ORDER BY date DESC LIMIT 500');
};

export const setupTestAccount = async (): Promise<void> => {
    const accounts = await getAccounts();
    if (accounts.length === 0) {
        await addAccount('Main Bank', 'BANK', 2500.00, 'USD');
        await addAccount('Pocket Cash', 'CASH', 300.00, 'USD');
    }
    await setupDefaultCategories();
};

export const getCategories = async (): Promise<Category[]> => {
    const db = await openDatabase();
    return await db.getAllAsync<Category>('SELECT * FROM categories ORDER BY name ASC');
};

export const addCategory = async (name: string, icon?: string, color?: string): Promise<number> => {
    const db = await openDatabase();
    const result = await db.runAsync(
        'INSERT INTO categories (name, icon, color) VALUES (?, ?, ?)',
        [name, icon || null, color || null]
    );
    return result.lastInsertRowId;
};

export const setupDefaultCategories = async (): Promise<void> => {
    const categories = await getCategories();
    if (categories.length === 0) {
        await addCategory('Food & Dining', 'food', '#ff9800');
        await addCategory('Transport', 'car', '#2196f3');
        await addCategory('Shopping', 'shopping', '#9c27b0');
        await addCategory('Allowance / Income', 'cash', '#4caf50');
    }
};