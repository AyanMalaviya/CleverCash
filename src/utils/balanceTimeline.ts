// src/utils/balanceTimeline.ts
import { Account, AccountType, BalanceAdjustment, Transaction } from '../types/database';
import { roundMoney } from './moneyMath';

export type AccountSystemMode = 'SINGLE' | 'MULTIPLE';
export type BalanceDisplayMode = 'ACCOUNT' | 'TOTAL' | 'TYPE_TOTAL';

export const round2 = (n: number): number => roundMoney(n);

export const txAffectsBalance = (tx: Pick<Transaction, 'affects_balance'>): boolean =>
    tx.affects_balance === undefined || tx.affects_balance === null || Number(tx.affects_balance) !== 0;

export const getTxDeltaForAccount = (
    tx: Transaction,
    accountId: number,
    accountType?: AccountType
): number => {
    if (!txAffectsBalance(tx)) return 0;
    const rawType = String(tx.type || '').trim().toUpperCase();
    const amt = Math.abs(Number(tx.amount) || 0);
    if (rawType === 'INCOME' || rawType === 'CREDIT') {
        return tx.account_id === accountId ? amt : 0;
    }
    if (rawType === 'EXPENSE' || rawType === 'DEBIT') {
        return tx.account_id === accountId ? -amt : 0;
    }
    if (rawType === 'TRANSFER') {
        if (tx.account_id === accountId && tx.to_account_id === accountId) {
            return accountType === 'IOU' ? amt : 0;
        }
        let delta = 0;
        if (tx.account_id === accountId) delta -= amt;
        if (tx.to_account_id === accountId) delta += amt;
        return delta;
    }
    return 0;
};

/**
 * Parses SQLite timestamps, ISO strings, DD/MM/YYYY strings, and epoch numbers
 * consistently into local Date instances.
 */
export const parseTxDate = (val: any): Date => {
    if (!val) return new Date();
    if (val instanceof Date) return isNaN(val.getTime()) ? new Date() : val;
    if (typeof val === 'number') return new Date(val);
    if (typeof val === 'string') {
        const trimmed = val.trim();
        const num = Number(trimmed);
        if (!isNaN(num) && num > 1000000000) {
            return new Date(num > 1000000000000 ? num : num * 1000);
        }
        // Match DD/MM/YYYY or DD-MM-YYYY
        const dmyMatch = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
        if (dmyMatch) {
            const day = parseInt(dmyMatch[1], 10);
            const month = parseInt(dmyMatch[2], 10) - 1;
            const year = parseInt(dmyMatch[3], 10);
            const parsedDmy = new Date(year, month, day);
            if (!isNaN(parsedDmy.getTime())) return parsedDmy;
        }
        // SQLite CURRENT_TIMESTAMP is "YYYY-MM-DD HH:MM:SS" (in UTC).
        // Adding 'Z' ensures JS treats it as UTC and converts correctly to user timezone.
        if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
            const utcIso = trimmed.replace(' ', 'T') + 'Z';
            const parsed = new Date(utcIso);
            if (!isNaN(parsed.getTime())) return parsed;
        }
        const normalized = trimmed.includes(' ') && !trimmed.includes('T') ? trimmed.replace(' ', 'T') : trimmed;
        const parsed = new Date(normalized);
        if (!isNaN(parsed.getTime())) return parsed;
    }
    const fallback = new Date(val);
    return isNaN(fallback.getTime()) ? new Date() : fallback;
};

/**
 * Sorts transactions newest-first strictly by parsed timestamp (then id DESC).
 * Used identically across DB queries, Dashboard, Analytics, and Running Balance walks
 * so list display order never diverges from running balance order.
 */
export const sortTransactionsChronoDesc = <T extends Pick<Transaction, 'date' | 'id'>>(txs: readonly T[]): T[] => {
    return txs
        .map((tx) => ({ tx, ms: parseTxDate(tx.date).getTime() }))
        .sort((a, b) => (b.ms - a.ms) || ((b.tx.id || 0) - (a.tx.id || 0)))
        .map((entry) => entry.tx);
};

/**
 * Sorts transactions oldest-first strictly by parsed timestamp (then id ASC).
 */
export const sortTransactionsChronoAsc = <T extends Pick<Transaction, 'date' | 'id'>>(txs: readonly T[]): T[] => {
    return txs
        .map((tx) => ({ tx, ms: parseTxDate(tx.date).getTime() }))
        .sort((a, b) => (a.ms - b.ms) || ((a.tx.id || 0) - (b.tx.id || 0)))
        .map((entry) => entry.tx);
};

