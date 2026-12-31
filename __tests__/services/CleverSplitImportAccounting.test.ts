const mockDb = {
    getAllAsync: jest.fn(),
    getFirstAsync: jest.fn(),
    runAsync: jest.fn(),
    execAsync: jest.fn(),
    withTransactionAsync: jest.fn(async (cb: () => Promise<void>) => cb()),
};

jest.mock('../../src/database/db', () => ({
    openDatabase: jest.fn(async () => mockDb),
}));

jest.mock('../../src/events/ledgerEvents', () => ({
    emitLedgerChange: jest.fn(),
}));

jest.mock('../../src/services/AutoBackupService', () => ({
    triggerAutoBackupAfterTransaction: jest.fn(),
}));

import { syncGroupBalanceToLocalIou } from '../../src/database/services';
import { computeCloseGroupAccountPlan } from '../../src/utils/cleverSplitCloseSummary';

describe('computeCloseGroupAccountPlan (2000 paid / 500x2 received / 500 left scenarios)', () => {
    it('deducts ₹1,000 total (₹500 fair share + ₹500 lent via F3 IOU) when 2 of 3 friends repaid unlinked', () => {
        // Paid 2000 for 4 (share = 500), got 500 + 500 = 1000 unlinked, 1 friend still owes 500
        const plan = computeCloseGroupAccountPlan({
            recordExpense: true,
            importUnsettledIous: true,
            totalShare: 500,
            alreadyImportedShare: 0,
            unimportedShare: 500,
            yourBalance: 500,
            totalYouOwe: 0,
            totalTheyOwe: 500,
            alreadyLinkedExpenseOutflow: 0,
            linkedSettlementOutflow: 0,
            linkedSettlementInflow: 0,
        });

        expect(plan.bankExpenseAmount).toBe(500);
        expect(plan.lentBankOutflow).toBe(500);
        expect(plan.reimbursementAdjustment).toBe(0);
        // Bank loses ₹500 expense + ₹500 F3 IOU transfer = ₹1,000 (= ₹2,000 paid - ₹1,000 received)
        expect(plan.totalNetBankDeduction).toBe(1000);
    });

    it('deducts ₹2,000 at close when the two ₹500 repayments were already deposited into Bank (+₹1,000 INCOME)', () => {
        // Bank already got +500 and +500 mid-way without -2000 ever leaving Bank
        const plan = computeCloseGroupAccountPlan({
            recordExpense: true,
            importUnsettledIous: true,
            totalShare: 500,
            alreadyImportedShare: 0,
            unimportedShare: 500,
            yourBalance: 500,
            totalYouOwe: 0,
            totalTheyOwe: 500,
            alreadyLinkedExpenseOutflow: 0,
            linkedSettlementOutflow: 0,
            linkedSettlementInflow: 1000,
        });

        expect(plan.bankExpenseAmount).toBe(500);
        expect(plan.lentBankOutflow).toBe(500);
        expect(plan.reimbursementAdjustment).toBe(1000);
        // Close deducts ₹2,000 total so net bank change after +₹1,000 deposits is exact -₹1,000
        expect(plan.totalNetBankDeduction).toBe(2000);
    });

    it('credits ₹1,000 unlinked repayments and avoids double-deducting F3 when Full Bill (₹2,000) was pre-imported', () => {
        const plan = computeCloseGroupAccountPlan({
            recordExpense: true,
            importUnsettledIous: true,
            totalShare: 500,
            alreadyImportedShare: 500,
            unimportedShare: 0,
            yourBalance: 500,
            totalYouOwe: 0,
            totalTheyOwe: 500,
            alreadyLinkedExpenseOutflow: 2000,
            linkedSettlementOutflow: 0,
            linkedSettlementInflow: 0,
        });

        expect(plan.bankExpenseAmount).toBe(0);
        expect(plan.iouBankTransferBudget).toBe(0);
        expect(plan.lentBankOutflow).toBe(0);
        expect(plan.reimbursementAdjustment).toBe(-1000);
        // -2000 pre-imported + 1000 credited back = -1000 net Bank, +500 F3 IOU
        expect(plan.totalNetBankDeduction).toBe(-1000);
    });

    it('transfers remaining ₹500 lent to F3 IOU when individual SHARE_ONLY (₹500) was pre-imported', () => {
        const plan = computeCloseGroupAccountPlan({
            recordExpense: true,
            importUnsettledIous: true,
            totalShare: 500,
            alreadyImportedShare: 500,
            unimportedShare: 0,
            yourBalance: 500,
            totalYouOwe: 0,
            totalTheyOwe: 500,
            alreadyLinkedExpenseOutflow: 500,
            linkedSettlementOutflow: 0,
            linkedSettlementInflow: 0,
        });

        expect(plan.bankExpenseAmount).toBe(0);
        expect(plan.iouBankTransferBudget).toBe(500);
        expect(plan.lentBankOutflow).toBe(500);
        expect(plan.reimbursementAdjustment).toBe(0);
        expect(plan.totalNetBankDeduction).toBe(500);
    });

    it('keeps bank accounts completely untouched when recordExpense is false', () => {
        const plan = computeCloseGroupAccountPlan({
            recordExpense: false,
            importUnsettledIous: true,
            totalShare: 500,
            alreadyImportedShare: 0,
            unimportedShare: 500,
            yourBalance: 500,
            totalYouOwe: 0,
            totalTheyOwe: 500,
        });

        expect(plan.lentBankOutflow).toBe(0);
        expect(plan.reimbursementAdjustment).toBe(0);
        expect(plan.totalNetBankDeduction).toBe(0);
    });
});

