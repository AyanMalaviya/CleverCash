import { roundMoney } from './moneyMath';

export interface CloseGroupExportState {
    recordExpense: boolean;
    netBankExpenseAmount: number;
    lentBankOutflow?: number;
    reimbursementAdjustment?: number;
    importUnsettledIous: boolean;
    unsettledDebtsCount: number;
}

export interface CloseGroupAccountPlanInput {
    recordExpense: boolean;
    importUnsettledIous: boolean;
    totalShare: number;
    alreadyImportedShare: number;
    unimportedShare: number;
    yourBalance: number;
    totalYouOwe: number;
    totalTheyOwe: number;
    alreadyLinkedExpenseOutflow?: number;
    linkedSettlementOutflow?: number;
    linkedSettlementInflow?: number;
}

export interface CloseGroupAccountPlan {
    /** Personal expense transaction for your fair share not yet imported or offset by YOU_OWE IOUs. */
    bankExpenseAmount: number;
    /** Portion of friends' share already deducted via individual Full Bill expense imports. */
    extraExpenseAlreadyDeducted: number;
    /** Maximum THEY_OWE_YOU principal that can be deducted from bank via TRANSFER(Bank -> Friend IOU). */
    iouBankTransferBudget: number;
    /** Planned bank outflow via THEY_OWE_YOU IOU transfers. */
    lentBankOutflow: number;
    /** Net adjustment (positive = EXPENSE outflow, negative = INCOME reimbursement) for linked settlements / full bills. */
    reimbursementAdjustment: number;
    /** Total net deduction from the selected personal bank/cash account (positive = outflow, negative = net inflow). */
    totalNetBankDeduction: number;
}

/**
 * Computes exact double-entry personal account movements for finalizing a CleverSplit group.
 * Preserves full opt-out behavior (`recordExpense = false` leaves bank/cash accounts completely untouched)
 * while ensuring that when personal accounts ARE synced, paid bills, mid-way reimbursements, and
 * remaining `THEY_OWE_YOU` IOU loans balance without phantom money or missing deductions.
 */
export function computeCloseGroupAccountPlan(
    input: CloseGroupAccountPlanInput
): CloseGroupAccountPlan {
    const {
        recordExpense,
        importUnsettledIous,
        totalShare,
        alreadyImportedShare,
        unimportedShare,
        yourBalance,
        totalYouOwe,
        totalTheyOwe,
        alreadyLinkedExpenseOutflow = alreadyImportedShare,
        linkedSettlementOutflow = 0,
        linkedSettlementInflow = 0,
    } = input;

    const bankExpenseAmount = Math.max(
        0,
        roundMoney(unimportedShare - (importUnsettledIous ? totalYouOwe : 0))
    );
    const extraExpenseAlreadyDeducted = Math.max(
        0,
        roundMoney(alreadyLinkedExpenseOutflow - alreadyImportedShare)
    );
    const iouBankTransferBudget = recordExpense && importUnsettledIous
        ? Math.max(0, roundMoney(totalTheyOwe - extraExpenseAlreadyDeducted))
        : 0;
    const lentBankOutflow = iouBankTransferBudget;

    if (!recordExpense) {
        return {
            bankExpenseAmount,
            extraExpenseAlreadyDeducted,
            iouBankTransferBudget: 0,
            lentBankOutflow: 0,
            reimbursementAdjustment: 0,
            totalNetBankDeduction: 0,
        };
    }

    let reimbursementAdjustment = 0;
    const alreadyAppliedNetOutflow = roundMoney(
        alreadyLinkedExpenseOutflow + linkedSettlementOutflow - linkedSettlementInflow
    );
    const hasLinkedDistortions =
        Math.abs(linkedSettlementInflow) > 0.005 ||
        Math.abs(linkedSettlementOutflow) > 0.005 ||
        extraExpenseAlreadyDeducted > 0.005;

    if (importUnsettledIous) {
        const targetTotalNetBankOutflow = roundMoney(totalShare + yourBalance);
        const appliedNow = roundMoney(bankExpenseAmount + lentBankOutflow);
        reimbursementAdjustment = roundMoney(
            targetTotalNetBankOutflow - alreadyAppliedNetOutflow - appliedNow
        );
    } else if (hasLinkedDistortions) {
        // Without IOU tracking, only reconcile unrecorded bill principal offset by linked settlements
        // or excess Full Bill reimbursements, without fabricating IOU loans onto bank.
        reimbursementAdjustment = roundMoney(
            linkedSettlementInflow - linkedSettlementOutflow - extraExpenseAlreadyDeducted
        );
    }

    const totalNetBankDeduction = roundMoney(
        bankExpenseAmount + lentBankOutflow + reimbursementAdjustment
    );

    return {
        bankExpenseAmount,
        extraExpenseAlreadyDeducted,
        iouBankTransferBudget,
        lentBankOutflow,
        reimbursementAdjustment,
        totalNetBankDeduction,
    };
}

