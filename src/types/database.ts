// src/types/database.ts

export type AccountType = 'CASH' | 'BANK' | 'CREDIT';
export type TransactionType = 'INCOME' | 'EXPENSE' | 'TRANSFER';
export type FrequencyType = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface Account {
    id: number;
    name: string;
    type: AccountType;
    balance: number;
    currency: string;
}

export interface Category {
    id: number;
    name: string;
    icon?: string | null;
    color?: string | null;
}

export interface Transaction {
    id: number;
    amount: number;
    type: TransactionType;
    account_id: number;
    to_account_id?: number | null;
    category_id?: number | null;
    title: string;
    notes?: string | null;
    date: string;
}

export interface MerchantRule {
    id: number;
    raw_keyword: string;
    mapped_category_id: number;
}

export interface RecurringTransaction {
    id: number;
    amount: number;
    type: 'INCOME' | 'EXPENSE';
    account_id: number;
    category_id?: number | null;
    title: string;
    frequency: FrequencyType;
    next_due_date: string;
    is_active: number; // 0 for false, 1 for true
}