describe('syncGroupBalanceToLocalIou bank-funded transfers', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('creates a TRANSFER from sourceAccountId to friend IOU and deducts sourceAccountId balance', async () => {
        mockDb.getAllAsync
            // existing IOU accounts
            .mockResolvedValueOnce([{ id: 30, name: 'Rohan', type: 'IOU', balance: 0 }])
            // existing synced tx check
            .mockResolvedValueOnce([]);
        mockDb.getFirstAsync.mockResolvedValueOnce({ name: 'HDFC Bank', balance: 8500 });
        mockDb.runAsync.mockResolvedValue({ lastInsertRowId: 701 });

        const res = await syncGroupBalanceToLocalIou('Rohan', 500, 'THEY_OWE_YOU', 'Dinner', 10);

        expect(res.previousBalance).toBe(0);
        expect(res.newBalance).toBe(500);
        expect(res.transactionId).toBe(701);

        // IOU +500
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = ? WHERE id = ?;',
            [500, 30]
        );
        // Bank -500
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance - ? WHERE id = ?;',
            [500, 10]
        );
        // TRANSFER(from: 10, to: 30)
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            expect.stringContaining("VALUES (?, 'TRANSFER', ?, ?, NULL"),
            [500, 10, 30, 'Rohan owes you', 'Synced from Group: Dinner', expect.any(String)]
        );
    });

    it('is idempotent when re-synced later without changing amount or bank source', async () => {
        mockDb.getAllAsync
            .mockResolvedValueOnce([{ id: 30, name: 'Rohan', type: 'IOU', balance: 500 }])
            .mockResolvedValueOnce([
                {
                    id: 701,
                    type: 'TRANSFER',
                    account_id: 10,
                    to_account_id: 30,
                    amount: 500,
                    notes: 'Synced from Group: Dinner',
                },
            ]);

        const res = await syncGroupBalanceToLocalIou('Rohan', 500, 'THEY_OWE_YOU', 'Dinner', null);

        expect(res.amountAdded).toBe(0);
        expect(mockDb.runAsync).not.toHaveBeenCalled();
    });

    it('upgrades an IOU-only self-transfer to a bank-funded transfer without altering IOU balance twice', async () => {
        mockDb.getAllAsync
            .mockResolvedValueOnce([{ id: 30, name: 'Rohan', type: 'IOU', balance: 500 }])
            .mockResolvedValueOnce([
                {
                    id: 701,
                    type: 'TRANSFER',
                    account_id: 30,
                    to_account_id: 30,
                    amount: 500,
                    notes: 'Synced from Group: Dinner',
                },
            ]);
        mockDb.runAsync.mockResolvedValue({});

        const res = await syncGroupBalanceToLocalIou('Rohan', 500, 'THEY_OWE_YOU', 'Dinner', 10);

        expect(res.newBalance).toBe(500);
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            'UPDATE accounts SET balance = balance - ? WHERE id = ?;',
            [500, 10]
        );
        expect(mockDb.runAsync).toHaveBeenCalledWith(
            expect.stringContaining('UPDATE transactions'),
            [500, 10, 30, 'Rohan owes you', 'Synced from Group: Dinner', expect.any(String), 701]
        );
    });
});
