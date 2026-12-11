// src/database/db.ts
import * as SQLite from 'expo-sqlite';

export const DB_NAME = 'finance_tracker.db';
const LATEST_SCHEMA_VERSION = 3;

let dbInstance: SQLite.SQLiteDatabase | null = null;
let openDbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
let initDbPromise: Promise<void> | null = null;
let isDbInitialized = false;

const configureConnectionPragmas = async (db: SQLite.SQLiteDatabase): Promise<void> => {
    await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA busy_timeout = 5000;
        PRAGMA foreign_keys = ON;
    `);
};

const ensureColumnExists = async (
    db: SQLite.SQLiteDatabase,
    tableName: string,
    columnName: string,
    columnDefinition: string
): Promise<void> => {
    const columns = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${tableName});`);
    const exists = columns.some((col) => col.name === columnName);
    if (!exists) {
        await db.execAsync(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefinition};`);
    }
};

const getUserVersion = async (db: SQLite.SQLiteDatabase): Promise<number> => {
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version;');
    return row?.user_version ?? 0;
};

/**
 * Flushes any uncommitted WAL frames into the main database file so
 * file-level backups snapshot a single self-contained SQLite database.
 */
export const checkpointDatabaseWal = async (): Promise<void> => {
    try {
        const db = await openDatabase();
        await db.execAsync('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch (error) {
        console.warn('WAL checkpoint warning:', error);
    }
};

export const resetDatabaseConnection = async (): Promise<void> => {
    if (initDbPromise) {
        try {
            await initDbPromise;
        } catch {
            // Proceed with reset even if pending init failed
        }
    }
    if (openDbPromise) {
        try {
            await openDbPromise;
        } catch {
            // Proceed with reset even if pending open failed
        }
    }

    const activeDb = dbInstance;
    dbInstance = null;
    openDbPromise = null;
    initDbPromise = null;
    isDbInitialized = false;

    try {
        if (activeDb) {
            await activeDb.execAsync('PRAGMA wal_checkpoint(TRUNCATE);').catch(() => {});
            await activeDb.closeAsync();
        }
    } catch (error) {
        console.warn('Database close warning:', error);
    }
};

export const openDatabase = async (): Promise<SQLite.SQLiteDatabase> => {
    if (dbInstance) {
        return dbInstance;
    }
    if (openDbPromise) {
        return openDbPromise;
    }

    openDbPromise = (async () => {
        try {
            const db = await SQLite.openDatabaseAsync(DB_NAME);
            await configureConnectionPragmas(db);
            dbInstance = db;
            return db;
        } catch {
            console.warn('Database locked on reload, retrying in 500ms...');
            await new Promise((resolve) => setTimeout(resolve, 500));
            const db = await SQLite.openDatabaseAsync(DB_NAME);
            await configureConnectionPragmas(db);
            dbInstance = db;
            return db;
        } finally {
            openDbPromise = null;
        }
    })();

    return openDbPromise;
};

const DB_NAME_CORE_TABLES = [
    'accounts',
    'categories',
    'transactions',
    'merchant_rules',
    'scheduled_payments',
    'pending_approvals',
    'recycle_bin',
    'balance_adjustments',
    'activity_logs',
    'category_budgets',
    'local_split_groups',
    'local_split_members',
    'local_split_expenses',
    'local_split_expense_splits',
    'local_split_settlements',
];

const runInitializeDatabase = async (): Promise<void> => {
    const db = await openDatabase();
    let currentVersion = await getUserVersion(db);

    // Self-heal if any core table was dropped without resetting PRAGMA user_version (e.g. legacy partial reset)
    if (currentVersion >= 1) {
        const existingTables = await db.getAllAsync<{ name: string }>(
            "SELECT name FROM sqlite_master WHERE type='table'"
        );
        const tableSet = new Set(existingTables.map((t) => t.name));
        if (DB_NAME_CORE_TABLES.some((name) => !tableSet.has(name))) {
            currentVersion = 0;
        }
    }

    if (currentVersion < 1) {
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
                affects_balance INTEGER DEFAULT 1,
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

            -- Recycle Bin Table (Preserves deleted transactions/transfers until restored or deleted)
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
                is_read INTEGER DEFAULT 1,
                is_dismissed INTEGER DEFAULT 0,
                metadata TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS category_budgets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category_id INTEGER NOT NULL,
                amount REAL NOT NULL,
                period TEXT CHECK(period IN ('WEEKLY', 'MONTHLY', 'YEARLY')) NOT NULL DEFAULT 'MONTHLY',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(category_id, period),
                FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS local_split_groups (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                emoji TEXT DEFAULT '👥',
                currency TEXT DEFAULT 'INR',
                notes TEXT,
                is_archived INTEGER DEFAULT 0,
                is_closed INTEGER DEFAULT 0,
                closed_at DATETIME,
                final_imported_tx_id INTEGER,
                final_imported_share REAL DEFAULT 0.0,
                final_imported_account_name TEXT,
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
                linked_transaction_id INTEGER,
                settled_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(group_id) REFERENCES local_split_groups(id) ON DELETE CASCADE,
                FOREIGN KEY(payer_member_id) REFERENCES local_split_members(id) ON DELETE CASCADE,
                FOREIGN KEY(payee_member_id) REFERENCES local_split_members(id) ON DELETE CASCADE
            );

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

            CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at ON activity_logs(created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_activity_logs_category ON activity_logs(category);
            CREATE INDEX IF NOT EXISTS idx_activity_logs_notif_unread ON activity_logs(category, is_dismissed, is_read);
            CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);
            CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_id);
            CREATE INDEX IF NOT EXISTS idx_transactions_to_account ON transactions(to_account_id);
            CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions(category_id);
            CREATE INDEX IF NOT EXISTS idx_recycle_bin_deleted_at ON recycle_bin(deleted_at);
        `);

        // Upgrade legacy unversioned tables safely by checking PRAGMA table_info first
        await ensureColumnExists(db, 'accounts', 'initial_balance', 'REAL DEFAULT 0.0');
        await ensureColumnExists(db, 'transactions', 'image_uri', 'TEXT');
        await ensureColumnExists(db, 'transactions', 'is_ai_generated', 'INTEGER DEFAULT 0');
        await ensureColumnExists(db, 'transactions', 'affects_balance', 'INTEGER DEFAULT 1');
        await ensureColumnExists(db, 'local_split_expenses', 'category_icon', 'TEXT');
        await ensureColumnExists(db, 'local_split_expenses', 'category_color', 'TEXT');
        await ensureColumnExists(db, 'local_split_groups', 'is_closed', 'INTEGER DEFAULT 0');
        await ensureColumnExists(db, 'local_split_groups', 'closed_at', 'DATETIME');
        await ensureColumnExists(db, 'local_split_groups', 'final_imported_tx_id', 'INTEGER');
        await ensureColumnExists(db, 'local_split_groups', 'final_imported_share', 'REAL DEFAULT 0.0');
        await ensureColumnExists(db, 'local_split_groups', 'final_imported_account_name', 'TEXT');
        await ensureColumnExists(db, 'local_split_settlements', 'linked_transaction_id', 'INTEGER');
        await ensureColumnExists(db, 'activity_logs', 'is_read', 'INTEGER DEFAULT 1');
        await ensureColumnExists(db, 'activity_logs', 'is_dismissed', 'INTEGER DEFAULT 0');
        await ensureColumnExists(db, 'activity_logs', 'metadata', 'TEXT');

        // Ensure accounts CHECK constraint includes 'IOU' on legacy databases (must run outside transaction)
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
                    initial_balance REAL DEFAULT 0.0,
                    currency TEXT DEFAULT 'USD'
                );
                INSERT INTO accounts_migrated (id, name, type, balance, initial_balance, currency)
                    SELECT id, name, type, balance, COALESCE(initial_balance, 0.0), currency FROM accounts;
                DROP TABLE accounts;
                ALTER TABLE accounts_migrated RENAME TO accounts;
                PRAGMA foreign_keys = ON;
            `);
        }

        await db.execAsync('PRAGMA user_version = 1;');
        currentVersion = 1;
    }

    if (currentVersion < 2) {
        await db.withTransactionAsync(async () => {
            await db.execAsync(`
                CREATE INDEX IF NOT EXISTS idx_transactions_account_date ON transactions(account_id, date DESC, id DESC);
                CREATE INDEX IF NOT EXISTS idx_transactions_to_account_date ON transactions(to_account_id, date DESC, id DESC);
                CREATE INDEX IF NOT EXISTS idx_transactions_date_id ON transactions(date DESC, id DESC);
                CREATE INDEX IF NOT EXISTS idx_transactions_type_date ON transactions(type, date DESC);
                DELETE FROM activity_logs WHERE action IN ('TX_EDITED', 'TX_RESTORED', 'SCHEDULE_APPROVED');
            `);

            // One-time cleanup of legacy duplicate Group IOU synced transactions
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

            await db.execAsync('PRAGMA user_version = 2;');
        });
        currentVersion = 2;
    }

    if (currentVersion < 3) {
        await db.withTransactionAsync(async () => {
            await db.execAsync(`
                UPDATE activity_logs
                SET is_read = COALESCE(is_read, 1),
                    is_dismissed = COALESCE(is_dismissed, 0);
                CREATE INDEX IF NOT EXISTS idx_activity_logs_notif_unread ON activity_logs(category, is_dismissed, is_read);
                PRAGMA user_version = ${LATEST_SCHEMA_VERSION};
            `);
        });
    }

    isDbInitialized = true;
    console.log(`Database initialized cleanly at schema v${LATEST_SCHEMA_VERSION}.`);
};

export const initializeDatabase = async (): Promise<void> => {
    if (isDbInitialized && dbInstance) {
        return;
    }
    if (initDbPromise) {
        return initDbPromise;
    }

    initDbPromise = runInitializeDatabase()
        .catch((error: any) => {
            console.error('Safe catch - DB Init Error:', error?.message || error);
        })
        .finally(() => {
            initDbPromise = null;
        });

    return initDbPromise;
};