// src/database/db.ts
import * as SQLite from 'expo-sqlite';

const DB_NAME = 'finance_tracker.db';
let dbInstance: SQLite.SQLiteDatabase | null = null;

export const resetDatabaseConnection = async () => {
    try {
        if (dbInstance) {
            await dbInstance.closeAsync();
        }
    } catch (error) {
        console.warn("Database close warning:", error);
    } finally {
        dbInstance = null;
    }
};

export const openDatabase = async () => {
    try {
        if (!dbInstance) {
            dbInstance = await SQLite.openDatabaseAsync(DB_NAME);
        }
        return dbInstance;
    } catch (error) {
        console.warn("Database locked on reload, retrying in 500ms...");
        await new Promise(resolve => setTimeout(resolve, 500));
        dbInstance = await SQLite.openDatabaseAsync(DB_NAME);
        return dbInstance;
    }
};

export const initializeDatabase = async () => {
    try {
        const db = await openDatabase();
        
        await db.execAsync(`
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS accounts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                type TEXT CHECK(type IN ('CASH', 'BANK', 'CREDIT', 'IOU')) NOT NULL, 
                balance REAL DEFAULT 0.0,
                initial_balance REAL DEFAULT 0.0,
                currency TEXT DEFAULT 'USD'
            );

            CREATE TABLE IF NOT EXISTS categories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL UNIQUE,
                icon TEXT,
                color TEXT
            );

            CREATE TABLE IF NOT EXISTS transactions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                amount REAL NOT NULL,
                type TEXT CHECK(type IN ('INCOME', 'EXPENSE', 'TRANSFER')) NOT NULL,
                account_id INTEGER NOT NULL,
                to_account_id INTEGER,
                category_id INTEGER,
                title TEXT NOT NULL,
                notes TEXT,
                image_uri TEXT,
                is_ai_generated INTEGER DEFAULT 0,
                date DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(account_id) REFERENCES accounts(id),
                FOREIGN KEY(to_account_id) REFERENCES accounts(id),
                FOREIGN KEY(category_id) REFERENCES categories(id)
            );

            CREATE TABLE IF NOT EXISTS merchant_rules (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                raw_keyword TEXT NOT NULL UNIQUE,
                mapped_category_id INTEGER,
                FOREIGN KEY(mapped_category_id) REFERENCES categories(id)
            );

            -- NEW: The Scheduled Payments Table
            CREATE TABLE IF NOT EXISTS scheduled_payments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                amount REAL NOT NULL,
                type TEXT CHECK(type IN ('INCOME', 'EXPENSE')) NOT NULL,
                account_id INTEGER NOT NULL,
                category_id INTEGER,
                title TEXT NOT NULL,
                frequency TEXT CHECK(frequency IN ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY', 'ONCE')) NOT NULL,
                next_due_date DATETIME NOT NULL,
                is_active INTEGER DEFAULT 1,
                FOREIGN KEY(account_id) REFERENCES accounts(id),
                FOREIGN KEY(category_id) REFERENCES categories(id)
            );

            -- NEW: The Dashboard Inbox Table
            CREATE TABLE IF NOT EXISTS pending_approvals (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                schedule_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                amount REAL NOT NULL,
                type TEXT NOT NULL,
                due_date TEXT NOT NULL,
                account_id INTEGER NOT NULL,
                category_id INTEGER,
                FOREIGN KEY(schedule_id) REFERENCES scheduled_payments(id)
            );

            -- Category Budgets Table (Weekly, Monthly, Yearly)
            CREATE TABLE IF NOT EXISTS category_budgets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category_id INTEGER NOT NULL,
                amount REAL NOT NULL,
                period TEXT CHECK(period IN ('WEEKLY', 'MONTHLY', 'YEARLY')) NOT NULL DEFAULT 'MONTHLY',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(category_id, period),
                FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE CASCADE
            );

            -- CleverSplit: Local / Offline Groups & IOU Ledger (Manage for All)
            CREATE TABLE IF NOT EXISTS local_split_groups (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                emoji TEXT DEFAULT '👥',
                currency TEXT DEFAULT 'INR',
                notes TEXT,
                is_archived INTEGER DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS local_split_members (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                group_id INTEGER NOT NULL,
                name TEXT NOT NULL,
                is_you INTEGER DEFAULT 0,
                phone TEXT,
                upi_id TEXT,
                avatar_color TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(group_id) REFERENCES local_split_groups(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS local_split_expenses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                group_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                amount REAL NOT NULL,
                category TEXT DEFAULT 'Food & Dining',
                category_icon TEXT,
                category_color TEXT,
                date DATETIME DEFAULT CURRENT_TIMESTAMP,
                paid_by_member_id INTEGER NOT NULL,
                split_type TEXT DEFAULT 'EQUAL',
                notes TEXT,
                receipt_uri TEXT,
                linked_transaction_id INTEGER,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(group_id) REFERENCES local_split_groups(id) ON DELETE CASCADE,
                FOREIGN KEY(paid_by_member_id) REFERENCES local_split_members(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS local_split_expense_splits (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                expense_id INTEGER NOT NULL,
                member_id INTEGER NOT NULL,
                owed_amount REAL NOT NULL,
                FOREIGN KEY(expense_id) REFERENCES local_split_expenses(id) ON DELETE CASCADE,
                FOREIGN KEY(member_id) REFERENCES local_split_members(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS local_split_settlements (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                group_id INTEGER NOT NULL,
                payer_member_id INTEGER NOT NULL,
                payee_member_id INTEGER NOT NULL,
                amount REAL NOT NULL,
                method TEXT DEFAULT 'CASH',
                notes TEXT,
                settled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(group_id) REFERENCES local_split_groups(id) ON DELETE CASCADE,
                FOREIGN KEY(payer_member_id) REFERENCES local_split_members(id) ON DELETE CASCADE,
                FOREIGN KEY(payee_member_id) REFERENCES local_split_members(id) ON DELETE CASCADE
            );

            -- Recycle Bin Table (Preserves deleted transactions/transfers for 7 days)
            CREATE TABLE IF NOT EXISTS recycle_bin (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                item_type TEXT NOT NULL,
                original_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                amount REAL NOT NULL,
                type TEXT,
                account_name TEXT,
                category_name TEXT,
                payload TEXT NOT NULL,
                deleted_at DATETIME DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_recycle_bin_deleted_at ON recycle_bin(deleted_at);

            -- Timestamped manual balance adjustments (preserves historical tx closing balances)
            CREATE TABLE IF NOT EXISTS balance_adjustments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                account_id INTEGER NOT NULL,
                previous_balance REAL NOT NULL,
                new_balance REAL NOT NULL,
                delta REAL NOT NULL,
                date DATETIME DEFAULT CURRENT_TIMESTAMP,
                note TEXT,
                FOREIGN KEY(account_id) REFERENCES accounts(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_balance_adjustments_account_date ON balance_adjustments(account_id, date);

            -- Activity & Audit Log Table (tracks account add/edit/delete, balance adjustments, notifications, schedules & security)
            CREATE TABLE IF NOT EXISTS activity_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category TEXT NOT NULL,
                action TEXT NOT NULL,
                title TEXT NOT NULL,
                details TEXT,
                account_id INTEGER,
                account_name TEXT,
                previous_value TEXT,
                new_value TEXT,
                delta REAL,
                source TEXT,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_activity_logs_category ON activity_logs(category);
            DELETE FROM activity_logs WHERE action IN ('TX_EDITED', 'TX_RESTORED', 'SCHEDULE_APPROVED');
        `);
        
        // Migration to add image_uri to existing databases without losing data
        try {
            await db.execAsync(`ALTER TABLE transactions ADD COLUMN image_uri TEXT;`);
            console.log("Migration: Added image_uri column to transactions table.");
        } catch (e) {
            // Column already exists, safe to ignore
        }

        // Migration to add is_ai_generated to existing databases without losing data
        try {
            await db.execAsync(`ALTER TABLE transactions ADD COLUMN is_ai_generated INTEGER DEFAULT 0;`);
            console.log("Migration: Added is_ai_generated column to transactions table.");
        } catch (e) {
            // Column already exists, safe to ignore
        }

        // Migration to ensure category_budgets table exists on existing databases
        try {
            await db.execAsync(`
                CREATE TABLE IF NOT EXISTS category_budgets (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    category_id INTEGER NOT NULL,
                    amount REAL NOT NULL,
                    period TEXT CHECK(period IN ('WEEKLY', 'MONTHLY', 'YEARLY')) NOT NULL DEFAULT 'MONTHLY',
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE(category_id, period),
                    FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE CASCADE
                );
            `);
        } catch (e) {
            // Table already exists
        }

        // Migration to ensure CleverSplit local tables exist on existing databases
        try {
            await db.execAsync(`
                CREATE TABLE IF NOT EXISTS local_split_groups (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    emoji TEXT DEFAULT '👥',
                    currency TEXT DEFAULT 'INR',
                    notes TEXT,
                    is_archived INTEGER DEFAULT 0,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
                );

                CREATE TABLE IF NOT EXISTS local_split_members (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    group_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    is_you INTEGER DEFAULT 0,
                    phone TEXT,
                    upi_id TEXT,
                    avatar_color TEXT,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(group_id) REFERENCES local_split_groups(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS local_split_expenses (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    group_id INTEGER NOT NULL,
                    title TEXT NOT NULL,
                    amount REAL NOT NULL,
                    category TEXT DEFAULT 'Food & Dining',
                    category_icon TEXT,
                    category_color TEXT,
                    date DATETIME DEFAULT CURRENT_TIMESTAMP,
                    paid_by_member_id INTEGER NOT NULL,
                    split_type TEXT DEFAULT 'EQUAL',
                    notes TEXT,
                    receipt_uri TEXT,
                    linked_transaction_id INTEGER,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(group_id) REFERENCES local_split_groups(id) ON DELETE CASCADE,
                    FOREIGN KEY(paid_by_member_id) REFERENCES local_split_members(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS local_split_expense_splits (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    expense_id INTEGER NOT NULL,
                    member_id INTEGER NOT NULL,
                    owed_amount REAL NOT NULL,
                    FOREIGN KEY(expense_id) REFERENCES local_split_expenses(id) ON DELETE CASCADE,
                    FOREIGN KEY(member_id) REFERENCES local_split_members(id) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS local_split_settlements (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    group_id INTEGER NOT NULL,
                    payer_member_id INTEGER NOT NULL,
                    payee_member_id INTEGER NOT NULL,
                    amount REAL NOT NULL,
                    method TEXT DEFAULT 'CASH',
                    notes TEXT,
                    settled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    FOREIGN KEY(group_id) REFERENCES local_split_groups(id) ON DELETE CASCADE,
                    FOREIGN KEY(payer_member_id) REFERENCES local_split_members(id) ON DELETE CASCADE,
                    FOREIGN KEY(payee_member_id) REFERENCES local_split_members(id) ON DELETE CASCADE
                );
            `);
            console.log("Migration: CleverSplit local tables checked/created.");
        } catch (e) {
            console.warn("Migration local split tables error:", e);
        }

        // Migration to add category_icon and category_color to local_split_expenses
        try {
            await db.execAsync(`ALTER TABLE local_split_expenses ADD COLUMN category_icon TEXT;`);
        } catch {}
        try {
            await db.execAsync(`ALTER TABLE local_split_expenses ADD COLUMN category_color TEXT;`);
        } catch {}

        // Migration to update accounts table CHECK constraint to include 'IOU' on existing databases
        try {
            const tableDef = await db.getFirstAsync<{ sql: string }>(
                `SELECT sql FROM sqlite_master WHERE type='table' AND name='accounts'`
            );
            if (tableDef?.sql && !tableDef.sql.includes("'IOU'")) {
                console.log("Migration: accounts table CHECK constraint missing 'IOU'. Recreating table...");
                await db.execAsync(`
                    PRAGMA foreign_keys = OFF;
                    CREATE TABLE accounts_migrated (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        name TEXT NOT NULL,
                        type TEXT CHECK(type IN ('CASH', 'BANK', 'CREDIT', 'IOU')) NOT NULL, 
                        balance REAL DEFAULT 0.0,
                        currency TEXT DEFAULT 'USD'
                    );
                    INSERT INTO accounts_migrated (id, name, type, balance, currency)
                        SELECT id, name, type, balance, currency FROM accounts;
                    DROP TABLE accounts;
                    ALTER TABLE accounts_migrated RENAME TO accounts;
                    PRAGMA foreign_keys = ON;
                `);
                console.log("Migration: accounts table CHECK constraint successfully migrated to include 'IOU'.");
            }
        } catch (migErr) {
            console.warn("Migration accounts table check error:", migErr);
        }

        // Migration to add accounting performance indexes
        try {
            await db.execAsync(`
                CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
                CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_id);
                CREATE INDEX IF NOT EXISTS idx_transactions_to_account ON transactions(to_account_id);
                CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions(category_id);
            `);
        } catch (idxErr) {
            console.warn("Migration index creation note:", idxErr);
        }

        // Migration to add initial_balance column to accounts table
        try {
            await db.execAsync(`ALTER TABLE accounts ADD COLUMN initial_balance REAL DEFAULT 0.0;`);
            console.log("Migration: Added initial_balance column to accounts table.");
        } catch (e) {
            // Column already exists, safe to ignore
        }

        // Migration to ensure recycle_bin table exists on existing databases
        try {
            await db.execAsync(`
                CREATE TABLE IF NOT EXISTS recycle_bin (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    item_type TEXT NOT NULL,
                    original_id INTEGER NOT NULL,
                    title TEXT NOT NULL,
                    amount REAL NOT NULL,
                    type TEXT,
                    account_name TEXT,
                    category_name TEXT,
                    payload TEXT NOT NULL,
                    deleted_at DATETIME DEFAULT CURRENT_TIMESTAMP
                );
                CREATE INDEX IF NOT EXISTS idx_recycle_bin_deleted_at ON recycle_bin(deleted_at);
            `);
        } catch { /* Table already exists */ }

        // Migration to support CleverSplit group closing and final settlement export
        try {
            await db.execAsync(`ALTER TABLE local_split_groups ADD COLUMN is_closed INTEGER DEFAULT 0;`);
        } catch { /* Column already exists */ }
        try {
            await db.execAsync(`ALTER TABLE local_split_groups ADD COLUMN closed_at DATETIME;`);
        } catch { /* Column already exists */ }
        try {
            await db.execAsync(`ALTER TABLE local_split_groups ADD COLUMN final_imported_tx_id INTEGER;`);
        } catch { /* Column already exists */ }
        try {
            await db.execAsync(`ALTER TABLE local_split_groups ADD COLUMN final_imported_share REAL DEFAULT 0.0;`);
        } catch { /* Column already exists */ }
        try {
            await db.execAsync(`ALTER TABLE local_split_groups ADD COLUMN final_imported_account_name TEXT;`);
        } catch { /* Column already exists */ }
        try {
            await db.execAsync(`ALTER TABLE local_split_settlements ADD COLUMN linked_transaction_id INTEGER;`);
        } catch { /* Column already exists */ }

        // Migration to clean up any duplicate group IOU synced transactions and repair balances
        try {
            const dupTxs = await db.getAllAsync<{ account_id: number; notes: string; min_id: number; cnt: number }>(
                `SELECT account_id, notes, MIN(id) as min_id, COUNT(*) as cnt
                 FROM transactions 
                 WHERE notes LIKE 'Synced from Group:%'
                 GROUP BY account_id, notes
                 HAVING cnt > 1;`
            );
            for (const dup of dupTxs) {
                await db.runAsync(
                    `DELETE FROM transactions 
                     WHERE account_id = ? AND notes = ? AND id != ?;`,
                    [dup.account_id, dup.notes, dup.min_id]
                );
                const incRow = await db.getFirstAsync<{ sum: number }>(
                    "SELECT COALESCE(SUM(amount), 0) as sum FROM transactions WHERE (account_id = ? OR to_account_id = ?) AND type = 'TRANSFER'",
                    [dup.account_id, dup.account_id]
                );
                const expRow = await db.getFirstAsync<{ sum: number }>(
                    "SELECT COALESCE(SUM(amount), 0) as sum FROM transactions WHERE account_id = ? AND type = 'EXPENSE'",
                    [dup.account_id]
                );
                const correctedBal = Math.round(((incRow?.sum || 0) - (expRow?.sum || 0)) * 100) / 100;
                await db.runAsync('UPDATE accounts SET balance = ? WHERE id = ?;', [correctedBal, dup.account_id]);
            }
        } catch (cleanErr) {
            console.warn('Group IOU deduplication check note:', cleanErr);
        }

        console.log("Database initialized successfully.");
    } catch (error: any) {
        console.error("Safe catch - DB Init Error:", error.message);
    }
};