/**
 * Unified account filter matcher that includes BOTH outgoing (account_id)
 * and incoming (to_account_id) transfers when filtering by account ID or type.
 */
export const matchesAccountFilter = (
    t: Transaction,
    accountFilter: string,
    accountsMap: Map<number, Account>
): boolean => {
    if (!accountFilter || accountFilter === 'ALL') return true;
    if (accountFilter.startsWith('ID:')) {
        const targetId = parseInt(accountFilter.replace('ID:', ''), 10);
        return t.account_id === targetId || t.to_account_id === targetId;
    }
    const fromAcc = accountsMap.get(t.account_id);
    const toAcc = t.to_account_id ? accountsMap.get(t.to_account_id) : null;
    return fromAcc?.type === accountFilter || toAcc?.type === accountFilter;
};

export interface TxBalanceInfo {
    accountBalance: number;
    accountBalanceBefore: number;
    toAccountBalance?: number;
    toAccountBalanceBefore?: number;
    accountName: string;
    shortAccountName: string;
    accountType?: AccountType;
    toAccountName?: string;
    toShortAccountName?: string;
    toAccountType?: AccountType;
    totalBalance: number;
    totalBalanceBefore: number;
    typeTotalBalance: number;
    toTypeTotalBalance?: number;
    typeLabel: string;
    toTypeLabel?: string;
    affectsBalance?: boolean;
}

type TimelineEvent =
    | { kind: 'TX'; ms: number; id: number; tx: Transaction }
    | { kind: 'ADJ'; ms: number; id: number; adj: BalanceAdjustment };

/**
 * Reconstructs historical before/after running balances for every transaction
 * by walking backwards from current account balances while reversing BOTH
 * transactions and timestamped manual balance adjustments.
 */
