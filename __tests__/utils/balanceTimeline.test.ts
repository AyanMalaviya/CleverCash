import {
    computeTxBalanceMap,
    getTxDeltaForAccount,
    parseTxDate,
    sortTransactionsChronoDesc,
    txAffectsBalance,
} from '../../src/utils/balanceTimeline';
import { computeCalibrationPlan } from '../../src/database/services';
import { Account, BalanceAdjustment, Transaction } from '../../src/types/database';

describe('balanceTimeline & point calibration engine', () => {
    const bankAccount: Account = {
        id: 1,
        name: 'HDFC Bank',
        type: 'BANK',
        balance: 2375,
        initial_balance: 2000,
        currency: 'INR',
    };

    const cashAccount: Account = {
        id: 2,
        name: 'Wallet Cash',
        type: 'CASH',
        balance: 500,
        initial_balance: 500,
        currency: 'INR',
    };

    const accountsMap = new Map<number, Account>([
        [bankAccount.id, bankAccount],
        [cashAccount.id, cashAccount],
    ]);

    it('treats affects_balance = 0 transactions as zero balance delta while keeping regular transactions exact', () => {
        const normalExp: Transaction = {
            id: 10,
            amount: 125.5,
            type: 'EXPENSE',
            account_id: 1,
            title: 'Groceries',
            date: '2026-11-15T10:00:00.000Z',
            affects_balance: 1,
        };
        const recordOnly: Transaction = { ...normalExp, id: 11, affects_balance: 0 };

        expect(txAffectsBalance(normalExp)).toBe(true);
        expect(txAffectsBalance(recordOnly)).toBe(false);
        expect(getTxDeltaForAccount(normalExp, 1, 'BANK')).toBe(-125.5);
        expect(getTxDeltaForAccount(recordOnly, 1, 'BANK')).toBe(0);
    });

    it('reconstructs historical before/after balances across transactions and manual adjustments', () => {
        const txs: Transaction[] = [
            {
                id: 1,
                amount: 500,
                type: 'INCOME',
                account_id: 1,
                title: 'Opening Deposit',
                date: '2026-11-01T10:00:00.000Z',
                affects_balance: 1,
            },
            {
                id: 2,
                amount: 125,
                type: 'EXPENSE',
                account_id: 1,
                title: 'Lunch',
                date: '2026-11-10T10:00:00.000Z',
                affects_balance: 1,
            },
        ];
        const adjustments: BalanceAdjustment[] = [
            {
                id: 100,
                account_id: 1,
                previous_balance: 2000,
                new_balance: 2500,
                delta: 500,
                date: '2026-11-05T10:00:00.000Z',
                note: 'Manual +500 gap',
            },
        ];

        const balMap = computeTxBalanceMap(txs, [bankAccount, cashAccount], accountsMap, adjustments);

        // Latest tx (#2, after +500 adjustment & -125 expense): 2500 -> 2375
        expect(balMap[2].accountBalanceBefore).toBe(2500);
        expect(balMap[2].accountBalance).toBe(2375);

        // Older tx (#1, before +500 adjustment): reversed back cleanly to 1500 -> 2000
        expect(balMap[1].accountBalanceBefore).toBe(1500);
        expect(balMap[1].accountBalance).toBe(2000);
    });

    it('calibrates mid-history gaps via FROM_HERE_FORWARD and RESET_LATER_FROM_HERE accurately', () => {
        const txs: Transaction[] = [
            {
                id: 1,
                amount: 500,
                type: 'INCOME',
                account_id: 1,
                title: 'Opening Deposit',
                date: '2026-11-01T10:00:00.000Z',
                affects_balance: 1,
            },
            {
                id: 2,
                amount: 125,
                type: 'EXPENSE',
                account_id: 1,
                title: 'Lunch',
                date: '2026-11-10T10:00:00.000Z',
                affects_balance: 1,
            },
        ];

        // User notices balance jumped by +500 before Lunch (so Lunch shows 2375 instead of 1875)
        const adjustments: BalanceAdjustment[] = [
            {
                id: 100,
                account_id: 1,
                previous_balance: 2000,
                new_balance: 2500,
                delta: 500,
                date: '2026-11-05T10:00:00.000Z',
                note: 'Unwanted +500 jump',
            },
        ];

        // Setting balance BEFORE Lunch (#2) back to 2000 with FROM_HERE_FORWARD leaves older #1 at 2000
        // and updates Lunch closing balance + live balance to 1875.
        const forwardPlan = computeCalibrationPlan(
            bankAccount,
            txs,
            adjustments,
            2000,
            { kind: 'TX', txId: 2, position: 'BEFORE' },
            'FROM_HERE_FORWARD'
        );

        expect(forwardPlan.currentBalanceAtPoint).toBe(2500);
        expect(forwardPlan.diff).toBe(-500);
        expect(forwardPlan.liveBalanceAfter).toBe(1875);
        expect(forwardPlan.olderSample?.afterNew).toBe(2000);
        expect(forwardPlan.anchorSample?.beforeNew).toBe(2000);
        expect(forwardPlan.anchorSample?.afterNew).toBe(1875);

        // Recalculating cleanly from tx #1 AFTER=2000 clears later manual adjustments cleanly
        const resetPlan = computeCalibrationPlan(
            bankAccount,
            txs,
            adjustments,
            2000,
            { kind: 'TX', txId: 1, position: 'AFTER' },
            'RESET_LATER_FROM_HERE'
        );
        expect(resetPlan.deletedAdjustmentIds).toEqual([100]);
        expect(resetPlan.liveBalanceAfter).toBe(1875);
    });

    it('parses SQLite UTC timestamps and sorts descending consistently', () => {
        const d = parseTxDate('2026-11-29 10:00:00');
        expect(d.toISOString()).toBe('2026-11-29T10:00:00.000Z');

        const sorted = sortTransactionsChronoDesc([
            { id: 1, date: '2026-11-01T10:00:00.000Z' },
            { id: 3, date: '2026-11-29T10:00:00.000Z' },
            { id: 2, date: '2026-11-29T10:00:00.000Z' },
        ]);
        expect(sorted.map((x) => x.id)).toEqual([3, 2, 1]);
    });
});