export interface ClosedGroupArchiveMeta {
    final_imported_tx_id?: number | null;
    final_imported_share?: number | null;
    final_imported_account_name?: string | null;
}

export function willCloseExportToPersonalAccounts({
    recordExpense,
    netBankExpenseAmount,
    lentBankOutflow = 0,
    reimbursementAdjustment = 0,
    importUnsettledIous,
    unsettledDebtsCount,
}: CloseGroupExportState): boolean {
    const netBankImpact = roundMoney(netBankExpenseAmount + lentBankOutflow + reimbursementAdjustment);
    const exportsBankExpense = recordExpense && (netBankExpenseAmount > 0 || lentBankOutflow > 0 || Math.abs(netBankImpact) > 0.01);
    const exportsIous = importUnsettledIous && unsettledDebtsCount > 0;
    return exportsBankExpense || exportsIous;
}

export function getCloseGroupConfirmButtonLabel(state: CloseGroupExportState): string {
    const hasBankImpact =
        state.netBankExpenseAmount > 0 ||
        (state.lentBankOutflow ?? 0) > 0 ||
        Math.abs(state.reimbursementAdjustment ?? 0) > 0.01;
    if (state.recordExpense && hasBankImpact) {
        return 'Confirm & Move to CleverCash';
    }
    if (state.importUnsettledIous && state.unsettledDebtsCount > 0) {
        return 'Confirm & Close & Sync IOUs';
    }
    return 'Confirm & Close Group';
}

export function getCloseGroupModalAccountSubtitle({
    closeRecordExpense,
    netBankExpenseAmount,
    unimportedShareAmount,
    totalLentBankOutflow = 0,
    reimbursementAdjustment = 0,
    formatAmount,
}: {
    closeRecordExpense: boolean;
    netBankExpenseAmount: number;
    unimportedShareAmount: number;
    totalLentBankOutflow?: number;
    reimbursementAdjustment?: number;
    formatAmount: (amount: number) => string;
}): string {
    const totalOutflow = roundMoney(
        netBankExpenseAmount + totalLentBankOutflow + reimbursementAdjustment
    );
    if (netBankExpenseAmount <= 0 && totalLentBankOutflow <= 0 && Math.abs(reimbursementAdjustment) < 0.01) {
        return `Fair share (${formatAmount(unimportedShareAmount)}) is fully captured via IOU debts you owe`;
    }
    if (!closeRecordExpense) {
        return 'Personal bank & cash accounts will NOT be affected';
    }
    if (totalOutflow < -0.01) {
        return `Credit net reimbursement of ${formatAmount(Math.abs(totalOutflow))} back to your CleverCash account`;
    }
    if (totalLentBankOutflow > 0.01 || Math.abs(reimbursementAdjustment) > 0.01) {
        const parts: string[] = [];
        if (netBankExpenseAmount > 0.01) parts.push(`${formatAmount(netBankExpenseAmount)} share`);
        if (totalLentBankOutflow > 0.01) parts.push(`${formatAmount(totalLentBankOutflow)} lent via IOUs`);
        if (reimbursementAdjustment > 0.01) parts.push(`${formatAmount(reimbursementAdjustment)} settled bill`);
        else if (reimbursementAdjustment < -0.01) parts.push(`less ${formatAmount(Math.abs(reimbursementAdjustment))} repaid`);
        return `Deduct ${formatAmount(totalOutflow)} total from your CleverCash account (${parts.join(' + ')})`;
    }
    return `Deduct ${formatAmount(netBankExpenseAmount)} from your CleverCash account`;
}