export const computeTxBalanceMap = (
    transactions: readonly Transaction[],
    accounts: readonly Account[],
    accountsMap: Map<number, Account>,
    balanceAdjustments: readonly BalanceAdjustment[] = []
): Record<number, TxBalanceInfo> => {
    if (transactions.length === 0 || accounts.length === 0) return {};

    const typeCounts: Record<AccountType, number> = { BANK: 0, CASH: 0, CREDIT: 0, IOU: 0 };
    const runningAcc: Record<number, number> = {};
    let runningTotal = 0;
    let runningBankTotal = 0;
    let runningCashTotal = 0;
    let runningCreditTotal = 0;

    accounts.forEach((a) => {
        const bal = round2(Number(a.balance) || 0);
        runningAcc[a.id] = bal;
        if (typeCounts[a.type] !== undefined) {
            typeCounts[a.type] += 1;
        }
        if (a.type === 'BANK' || a.type === 'CASH') {
            runningTotal = round2(runningTotal + bal);
        }
        if (a.type === 'BANK') runningBankTotal = round2(runningBankTotal + bal);
        else if (a.type === 'CASH') runningCashTotal = round2(runningCashTotal + bal);
        else if (a.type === 'CREDIT') runningCreditTotal = round2(runningCreditTotal + bal);
    });

    const getTypeSnapshot = (acc?: Account | null, fallbackShort: string = 'Account', accBal: number = 0) => {
        if (!acc) return { total: accBal, label: fallbackShort };
        if (acc.type === 'BANK') {
            return { total: runningBankTotal, label: typeCounts.BANK > 1 ? 'All Banks' : 'Bank' };
        }
        if (acc.type === 'CASH') {
            return { total: runningCashTotal, label: typeCounts.CASH > 1 ? 'All Cash' : 'Cash' };
        }
        if (acc.type === 'CREDIT') {
            return { total: runningCreditTotal, label: typeCounts.CREDIT > 1 ? 'All Credit' : 'Credit' };
        }
        return { total: accBal, label: 'IOU' };
    };

    const timeline: TimelineEvent[] = [
        ...transactions.map((tx): TimelineEvent => ({
            kind: 'TX',
            ms: parseTxDate(tx.date).getTime(),
            id: tx.id || 0,
            tx,
        })),
        ...balanceAdjustments.map((adj): TimelineEvent => ({
            kind: 'ADJ',
            ms: parseTxDate(adj.date).getTime(),
            id: adj.id || 0,
            adj,
        })),
    ];

    timeline.sort((a, b) => {
        if (b.ms !== a.ms) return b.ms - a.ms;
        if (a.kind !== b.kind) return b.kind === 'ADJ' ? 1 : -1;
        return b.id - a.id;
    });

    const map: Record<number, TxBalanceInfo> = {};

    for (const item of timeline) {
        if (item.kind === 'ADJ') {
            const { adj } = item;
            const acc = accountsMap.get(adj.account_id);
            const delta = round2(Number(adj.delta) || 0);
            runningAcc[adj.account_id] = round2((runningAcc[adj.account_id] ?? 0) - delta);
            if (acc?.type === 'BANK') {
                runningBankTotal = round2(runningBankTotal - delta);
                runningTotal = round2(runningTotal - delta);
            } else if (acc?.type === 'CASH') {
                runningCashTotal = round2(runningCashTotal - delta);
                runningTotal = round2(runningTotal - delta);
            } else if (acc?.type === 'CREDIT') {
                runningCreditTotal = round2(runningCreditTotal - delta);
            }
            continue;
        }

        const t = item.tx;
        const accId = t.account_id;
        const acc = accountsMap.get(accId);
        const accName = acc?.name || 'Account';
        const shortName = accName.length > 10 ? accName.slice(0, 9) + '…' : accName;
        const currentAccBal = runningAcc[accId] ?? 0;
        const currentTotalBal = runningTotal;
        const fromTypeSnap = getTypeSnapshot(acc, shortName, currentAccBal);

        const rawType = String(t.type || '').trim().toUpperCase();
        const amt = Math.abs(Number(t.amount) || 0);
        const isLiquidAcc = Boolean(acc && (acc.type === 'BANK' || acc.type === 'CASH'));
        const toAcc = t.to_account_id ? accountsMap.get(t.to_account_id) : null;
        const isToLiquid = Boolean(toAcc && (toAcc.type === 'BANK' || toAcc.type === 'CASH'));
        const toShortName = toAcc
            ? (toAcc.name.length > 10 ? toAcc.name.slice(0, 9) + '…' : toAcc.name)
            : undefined;
        const isSelfTransfer = rawType === 'TRANSFER' && t.to_account_id === accId;

        const affectsBalance = txAffectsBalance(t);
        let accBalBefore = currentAccBal;
        let totBalBefore = currentTotalBal;
        let toAccBalBefore: number | undefined;
        let toAccBalAfter: number | undefined;
        let toTypeSnap: { total: number; label: string } | undefined;

        if (!affectsBalance) {
            if (rawType === 'TRANSFER' && t.to_account_id) {
                const toBal = runningAcc[t.to_account_id] ?? 0;
                toAccBalAfter = toBal;
                toAccBalBefore = toBal;
                toTypeSnap = getTypeSnapshot(toAcc, toShortName || 'Account', toBal);
            }
        } else if (rawType === 'EXPENSE' || rawType === 'DEBIT') {
            accBalBefore = round2(currentAccBal + amt);
            if (isLiquidAcc) totBalBefore = round2(currentTotalBal + amt);
        } else if (rawType === 'INCOME' || rawType === 'CREDIT') {
            accBalBefore = round2(currentAccBal - amt);
            if (isLiquidAcc) totBalBefore = round2(currentTotalBal - amt);
        } else if (rawType === 'TRANSFER') {
            if (isSelfTransfer) {
                if (acc?.type === 'IOU') {
                    accBalBefore = round2(currentAccBal - amt);
                }
                toAccBalAfter = currentAccBal;
                toAccBalBefore = accBalBefore;
            } else {
                accBalBefore = round2(currentAccBal + amt);
                if (t.to_account_id) {
                    const toBal = runningAcc[t.to_account_id] ?? 0;
                    toAccBalAfter = toBal;
                    toAccBalBefore = round2(toBal - amt);
                    toTypeSnap = getTypeSnapshot(toAcc, toShortName || 'Account', toBal);
                }
                if (isLiquidAcc && !isToLiquid) totBalBefore = round2(currentTotalBal + amt);
                else if (!isLiquidAcc && isToLiquid) totBalBefore = round2(currentTotalBal - amt);
            }
        }

        map[t.id] = {
            accountBalance: currentAccBal,
            accountBalanceBefore: accBalBefore,
            toAccountBalance: toAccBalAfter,
            toAccountBalanceBefore: toAccBalBefore,
            accountName: accName,
            shortAccountName: shortName,
            accountType: acc?.type,
            toAccountName: toAcc?.name,
            toShortAccountName: toShortName,
            toAccountType: toAcc?.type,
            totalBalance: currentTotalBal,
            totalBalanceBefore: totBalBefore,
            typeTotalBalance: fromTypeSnap.total,
            toTypeTotalBalance: toTypeSnap?.total,
            typeLabel: fromTypeSnap.label,
            toTypeLabel: toTypeSnap?.label,
            affectsBalance,
        };

        if (!affectsBalance) {
            continue;
        }

        // Reverse transaction for earlier entries
        if (rawType === 'EXPENSE' || rawType === 'DEBIT') {
            runningAcc[accId] = round2(currentAccBal + amt);
            if (isLiquidAcc) runningTotal = round2(runningTotal + amt);
            if (acc?.type === 'BANK') runningBankTotal = round2(runningBankTotal + amt);
            else if (acc?.type === 'CASH') runningCashTotal = round2(runningCashTotal + amt);
            else if (acc?.type === 'CREDIT') runningCreditTotal = round2(runningCreditTotal + amt);
        } else if (rawType === 'INCOME' || rawType === 'CREDIT') {
            runningAcc[accId] = round2(currentAccBal - amt);
            if (isLiquidAcc) runningTotal = round2(runningTotal - amt);
            if (acc?.type === 'BANK') runningBankTotal = round2(runningBankTotal - amt);
            else if (acc?.type === 'CASH') runningCashTotal = round2(runningCashTotal - amt);
            else if (acc?.type === 'CREDIT') runningCreditTotal = round2(runningCreditTotal - amt);
        } else if (rawType === 'TRANSFER') {
            if (isSelfTransfer) {
                if (acc?.type === 'IOU') {
                    runningAcc[accId] = round2(currentAccBal - amt);
                }
            } else {
                runningAcc[accId] = round2(currentAccBal + amt);
                if (acc?.type === 'BANK') runningBankTotal = round2(runningBankTotal + amt);
                else if (acc?.type === 'CASH') runningCashTotal = round2(runningCashTotal + amt);
                else if (acc?.type === 'CREDIT') runningCreditTotal = round2(runningCreditTotal + amt);

                if (t.to_account_id) {
                    const toBal = runningAcc[t.to_account_id] ?? 0;
                    runningAcc[t.to_account_id] = round2(toBal - amt);
                    if (toAcc?.type === 'BANK') runningBankTotal = round2(runningBankTotal - amt);
                    else if (toAcc?.type === 'CASH') runningCashTotal = round2(runningCashTotal - amt);
                    else if (toAcc?.type === 'CREDIT') runningCreditTotal = round2(runningCreditTotal - amt);
                }
                if (isLiquidAcc && !isToLiquid) runningTotal = round2(runningTotal + amt);
                else if (!isLiquidAcc && isToLiquid) runningTotal = round2(runningTotal - amt);
            }
        }
    }

    return map;
};

