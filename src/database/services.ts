// src/database/services.ts
import { openDatabase } from './db';
import { Account, Transaction, AccountType, TransactionType, Category, RecurringTransaction } from '../types/database';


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

export const addRecurringTransaction = async (
    amount: number,
    type: 'INCOME' | 'EXPENSE',
    accountId: number,
    title: string,
    frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY',
    nextDueDate: string,
    categoryId?: number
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
    
    // Fetch active schedules that are past due
    const dueRecurring = await db.getAllAsync<RecurringTransaction>(
        'SELECT * FROM recurring_transactions WHERE is_active = 1 AND next_due_date <= ?',
        [now.toISOString()]
    );

    for (const rt of dueRecurring) {
        await db.execAsync('BEGIN TRANSACTION;');
        try {
            // 1. Log the actual transaction
            await db.runAsync(
                `INSERT INTO transactions (amount, type, account_id, category_id, title, notes, date) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [rt.amount, rt.type, rt.account_id, rt.category_id, rt.title, 'Automated recurring log', rt.next_due_date]
            );

            // 2. Update account balance
            const balanceModifier = rt.type === 'EXPENSE' ? -rt.amount : rt.amount;
            await db.runAsync(
                'UPDATE accounts SET balance = balance + ? WHERE id = ?',
                [balanceModifier, rt.account_id]
            );

            // 3. Calculate the next chronological due date
            const currentDue = new Date(rt.next_due_date);
            if (rt.frequency === 'DAILY') currentDue.setDate(currentDue.getDate() + 1);
            else if (rt.frequency === 'WEEKLY') currentDue.setDate(currentDue.getDate() + 7);
            else if (rt.frequency === 'MONTHLY') currentDue.setMonth(currentDue.getMonth() + 1);
            else if (rt.frequency === 'YEARLY') currentDue.setFullYear(currentDue.getFullYear() + 1);

            // 4. Update the schedule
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
    newType: 'INCOME' | 'EXPENSE',
    newAccountId: number,
    title: string,
    date: string,
    newCategoryId?: number
): Promise<void> => {
    const db = await openDatabase();
    await db.execAsync('BEGIN TRANSACTION;');
    try {
        const oldTx = await db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', [id]);
        if (!oldTx) throw new Error("Transaction not found");

        // 1. Reverse old transaction from old account
        const oldModifier = oldTx.type === 'EXPENSE' ? oldTx.amount : -oldTx.amount;
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [oldModifier, oldTx.account_id]);

        // 2. Apply new transaction to new account (handles if user swapped Expense/Income or changed accounts)
        const newModifier = newType === 'EXPENSE' ? -newAmount : newAmount;
        await db.runAsync('UPDATE accounts SET balance = balance + ? WHERE id = ?', [newModifier, newAccountId]);

        // 3. Update the transaction record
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

export const updateRecurringTransaction = async (
    id: number,
    amount: number,
    type: 'INCOME' | 'EXPENSE',
    accountId: number,
    title: string,
    frequency: string,
    nextDueDate: string,
    categoryId?: number
): Promise<void> => {
    const db = await openDatabase();
    await db.runAsync(
        `UPDATE recurring_transactions 
         SET amount = ?, type = ?, account_id = ?, category_id = ?, title = ?, frequency = ?, next_due_date = ? 
         WHERE id = ?`,
        [amount, type, accountId, categoryId || null, title, frequency, nextDueDate, id]
    );
};