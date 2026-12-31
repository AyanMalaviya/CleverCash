// src/types/database.ts
export type AccountType = 'CASH' | 'BANK' | 'CREDIT' | 'IOU';
export type TransactionType = 'INCOME' | 'EXPENSE' | 'TRANSFER';
export type FrequencyType = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'ONCE';

export interface Account {
    id: number;
    name: string;
    type: AccountType;
    balance: number;
    initial_balance?: number;
    currency: string;
}

export interface BalanceAdjustment {
    id: number;
    account_id: number;
    previous_balance: number;
    new_balance: number;
    delta: number;
    date: string;
    note?: string | null;
}

export type ActivityCategory = 'ACCOUNT' | 'BALANCE' | 'NOTIFICATION' | 'SCHEDULE' | 'SECURITY' | 'SYSTEM';

export interface ActivityLog {
    id: number;
    category: ActivityCategory;
    action: string;
    title: string;
    details?: string | null;
    account_id?: number | null;
    account_name?: string | null;
    previous_value?: string | null;
    new_value?: string | null;
    delta?: number | null;
    source?: string | null;
    is_read?: number;
    is_dismissed?: number;
    metadata?: string | null;
    created_at: string;
}

export type CategorySortMode = 'ALPHABETICAL' | 'CUSTOM' | 'MOST_EXPENSE' | 'MOST_TRANSACTIONS';

export interface Category {
    id: number;
    name: string;
    icon?: string | null;
    color?: string | null;
    totalExpense?: number;
    transactionCount?: number;
}

export interface Transaction {
    id: number;
    amount: number;
    type: TransactionType;
    account_id: number;
    to_account_id?: number | null;
    category_id?: number;
    title: string;
    notes?: string;
    image_uri?: string | null;
    date: string;
    is_ai_generated?: number;
    affects_balance?: number;
}

export interface MerchantRule {
    id: number;
    raw_keyword: string;
    mapped_category_id: number;
}

// NEW: Replaces RecurringTransaction
export interface ScheduledPayment {
    id: number;
    amount: number;
    type: 'INCOME' | 'EXPENSE';
    account_id: number;
    category_id?: number | null;
    title: string;
    frequency: FrequencyType;
    next_due_date: string;
    is_active: number; 
    last_resolved_due_date?: string | null;
    pending_due_date?: string | null;
}

// NEW: Holds payments waiting for user action on the Dashboard
export interface PendingApproval {
    id: number;
    schedule_id: number;
    title: string;
    amount: number;
    type: 'INCOME' | 'EXPENSE';
    due_date: string;
    account_id: number;
    category_id?: number;
}

// ==========================================
// --- BUDGET MANAGEMENT TYPES ---
// ==========================================
export type BudgetPeriod = 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface CategoryBudget {
    id: number;
    category_id: number;
    amount: number;
    period: BudgetPeriod;
    created_at?: string;
    category_name?: string;
    category_icon?: string | null;
    category_color?: string | null;
}

export interface CategoryBudgetProgress {
    id: number;
    category_id: number;
    category_name: string;
    category_icon?: string | null;
    category_color?: string | null;
    amount: number;
    period: BudgetPeriod;
    spent: number;
    remaining: number;
    percentage: number;
    isOverBudget: boolean;
}

export interface BudgetPeriodSummary {
    period: BudgetPeriod;
    totalBudget: number;
    totalSpent: number;
    remaining: number;
    percentage: number;
    isOverBudget: boolean;
    budgetsCount: number;
    overBudgetCount: number;
}

// ==========================================
// --- RECYCLE BIN TYPES ---
// ==========================================
export interface RecycleBinItem {
    id: number;
    item_type: 'TRANSACTION' | 'TRANSFER' | 'SCHEDULE';
    original_id: number;
    title: string;
    amount: number;
    type?: 'EXPENSE' | 'INCOME' | 'TRANSFER';
    account_name?: string | null;
    category_name?: string | null;
    payload: string; // JSON string containing complete original item
    deleted_at: string; // ISO 8601 string timestamp
}
