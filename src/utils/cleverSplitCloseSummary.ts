export interface CloseGroupExportState {
    recordExpense: boolean;
    netBankExpenseAmount: number;
    importUnsettledIous: boolean;
    unsettledDebtsCount: number;
}

export interface ClosedGroupArchiveMeta {
    final_imported_tx_id?: number | null;
    final_imported_share?: number | null;
    final_imported_account_name?: string | null;
}

export function willCloseExportToPersonalAccounts({
    recordExpense,
    netBankExpenseAmount,
    importUnsettledIous,
    unsettledDebtsCount,
}: CloseGroupExportState): boolean {
    const exportsBankExpense = recordExpense && netBankExpenseAmount > 0;
    const exportsIous = importUnsettledIous && unsettledDebtsCount > 0;
    return exportsBankExpense || exportsIous;
}

export function getCloseGroupConfirmButtonLabel(state: CloseGroupExportState): string {
    if (state.recordExpense && state.netBankExpenseAmount > 0) {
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
    formatAmount,
}: {
    closeRecordExpense: boolean;
    netBankExpenseAmount: number;
    unimportedShareAmount: number;
    formatAmount: (amount: number) => string;
}): string {
    if (netBankExpenseAmount <= 0) {
        return `Fair share (${formatAmount(unimportedShareAmount)}) is fully captured via IOU debts you owe`;
    }
    if (!closeRecordExpense) {
        return 'Personal bank & cash accounts will NOT be affected';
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
    accountName,
    importedIousCount,
    importIousSelected,
    formatAmount,
}: {
    expenseTxId?: number | null;
    recordedBankAmount: number;
    accountName?: string | null;
    importedIousCount: number;
    importIousSelected: boolean;
    formatAmount: (amount: number) => string;
}): string {
    let msg = 'Group settled and closed! ✅';
    if (expenseTxId && accountName && recordedBankAmount > 0) {
        msg += `\n• Recorded ${formatAmount(recordedBankAmount)} personal expense in ${accountName}.`;
    } else {
        msg += '\n• Personal bank and cash accounts were not affected.';
    }
    if (importedIousCount > 0 && importIousSelected) {
        msg += `\n• Synced ${importedIousCount} pending balance(s) into IOU accounts.`;
    }
    msg += `\n• Active group balance reset to ${formatAmount(0)} to prevent recurrent IOUs.`;
    return msg;
}