export function getClosedGroupBannerSubtitle(
    group: ClosedGroupArchiveMeta | null | undefined,
    formatAmount: (amount: number) => string
): string {
    if (group?.final_imported_tx_id && group.final_imported_share && group.final_imported_share > 0) {
        return `Your fair share ${formatAmount(group.final_imported_share)} was recorded in ${group.final_imported_account_name || 'your personal account'}.`;
    }
    return 'Group settled and closed. Personal accounts were not affected.';
}

export function getClosedGroupArchiveCardSubtitle(
    group: ClosedGroupArchiveMeta | null | undefined
): string {
    if (group?.final_imported_tx_id) {
        return `Selected expenses were recorded in ${group.final_imported_account_name || 'CleverCash'}. This group is locked as an immutable archive.`;
    }
    return 'Personal bank and cash accounts were not affected. This group is locked as an immutable archive.';
}

export function getClosedGroupListCardSubtitle(
    group: ClosedGroupArchiveMeta | null | undefined
): string {
    if (group?.final_imported_tx_id) {
        return 'Settled & Exported to CleverCash';
    }
    return 'Settled & Closed Archive';
}

export function getCloseGroupCompletionAlertTitle({
    expenseTxId,
    importedIousCount,
}: {
    expenseTxId?: number | null;
    importedIousCount: number;
}): string {
    if (expenseTxId !== null && expenseTxId !== undefined) {
        return 'Settled to CleverCash';
    }
    if (importedIousCount > 0) {
        return 'Group Closed & IOUs Synced';
    }
    return 'Group Closed';
}

export function buildCloseGroupCompletionMessage({
    expenseTxId,
    recordedBankAmount,
    bankExpenseAmount,
    lentBankAmount = 0,
    reimbursementAdjustment = 0,
    accountName,
    importedIousCount,
    importIousSelected,
    formatAmount,
}: {
    expenseTxId?: number | null;
    recordedBankAmount: number;
    bankExpenseAmount?: number;
    lentBankAmount?: number;
    reimbursementAdjustment?: number;
    accountName?: string | null;
    importedIousCount: number;
    importIousSelected: boolean;
    formatAmount: (amount: number) => string;
}): string {
    let msg = 'Group settled and closed! ✅';
    if (expenseTxId && accountName && Math.abs(recordedBankAmount) > 0.01) {
        if (recordedBankAmount < 0) {
            msg += `\n• Credited ${formatAmount(Math.abs(recordedBankAmount))} net reimbursement to ${accountName}.`;
        } else if (lentBankAmount > 0.01 || Math.abs(reimbursementAdjustment) > 0.01) {
            const breakdown: string[] = [];
            const sharePart = bankExpenseAmount ?? 0;
            if (sharePart > 0.01) breakdown.push(`${formatAmount(sharePart)} personal expense`);
            if (lentBankAmount > 0.01) breakdown.push(`${formatAmount(lentBankAmount)} lent to friends`);
            if (reimbursementAdjustment > 0.01) breakdown.push(`${formatAmount(reimbursementAdjustment)} settled bill`);
            else if (reimbursementAdjustment < -0.01) breakdown.push(`less ${formatAmount(Math.abs(reimbursementAdjustment))} repaid`);
            msg += `\n• Deducted ${formatAmount(recordedBankAmount)} total from ${accountName}${breakdown.length ? ` (${breakdown.join(' + ')})` : ''}.`;
        } else {
            msg += `\n• Recorded ${formatAmount(recordedBankAmount)} personal expense in ${accountName}.`;
        }
    } else {
        msg += '\n• Personal bank and cash accounts were not affected.';
    }
    if (importedIousCount > 0 && importIousSelected) {
        msg += `\n• Synced ${importedIousCount} pending balance(s) into IOU accounts.`;
    }
    msg += `\n• Active group balance reset to ${formatAmount(0)} to prevent recurrent IOUs.`;
    return msg;
}