/**
 * Formats the running-balance subtitle on a transaction row, picking the destination
 * account for incoming transfers when filtered specifically to that destination.
 */
export const formatRowBalanceSubtext = (
    t: Transaction,
    balInfo: TxBalanceInfo,
    balanceDisplayMode: BalanceDisplayMode,
    accountSystemMode: AccountSystemMode | undefined,
    formatAmount: (amount: number) => string,
    accountFilter: string = 'ALL'
): string => {
    if (accountSystemMode === 'SINGLE' || balanceDisplayMode === 'TOTAL') {
        return `Total: ${formatAmount(balInfo.totalBalance)}`;
    }

    const useDestinationPerspective = (() => {
        if (t.type !== 'TRANSFER' || !t.to_account_id || t.to_account_id === t.account_id) return false;
        if (accountFilter.startsWith('ID:')) {
            const targetId = parseInt(accountFilter.replace('ID:', ''), 10);
            return t.to_account_id === targetId && t.account_id !== targetId;
        }
        if (accountFilter !== 'ALL') {
            return balInfo.toAccountType === accountFilter && balInfo.accountType !== accountFilter;
        }
        return false;
    })();

    if (balanceDisplayMode === 'ACCOUNT') {
        if (useDestinationPerspective && balInfo.toShortAccountName && balInfo.toAccountBalance !== undefined) {
            return `${balInfo.toShortAccountName}: ${formatAmount(balInfo.toAccountBalance)}`;
        }
        return `${balInfo.shortAccountName}: ${formatAmount(balInfo.accountBalance)}`;
    }

    if (useDestinationPerspective && balInfo.toTypeLabel && balInfo.toTypeTotalBalance !== undefined) {
        return `${balInfo.toTypeLabel}: ${formatAmount(balInfo.toTypeTotalBalance)}`;
    }
    return `${balInfo.typeLabel}: ${formatAmount(balInfo.typeTotalBalance)}`;
};
