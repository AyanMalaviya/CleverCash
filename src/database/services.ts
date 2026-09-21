// src/database/services.ts
import { openDatabase } from './db';
import { Account, Transaction, AccountType, TransactionType } from '../types/database';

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
    
    // We update the account balance simultaneously using a transaction block
    // to ensure data consistency (e.g., if the app crashes mid-query)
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

export const getTransactionsByAccount = async (accountId: number): Promise<Transaction[]> => {
    const db = await openDatabase();
    return await db.getAllAsync<Transaction>(
        'SELECT * FROM transactions WHERE account_id = ? ORDER BY date DESC',
        [accountId]
    );
};