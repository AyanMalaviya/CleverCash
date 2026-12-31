// src/services/LocalSplitService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { openDatabase } from '../database/db';
import { runWithDbWriteLock } from '../database/dbTransaction';
import { addTransaction, deleteTransaction, syncGroupBalanceToLocalIou } from '../database/services';
import { computeCloseGroupAccountPlan } from '../utils/cleverSplitCloseSummary';
import { fromMinorUnits, roundMoney, toMinorUnits } from '../utils/moneyMath';
import {
    AccountAllocation,
    LOCAL_SPLIT_EXTRA_TX_LINKS_KEY,
    allocateSlicesAcrossAccounts,
    normalizeAllocations,
} from '../utils/accountAllocations';

type ExtraTxLinksMap = Record<string, number[]>;

const readExtraTxLinksMap = async (): Promise<ExtraTxLinksMap> => {
    try {
        const raw = await AsyncStorage.getItem(LOCAL_SPLIT_EXTRA_TX_LINKS_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as ExtraTxLinksMap)
            : {};
    } catch {
        return {};
    }
};

const writeExtraTxLinksMap = async (map: ExtraTxLinksMap): Promise<void> => {
    try {
        await AsyncStorage.setItem(LOCAL_SPLIT_EXTRA_TX_LINKS_KEY, JSON.stringify(map));
    } catch {
        // Non-fatal cache write failure
    }
};

export const getLocalExpenseExtraTxIds = async (expenseId: number): Promise<number[]> => {
    const map = await readExtraTxLinksMap();
    const list = map[String(expenseId)];
    return Array.isArray(list) ? list.filter((id) => typeof id === 'number' && id > 0) : [];
};

const setLocalExpenseExtraTxIds = async (expenseId: number, txIds: number[]): Promise<void> => {
    const clean = txIds.filter((id) => typeof id === 'number' && id > 0);
    const map = await readExtraTxLinksMap();
    if (clean.length > 0) {
        map[String(expenseId)] = clean;
    } else if (String(expenseId) in map) {
        delete map[String(expenseId)];
    } else {
        return;
    }
    await writeExtraTxLinksMap(map);
};

export const LOCAL_SPLIT_MEMBER_IOU_LINKS_KEY = '@local_split_member_iou_links_v1';

type MemberIouLinksMap = Record<string, number>;

const readMemberIouLinksMap = async (): Promise<MemberIouLinksMap> => {
    try {
        const raw = await AsyncStorage.getItem(LOCAL_SPLIT_MEMBER_IOU_LINKS_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as MemberIouLinksMap)
            : {};
    } catch {
        return {};
    }
};

export const getLocalMemberIouLinks = async (): Promise<Record<number, number>> => {
    const rawMap = await readMemberIouLinksMap();
    const out: Record<number, number> = {};
    for (const [k, v] of Object.entries(rawMap)) {
        const memberId = Number(k);
        const iouId = Number(v);
        if (Number.isInteger(memberId) && memberId > 0 && Number.isInteger(iouId) && iouId > 0) {
            out[memberId] = iouId;
        }
    }
    return out;
};

export const setLocalMemberIouLink = async (
    memberId: number,
    iouAccountId: number | null
): Promise<void> => {
    if (!memberId || memberId <= 0) return;
    const rawMap = await readMemberIouLinksMap();
    const key = String(memberId);
    if (iouAccountId && iouAccountId > 0) {
        rawMap[key] = Number(iouAccountId);
    } else if (key in rawMap) {
        delete rawMap[key];
    } else {
        return;
    }
    try {
        await AsyncStorage.setItem(LOCAL_SPLIT_MEMBER_IOU_LINKS_KEY, JSON.stringify(rawMap));
    } catch {
        // Non-fatal cache write failure
    }
};

// ─── Interfaces ───────────────────────────────────────────────────

export interface LocalSplitGroup {
    id: number;
    name: string;
    emoji: string;
    currency: string;
    notes?: string | null;
    is_archived: number;
    created_at: string;
    updated_at: string;
    total_spent?: number;
    member_count?: number;
    your_net_balance?: number;
    is_closed?: number;
    closed_at?: string | null;
    final_imported_tx_id?: number | null;
    final_imported_share?: number;
    final_imported_account_name?: string | null;
}

export interface LocalSplitMember {
    id: number;
    group_id: number;
    name: string;
    is_you: number; // 1 = device owner / "You", 0 = friend
    phone?: string | null;
    upi_id?: string | null;
    avatar_color?: string | null;
    created_at: string;
}

export interface LocalSplitExpense {
    id: number;
    group_id: number;
    title: string;
    amount: number;
    category?: string;
    categoryIcon?: string;
    categoryColor?: string;
    category_icon?: string | null;
    category_color?: string | null;
    date: string;
    paid_by_member_id: number;
    paid_by_member_name?: string;
    split_type: 'EQUAL' | 'EXACT' | 'PERCENT';
    notes?: string | null;
    receipt_uri?: string | null;
    linked_transaction_id?: number | null;
    created_at: string;
    splits?: LocalSplitExpenseSplit[];
}

export interface LocalSplitExpenseSplit {
    id?: number;
    expense_id?: number;
    member_id: number;
    member_name?: string;
    owed_amount: number;
}

export interface LocalSplitSettlement {
    id: number;
    group_id: number;
    payer_member_id: number;
    payer_name?: string;
    payee_member_id: number;
    payee_name?: string;
    amount: number;
    method: 'CASH' | 'UPI' | 'OTHER';
    notes?: string | null;
    settled_at: string;
    linked_transaction_id?: number | null;
}

export interface LocalMemberBalance {
    memberId: number;
    name: string;
    isYou: boolean;
    totalPaid: number;
    totalOwed: number;
    netBalance: number; // positive = gets back money, negative = owes money
    upiId?: string | null;
    avatarColor?: string | null;
}

export interface LocalSimplifiedDebt {
    fromMemberId: number;
    fromMemberName: string;
    fromIsYou: boolean;
    toMemberId: number;
    toMemberName: string;
    toIsYou: boolean;
    toUpiId?: string | null;
    amount: number;
}

const DEFAULT_AVATAR_COLORS = [
    '#6366f1', '#ec4899', '#10b981', '#f59e0b',
    '#8b5cf6', '#06b6d4', '#f43f5e', '#14b8a6',
    '#3b82f6', '#84cc16', '#d946ef', '#f97316',
];

export const getRandomAvatarColor = (index: number = 0) => {
    return DEFAULT_AVATAR_COLORS[index % DEFAULT_AVATAR_COLORS.length];
};

// ─── Group Operations ─────────────────────────────────────────────

export const createLocalGroup = async (
    name: string,
    emoji: string = '👥',
    currency: string = 'INR',
    memberNames: string[] = [],
    yourName: string = 'You',
    userUpiId?: string
): Promise<number> => {
    const db = await openDatabase();
    const cleanName = name.trim() || 'New Trip / Group';
    const cleanEmoji = emoji.trim() || '👥';

    const result = await db.runAsync(
        `INSERT INTO local_split_groups (name, emoji, currency) VALUES (?, ?, ?)`,
        [cleanName, cleanEmoji, currency]
    );
    const groupId = result.lastInsertRowId;

    // 1. Add "You" (the user managing everything)
    await db.runAsync(
        `INSERT INTO local_split_members (group_id, name, is_you, upi_id, avatar_color) VALUES (?, ?, 1, ?, ?)`,
        [groupId, yourName.trim() || 'You', userUpiId?.trim() || null, '#6366f1']
    );

    // 2. Add each friend specified
    const addedNames = new Set<string>();
    addedNames.add((yourName.trim() || 'You').toLowerCase());

    let colorIndex = 1;
    for (const rawFriend of memberNames) {
        const friend = rawFriend.trim();
        if (friend && !addedNames.has(friend.toLowerCase())) {
            addedNames.add(friend.toLowerCase());
            await db.runAsync(
                `INSERT INTO local_split_members (group_id, name, is_you, avatar_color) VALUES (?, ?, 0, ?)`,
                [groupId, friend, getRandomAvatarColor(colorIndex++)]
            );
        }
    }

    return groupId;
};

export const getLocalGroups = async (): Promise<LocalSplitGroup[]> => {
    const overview = await computeAllLocalGroupsOverview();
    return overview.groups;
};

export const getLocalGroupById = async (groupId: number): Promise<LocalSplitGroup | null> => {
    const db = await openDatabase();
    const group = await db.getFirstAsync<LocalSplitGroup>(
        `SELECT * FROM local_split_groups WHERE id = ?`,
        [groupId]
    );
    if (!group) return null;

    const members = await db.getAllAsync<LocalSplitMember>(
        `SELECT * FROM local_split_members WHERE group_id = ?`,
        [groupId]
    );
    const totalRow = await db.getFirstAsync<{ total: number | null }>(
        `SELECT SUM(amount) as total FROM local_split_expenses WHERE group_id = ?`,
        [groupId]
    );
    const isClosed = group.is_closed === 1;
    const { yourBalance } = await calculateLocalGroupBalances(groupId);

    return {
        ...group,
        member_count: members.length,
        total_spent: totalRow?.total || 0,
        your_net_balance: isClosed ? 0 : yourBalance,
    };
};

export const updateLocalGroup = async (
    groupId: number,
    name: string,
    emoji: string,
    notes?: string
): Promise<void> => {
    const db = await openDatabase();
    await db.runAsync(
        `UPDATE local_split_groups SET name = ?, emoji = ?, notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [name.trim(), emoji.trim() || '👥', notes?.trim() || null, groupId]
    );
};

export const deleteLocalGroup = async (groupId: number): Promise<void> => {
    const db = await openDatabase();
    // Clean up any linked personal transactions first
    const linkedTxs = await db.getAllAsync<{ id?: number; linked_transaction_id: number | null }>(
        `SELECT id, linked_transaction_id FROM local_split_expenses WHERE group_id = ? AND linked_transaction_id IS NOT NULL`,
        [groupId]
    );
    const extraLinksMap = await readExtraTxLinksMap();
    let extraMapDirty = false;
    for (const item of linkedTxs) {
        if (item.linked_transaction_id) {
            try {
                await deleteTransaction(item.linked_transaction_id);
            } catch (e) {
                console.warn('Failed to clean up linked transaction on group delete:', e);
            }
        }
        if (item.id && extraLinksMap[String(item.id)]) {
            for (const extraTxId of extraLinksMap[String(item.id)]) {
                try {
                    await deleteTransaction(extraTxId);
                } catch (e) {
                    console.warn('Failed to clean up extra linked transaction on group delete:', e);
                }
            }
            delete extraLinksMap[String(item.id)];
            extraMapDirty = true;
        }
    }
    if (extraMapDirty) {
        await writeExtraTxLinksMap(extraLinksMap);
    }

    const linkedSettlementTxs = await db.getAllAsync<{ linked_transaction_id: number | null }>(
        `SELECT linked_transaction_id FROM local_split_settlements WHERE group_id = ? AND linked_transaction_id IS NOT NULL`,
        [groupId]
    );
    for (const item of linkedSettlementTxs) {
        if (item.linked_transaction_id) {
            try {
                await deleteTransaction(item.linked_transaction_id);
            } catch (e) {
                console.warn('Failed to clean up linked settlement transaction on group delete:', e);
            }
        }
    }

    await db.runAsync(`DELETE FROM local_split_settlements WHERE group_id = ?`, [groupId]);
    await db.runAsync(`DELETE FROM local_split_expense_splits WHERE expense_id IN (SELECT id FROM local_split_expenses WHERE group_id = ?)`, [groupId]);
    await db.runAsync(`DELETE FROM local_split_expenses WHERE group_id = ?`, [groupId]);
    await db.runAsync(`DELETE FROM local_split_members WHERE group_id = ?`, [groupId]);
    await db.runAsync(`DELETE FROM local_split_groups WHERE id = ?`, [groupId]);
};

// ─── Member Operations ────────────────────────────────────────────

export const getLocalGroupMembers = async (groupId: number): Promise<LocalSplitMember[]> => {
    const db = await openDatabase();
    return await db.getAllAsync<LocalSplitMember>(
        `SELECT * FROM local_split_members WHERE group_id = ? ORDER BY is_you DESC, id ASC`,
        [groupId]
    );
};

export const addLocalMember = async (
    groupId: number,
    name: string,
    phone?: string,
    upiId?: string
): Promise<number> => {
    const db = await openDatabase();
    const countRow = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) as count FROM local_split_members WHERE group_id = ?`,
        [groupId]
    );
    const color = getRandomAvatarColor(countRow?.count || 0);

    const result = await db.runAsync(
        `INSERT INTO local_split_members (group_id, name, is_you, phone, upi_id, avatar_color) VALUES (?, ?, 0, ?, ?, ?)`,
        [groupId, name.trim(), phone?.trim() || null, upiId?.trim() || null, color]
    );
    return result.lastInsertRowId;
};

/**
 * Updates the user's ("You" / is_you = 1) display name across all offline split groups.
 */
export const updateYourNameToAllGroups = async (newYourName: string): Promise<void> => {
    const cleanName = newYourName.trim();
    if (!cleanName) return;
    try {
        const db = await openDatabase();
        await db.runAsync(
            `UPDATE local_split_members SET name = ? WHERE is_you = 1`,
            [cleanName]
        );
    } catch (e) {
        console.warn('Failed to update your name in offline groups:', e);
    }
};

/**
 * Updates the user's ("You" / is_you = 1) UPI ID across all offline split groups.
 */
export const updateYourUpiToAllGroups = async (newUpiId: string): Promise<void> => {
    const cleanUpi = newUpiId.trim();
    try {
        const db = await openDatabase();
        await db.runAsync(
            `UPDATE local_split_members SET upi_id = ? WHERE is_you = 1`,
            [cleanUpi || null]
        );
    } catch (e) {
        console.warn('Failed to update your UPI ID in offline groups:', e);
    }
};

export const updateLocalMember = async (
    memberId: number,
    name: string,
    phone?: string,
    upiId?: string
): Promise<void> => {
    const db = await openDatabase();
    await db.runAsync(
        `UPDATE local_split_members SET name = ?, phone = ?, upi_id = ? WHERE id = ?`,
        [name.trim(), phone?.trim() || null, upiId?.trim() || null, memberId]
    );
};

export const deleteLocalMember = async (memberId: number): Promise<void> => {
    const db = await openDatabase();
    // Delete their splits and settlements
    await db.runAsync(`DELETE FROM local_split_expense_splits WHERE member_id = ?`, [memberId]);
    await db.runAsync(`DELETE FROM local_split_settlements WHERE payer_member_id = ? OR payee_member_id = ?`, [memberId, memberId]);
    await db.runAsync(`DELETE FROM local_split_members WHERE id = ? AND is_you = 0`, [memberId]);
};

// ─── Expense Operations ───────────────────────────────────────────

export interface AddExpenseInput {
    groupId: number;
    title: string;
    amount: number;
    category?: string;
    categoryIcon?: string;
    categoryColor?: string;
    date?: string;
    paidByMemberId: number;
    splitType: 'EQUAL' | 'EXACT' | 'PERCENT';
    splits: { memberId: number; amount: number }[];
    notes?: string;
    receiptUri?: string;
    // Personal Finance Integration ("Manage my own expenses")
    linkPersonalTransaction?: boolean;
    personalAccountId?: number;
    personalLinkMode?: 'SHARE_ONLY' | 'FULL_AMOUNT';
    personalCategoryId?: number;
}

export const addLocalExpense = async (input: AddExpenseInput): Promise<number> => {
    const db = await openDatabase();
    const {
        groupId, title, amount, category, date,
        paidByMemberId, splitType, splits, notes, receiptUri,
        categoryIcon, categoryColor,
        linkPersonalTransaction, personalAccountId, personalLinkMode, personalCategoryId,
    } = input;

    // Check if group is closed
    const group = await db.getFirstAsync<LocalSplitGroup>(
        `SELECT is_closed FROM local_split_groups WHERE id = ?`,
        [groupId]
    );
    if (group && group.is_closed === 1) {
        throw new Error('This group is closed and settled. Reopen or create a new group to add expenses.');
    }

    const txDate = date || new Date().toISOString();
    const cleanAmount = roundMoney(amount);
    let expenseId = 0;

    // Validate personal account before saving the split expense so deduction never silently fails
    if (linkPersonalTransaction) {
        if (!personalAccountId) {
            throw new Error('Please choose a personal account to deduct this expense from.');
        }
        const accExists = await db.getFirstAsync<{ id: number }>(
            `SELECT id FROM accounts WHERE id = ?`,
            [personalAccountId]
        );
        if (!accExists) {
            throw new Error('Selected personal account could not be found.');
        }
    }

    await runWithDbWriteLock(() => db.withTransactionAsync(async () => {
        // 1. Insert into local_split_expenses (Isolated group expense - does not pollute personal finances)
        const result = await db.runAsync(
            `INSERT INTO local_split_expenses (
                group_id, title, amount, category, date, paid_by_member_id, split_type, notes, receipt_uri, linked_transaction_id, category_icon, category_color
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                groupId, title.trim(), cleanAmount, category || 'Miscellaneous', txDate,
                paidByMemberId, splitType, notes?.trim() || null, receiptUri || null, null,
                categoryIcon || null, categoryColor || null,
            ]
        );
        expenseId = result.lastInsertRowId;

        // 2. Insert splits inside the same transaction
        for (const s of splits) {
            const cleanShare = roundMoney(s.amount);
            if (cleanShare > 0) {
                await db.runAsync(
                    `INSERT INTO local_split_expense_splits (expense_id, member_id, owed_amount) VALUES (?, ?, ?)`,
                    [expenseId, s.memberId, cleanShare]
                );
            }
        }

        // Update group timestamp
        await db.runAsync(`UPDATE local_split_groups SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [groupId]);
    }));

    // Optional Personal Finance Integration (runs outside withTransactionAsync because addTransaction manages its own transaction)
    if (linkPersonalTransaction && personalAccountId && expenseId > 0) {
        const youMember = await db.getFirstAsync<{ id: number }>(
            `SELECT id FROM local_split_members WHERE group_id = ? AND is_you = 1 LIMIT 1`,
            [groupId]
        );
        const youShare = youMember
            ? roundMoney(
                  splits
                      .filter((s) => s.memberId === youMember.id)
                      .reduce((sum, s) => sum + (s.amount || 0), 0)
              )
            : 0;
        const shouldDeductFull =
            personalLinkMode === 'FULL_AMOUNT' && youMember && paidByMemberId === youMember.id;
        const txAmount = shouldDeductFull ? cleanAmount : youShare;
        if (txAmount > 0) {
            const txId = await addTransaction(
                txAmount,
                'EXPENSE',
                personalAccountId,
                `CleverSplit: ${title.trim()}`,
                personalCategoryId || undefined,
                notes?.trim() || `Imported from CleverSplit (${shouldDeductFull ? 'Full bill paid' : 'My share'})`,
                receiptUri || undefined,
                txDate
            );
            await linkLocalExpenseToPersonalTx(expenseId, txId);
        }
    }

    return expenseId;
};

export const getLocalGroupExpenses = async (groupId: number): Promise<LocalSplitExpense[]> => {
    const db = await openDatabase();
    const rows = await db.getAllAsync<any>(
        `SELECT e.*, m.name as paid_by_member_name
         FROM local_split_expenses e
         LEFT JOIN local_split_members m ON e.paid_by_member_id = m.id
         WHERE e.group_id = ?
         ORDER BY e.date DESC, e.id DESC`,
        [groupId]
    );

    if (rows.length === 0) {
        return [];
    }

    // Fetch splits in batched queries instead of N+1 per-row queries
    const splitsByExpenseId = new Map<number, any[]>();
    const expenseIds: number[] = rows.map((r) => r.id);
    const CHUNK_SIZE = 400;

    for (let i = 0; i < expenseIds.length; i += CHUNK_SIZE) {
        const chunk = expenseIds.slice(i, i + CHUNK_SIZE);
        const placeholders = chunk.map(() => '?').join(',');
        const splitRows = await db.getAllAsync<any>(
            `SELECT s.*, m.name as member_name
             FROM local_split_expense_splits s
             LEFT JOIN local_split_members m ON s.member_id = m.id
             WHERE s.expense_id IN (${placeholders})`,
            chunk
        );
        for (const split of splitRows) {
            const list = splitsByExpenseId.get(split.expense_id);
            if (list) {
                list.push(split);
            } else {
                splitsByExpenseId.set(split.expense_id, [split]);
            }
        }
    }

    return rows.map((r) => ({
        ...r,
        splits: splitsByExpenseId.get(r.id) ?? [],
    }));
};

export const deleteLocalExpense = async (expenseId: number): Promise<void> => {
    const db = await openDatabase();
    // Check if linked to personal transaction(s) and clean up
    const exp = await db.getFirstAsync<LocalSplitExpense>(
        `SELECT * FROM local_split_expenses WHERE id = ?`,
        [expenseId]
    );
    const extraTxIds = await getLocalExpenseExtraTxIds(expenseId);
    const allTxIds = [
        ...(exp?.linked_transaction_id ? [exp.linked_transaction_id] : []),
        ...extraTxIds,
    ];
    for (const txId of allTxIds) {
        try {
            await deleteTransaction(txId);
        } catch (e) {
            console.warn('Failed to delete linked personal transaction:', e);
        }
    }
    if (extraTxIds.length > 0) {
        await setLocalExpenseExtraTxIds(expenseId, []);
    }

    await db.runAsync(`DELETE FROM local_split_expense_splits WHERE expense_id = ?`, [expenseId]);
    await db.runAsync(`DELETE FROM local_split_expenses WHERE id = ?`, [expenseId]);
};

/**
 * Links an individual group expense to a CleverCash personal finance transaction.
 */
export const linkLocalExpenseToPersonalTx = async (
    expenseId: number,
    transactionId: number
): Promise<void> => {
    const db = await openDatabase();
    await db.runAsync(
        `UPDATE local_split_expenses SET linked_transaction_id = ? WHERE id = ?`,
        [transactionId, expenseId]
    );
    await setLocalExpenseExtraTxIds(expenseId, []);
};

/**
 * Links an individual group expense to one or more CleverCash personal finance transactions
 * (used when an imported expense is split across multiple accounts).
 */
export const linkLocalExpenseToPersonalTxs = async (
    expenseId: number,
    transactionIds: number[]
): Promise<void> => {
    const clean = transactionIds.filter((id) => typeof id === 'number' && id > 0);
    if (clean.length === 0) return;
    const db = await openDatabase();
    await db.runAsync(
        `UPDATE local_split_expenses SET linked_transaction_id = ? WHERE id = ?`,
        [clean[0], expenseId]
    );
    await setLocalExpenseExtraTxIds(expenseId, clean.slice(1));
};

/**
 * Unlinks an individual group expense from CleverCash personal finances and deletes all linked transactions.
 */
export const unlinkLocalExpenseFromPersonalTx = async (
    expenseId: number
): Promise<void> => {
    const db = await openDatabase();
    const exp = await db.getFirstAsync<LocalSplitExpense>(
        `SELECT linked_transaction_id FROM local_split_expenses WHERE id = ?`,
        [expenseId]
    );
    const extraTxIds = await getLocalExpenseExtraTxIds(expenseId);
    const allTxIds = [
        ...(exp?.linked_transaction_id ? [exp.linked_transaction_id] : []),
        ...extraTxIds,
    ];
    for (const txId of allTxIds) {
        try {
            await deleteTransaction(txId);
        } catch (e) {
            console.warn('Failed to delete linked personal transaction:', e);
        }
    }
    if (extraTxIds.length > 0) {
        await setLocalExpenseExtraTxIds(expenseId, []);
    }
    await db.runAsync(
        `UPDATE local_split_expenses SET linked_transaction_id = NULL WHERE id = ?`,
        [expenseId]
    );
};

// ─── Settlement Operations ────────────────────────────────────────

export const recordLocalSettlement = async (
    groupId: number,
    payerMemberId: number,
    payeeMemberId: number,
    amount: number,
    method: 'CASH' | 'UPI' | 'OTHER' = 'CASH',
    notes?: string,
    linkPersonalAccountId?: number | null
): Promise<number> => {
    const db = await openDatabase();

    let linkedTxId: number | null = null;
    if (linkPersonalAccountId) {
        const payer = await db.getFirstAsync<LocalSplitMember>(
            `SELECT * FROM local_split_members WHERE id = ?`,
            [payerMemberId]
        );
        const payee = await db.getFirstAsync<LocalSplitMember>(
            `SELECT * FROM local_split_members WHERE id = ?`,
            [payeeMemberId]
        );
        const group = await db.getFirstAsync<LocalSplitGroup>(
            `SELECT name FROM local_split_groups WHERE id = ?`,
            [groupId]
        );
        const groupName = group?.name || 'CleverSplit';

        if (payer?.is_you === 1 && payee) {
            // You paid friend mid-way -> record Expense in your account
            linkedTxId = await addTransaction(
                amount,
                'EXPENSE',
                linkPersonalAccountId,
                `Settlement to ${payee.name}`,
                undefined,
                `CleverSplit (${groupName}) settlement`,
                undefined,
                new Date().toISOString()
            );
        } else if (payee?.is_you === 1 && payer) {
            // Friend paid You mid-way -> record Income in your account
            linkedTxId = await addTransaction(
                amount,
                'INCOME',
                linkPersonalAccountId,
                `Settlement from ${payer.name}`,
                undefined,
                `CleverSplit (${groupName}) settlement`,
                undefined,
                new Date().toISOString()
            );
        }
    }

    const result = await db.runAsync(
        `INSERT INTO local_split_settlements (
            group_id, payer_member_id, payee_member_id, amount, method, notes, linked_transaction_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [groupId, payerMemberId, payeeMemberId, amount, method, notes?.trim() || null, linkedTxId]
    );

    await db.runAsync(`UPDATE local_split_groups SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [groupId]);
    return result.lastInsertRowId;
};

export const getLocalGroupSettlements = async (groupId: number): Promise<LocalSplitSettlement[]> => {
    const db = await openDatabase();
    return await db.getAllAsync<any>(
        `SELECT s.*, payer.name as payer_name, payee.name as payee_name
         FROM local_split_settlements s
         LEFT JOIN local_split_members payer ON s.payer_member_id = payer.id
         LEFT JOIN local_split_members payee ON s.payee_member_id = payee.id
         WHERE s.group_id = ?
         ORDER BY s.settled_at DESC, s.id DESC`,
        [groupId]
    );
};

export const deleteLocalSettlement = async (settlementId: number): Promise<void> => {
    const db = await openDatabase();
    const settlement = await db.getFirstAsync<LocalSplitSettlement>(
        `SELECT * FROM local_split_settlements WHERE id = ?`,
        [settlementId]
    );
    if (settlement?.linked_transaction_id) {
        try {
            await deleteTransaction(settlement.linked_transaction_id);
        } catch (e) {
            console.warn('Failed to clean up linked transaction for settlement:', e);
        }
    }
    await db.runAsync(`DELETE FROM local_split_settlements WHERE id = ?`, [settlementId]);
};

// ─── Calculation & Debt Simplification Algorithm ─────────────────

export interface GroupBalanceCalculationResult {
    totalGroupSpent: number;
    yourBalance: number; // positive = friends owe you, negative = you owe friends
    memberBalances: LocalMemberBalance[];
    simplifiedDebts: LocalSimplifiedDebt[];
    isClosed?: boolean;
    finalShare?: number;
    closedAt?: string | null;
    linkedExpenseIds?: number[];
    linkedSettlementOutflow?: number;
    linkedSettlementInflow?: number;
}

interface GroupExpenseCalcRow {
    id?: number;
    group_id?: number;
    paid_by_member_id: number;
    amount: number;
    linked_transaction_id?: number | null;
}

interface GroupSplitCalcRow {
    group_id?: number;
    member_id: number;
    owed_amount: number;
}

interface GroupSettlementCalcRow {
    group_id?: number;
    payer_member_id: number;
    payee_member_id: number;
    amount: number;
    linked_transaction_id?: number | null;
}

const computeGroupBalancesFromRows = (
    members: LocalSplitMember[],
    groupMeta: { is_closed?: number; closed_at?: string | null; final_imported_share?: number } | null | undefined,
    expenseRows: GroupExpenseCalcRow[],
    splitRows: GroupSplitCalcRow[],
    settlements: GroupSettlementCalcRow[],
    ignoreClosed: boolean = false,
    extraLinksMap: ExtraTxLinksMap = {}
): GroupBalanceCalculationResult => {
    if (!members.length) {
        return { totalGroupSpent: 0, yourBalance: 0, memberBalances: [], simplifiedDebts: [] };
    }

    const isClosed = groupMeta?.is_closed === 1;

    // Initialize minor-unit balance tracking map to avoid float precision drift
    const balanceMap = new Map<number, {
        member: LocalSplitMember;
        paidExpensesMinor: number;
        owedExpensesMinor: number;
        paidSettlementsMinor: number;
        receivedSettlementsMinor: number;
    }>();

    for (const m of members) {
        balanceMap.set(m.id, {
            member: m,
            paidExpensesMinor: 0,
            owedExpensesMinor: 0,
            paidSettlementsMinor: 0,
            receivedSettlementsMinor: 0,
        });
    }

    let totalGroupSpentMinor = 0;
    const linkedExpenseIds: number[] = [];
    for (const r of expenseRows) {
        const amtMinor = toMinorUnits(r.amount);
        const item = balanceMap.get(r.paid_by_member_id);
        if (item) {
            item.paidExpensesMinor += amtMinor;
        }
        if (r.linked_transaction_id && r.linked_transaction_id > 0) {
            linkedExpenseIds.push(r.linked_transaction_id);
        }
        if (r.id && Array.isArray(extraLinksMap[String(r.id)])) {
            for (const extraTxId of extraLinksMap[String(r.id)]) {
                if (typeof extraTxId === 'number' && extraTxId > 0) {
                    linkedExpenseIds.push(extraTxId);
                }
            }
        }
        totalGroupSpentMinor += amtMinor;
    }

    for (const r of splitRows) {
        const item = balanceMap.get(r.member_id);
        if (item) {
            item.owedExpensesMinor += toMinorUnits(r.owed_amount);
        }
    }

    let linkedSettlementOutflowMinor = 0;
    let linkedSettlementInflowMinor = 0;
    for (const s of settlements) {
        const settlementMinor = toMinorUnits(s.amount);
        const payer = balanceMap.get(s.payer_member_id);
        if (payer) {
            payer.paidSettlementsMinor += settlementMinor;
            if (payer.member.is_you === 1 && s.linked_transaction_id && s.linked_transaction_id > 0) {
                linkedSettlementOutflowMinor += settlementMinor;
            }
        }

        const payee = balanceMap.get(s.payee_member_id);
        if (payee) {
            payee.receivedSettlementsMinor += settlementMinor;
            if (payee.member.is_you === 1 && s.linked_transaction_id && s.linked_transaction_id > 0) {
                linkedSettlementInflowMinor += settlementMinor;
            }
        }
    }

    const memberBalances: LocalMemberBalance[] = [];
    const memberNetMinorMap = new Map<number, number>();
    let yourBalanceMinor = 0;

    for (const [id, data] of balanceMap.entries()) {
        const totalPaidMinor = data.paidExpensesMinor + data.paidSettlementsMinor;
        const totalOwedMinor = data.owedExpensesMinor + data.receivedSettlementsMinor;
        const netMinor = totalPaidMinor - totalOwedMinor;
        const isYou = data.member.is_you === 1;

        if (isYou) {
            yourBalanceMinor = netMinor;
        }

        memberNetMinorMap.set(id, netMinor);
        memberBalances.push({
            memberId: id,
            name: data.member.name,
            isYou,
            totalPaid: fromMinorUnits(totalPaidMinor),
            totalOwed: fromMinorUnits(totalOwedMinor),
            netBalance: fromMinorUnits(netMinor),
            upiId: data.member.upi_id,
            avatarColor: data.member.avatar_color,
        });
    }

    if (isClosed && !ignoreClosed) {
        return {
            totalGroupSpent: fromMinorUnits(totalGroupSpentMinor),
            yourBalance: 0,
            memberBalances,
            simplifiedDebts: [],
            isClosed: true,
            finalShare: groupMeta?.final_imported_share || 0,
            closedAt: groupMeta?.closed_at || null,
        };
    }

    const debtors: { member: LocalSplitMember; minor: number }[] = [];
    const creditors: { member: LocalSplitMember; minor: number }[] = [];

    for (const [memberId, netMinor] of memberNetMinorMap.entries()) {
        const memberObj = balanceMap.get(memberId)!.member;
        if (netMinor <= -1) {
            debtors.push({ member: memberObj, minor: Math.abs(netMinor) });
        } else if (netMinor >= 1) {
            creditors.push({ member: memberObj, minor: netMinor });
        }
    }

    debtors.sort((a, b) => b.minor - a.minor);
    creditors.sort((a, b) => b.minor - a.minor);

    const simplifiedDebts: LocalSimplifiedDebt[] = [];
    let dIdx = 0;
    let cIdx = 0;

    while (dIdx < debtors.length && cIdx < creditors.length) {
        const debtor = debtors[dIdx];
        const creditor = creditors[cIdx];
        const transferMinor = Math.min(debtor.minor, creditor.minor);

        if (transferMinor >= 1) {
            simplifiedDebts.push({
                fromMemberId: debtor.member.id,
                fromMemberName: debtor.member.name,
                fromIsYou: debtor.member.is_you === 1,
                toMemberId: creditor.member.id,
                toMemberName: creditor.member.name,
                toIsYou: creditor.member.is_you === 1,
                toUpiId: creditor.member.upi_id,
                amount: fromMinorUnits(transferMinor),
            });
        }

        debtor.minor -= transferMinor;
        creditor.minor -= transferMinor;

        if (debtor.minor < 1) dIdx++;
        if (creditor.minor < 1) cIdx++;
    }

    return {
        totalGroupSpent: fromMinorUnits(totalGroupSpentMinor),
        yourBalance: fromMinorUnits(yourBalanceMinor),
        memberBalances,
        simplifiedDebts,
        isClosed: false,
        linkedExpenseIds,
        linkedSettlementOutflow: fromMinorUnits(linkedSettlementOutflowMinor),
        linkedSettlementInflow: fromMinorUnits(linkedSettlementInflowMinor),
    };
};

export const calculateLocalGroupBalances = async (
    groupId: number,
    ignoreClosed: boolean = false
): Promise<GroupBalanceCalculationResult> => {
    const db = await openDatabase();

    const members = await db.getAllAsync<LocalSplitMember>(
        `SELECT * FROM local_split_members WHERE group_id = ?`,
        [groupId]
    );

    if (!members.length) {
        return { totalGroupSpent: 0, yourBalance: 0, memberBalances: [], simplifiedDebts: [] };
    }

    const groupMeta = await db.getFirstAsync<LocalSplitGroup>(
        `SELECT is_closed, closed_at, final_imported_share FROM local_split_groups WHERE id = ?`,
        [groupId]
    );

    const expenseRows = await db.getAllAsync<GroupExpenseCalcRow>(
        `SELECT id, paid_by_member_id, amount, linked_transaction_id
         FROM local_split_expenses
         WHERE group_id = ?`,
        [groupId]
    );
    const extraLinksMap = await readExtraTxLinksMap();

    const splitRows = await db.getAllAsync<GroupSplitCalcRow>(
        `SELECT s.member_id, s.owed_amount
         FROM local_split_expense_splits s
         INNER JOIN local_split_expenses e ON s.expense_id = e.id
         WHERE e.group_id = ?`,
        [groupId]
    );

    const settlements = await db.getAllAsync<GroupSettlementCalcRow>(
        `SELECT payer_member_id, payee_member_id, amount, linked_transaction_id
         FROM local_split_settlements
         WHERE group_id = ?`,
        [groupId]
    );

    return computeGroupBalancesFromRows(
        members,
        groupMeta,
        expenseRows,
        splitRows,
        settlements,
        ignoreClosed,
        extraLinksMap
    );
};

interface LocalGroupsOverviewData {
    groups: LocalSplitGroup[];
    debts: AggregatedLocalDebtItem[];
    totalOwe: number;
    totalOwed: number;
}

const pushToGroupMap = <T extends { group_id?: number }>(map: Map<number, T[]>, row: T) => {
    const gid = row.group_id;
    if (gid === undefined || gid === null) return;
    let bucket = map.get(gid);
    if (!bucket) {
        bucket = [];
        map.set(gid, bucket);
    }
    bucket.push(row);
};

const computeAllLocalGroupsOverview = async (): Promise<LocalGroupsOverviewData> => {
    const db = await openDatabase();
    const rawGroups = await db.getAllAsync<LocalSplitGroup>(
        `SELECT * FROM local_split_groups WHERE is_archived = 0 ORDER BY updated_at DESC, id DESC`
    );

    if (rawGroups.length === 0) {
        return { groups: [], debts: [], totalOwe: 0, totalOwed: 0 };
    }

    const groupIds = rawGroups.map((g) => g.id);
    const placeholders = groupIds.map(() => '?').join(',');

    const [allMembers, allExpenses, allSplits, allSettlements, extraLinksMap] = await Promise.all([
        db.getAllAsync<LocalSplitMember>(
            `SELECT * FROM local_split_members WHERE group_id IN (${placeholders})`,
            groupIds
        ),
        db.getAllAsync<GroupExpenseCalcRow>(
            `SELECT id, group_id, paid_by_member_id, amount, linked_transaction_id
             FROM local_split_expenses WHERE group_id IN (${placeholders})`,
            groupIds
        ),
        db.getAllAsync<GroupSplitCalcRow>(
            `SELECT e.group_id as group_id, s.member_id, s.owed_amount
             FROM local_split_expense_splits s
             INNER JOIN local_split_expenses e ON s.expense_id = e.id
             WHERE e.group_id IN (${placeholders})`,
            groupIds
        ),
        db.getAllAsync<GroupSettlementCalcRow>(
            `SELECT group_id, payer_member_id, payee_member_id, amount, linked_transaction_id
             FROM local_split_settlements WHERE group_id IN (${placeholders})`,
            groupIds
        ),
        readExtraTxLinksMap(),
    ]);

    const membersByGroup = new Map<number, LocalSplitMember[]>();
    const expensesByGroup = new Map<number, GroupExpenseCalcRow[]>();
    const splitsByGroup = new Map<number, GroupSplitCalcRow[]>();
    const settlementsByGroup = new Map<number, GroupSettlementCalcRow[]>();

    for (const m of allMembers) pushToGroupMap(membersByGroup, m);
    for (const e of allExpenses) pushToGroupMap(expensesByGroup, e);
    for (const sp of allSplits) pushToGroupMap(splitsByGroup, sp);
    for (const st of allSettlements) pushToGroupMap(settlementsByGroup, st);

    const groups: LocalSplitGroup[] = [];
    const debts: AggregatedLocalDebtItem[] = [];
    let totalOwe = 0;
    let totalOwed = 0;

    for (const g of rawGroups) {
        const members = membersByGroup.get(g.id) || [];
        const expenses = expensesByGroup.get(g.id) || [];
        const splits = splitsByGroup.get(g.id) || [];
        const settlements = settlementsByGroup.get(g.id) || [];

        const calc = computeGroupBalancesFromRows(members, g, expenses, splits, settlements, false, extraLinksMap);
        const isClosed = g.is_closed === 1;

        const enrichedGroup: LocalSplitGroup = {
            ...g,
            member_count: members.length,
            total_spent: calc.totalGroupSpent,
            your_net_balance: isClosed ? 0 : calc.yourBalance,
        };
        groups.push(enrichedGroup);

        if (!isClosed) {
            for (const d of calc.simplifiedDebts) {
                if (d.fromIsYou && !d.toIsYou) {
                    debts.push({
                        groupId: g.id,
                        groupName: g.name,
                        groupEmoji: g.emoji || '👥',
                        otherMemberId: d.toMemberId,
                        otherMemberName: d.toMemberName,
                        otherUpiId: d.toUpiId || null,
                        amount: d.amount,
                        direction: 'YOU_OWE',
                        debt: d,
                        group: enrichedGroup,
                    });
                    totalOwe += d.amount;
                } else if (d.toIsYou && !d.fromIsYou) {
                    debts.push({
                        groupId: g.id,
                        groupName: g.name,
                        groupEmoji: g.emoji || '👥',
                        otherMemberId: d.fromMemberId,
                        otherMemberName: d.fromMemberName,
                        otherUpiId: d.toUpiId || null,
                        amount: d.amount,
                        direction: 'OWED_TO_YOU',
                        debt: d,
                        group: enrichedGroup,
                    });
                    totalOwed += d.amount;
                }
            }
        }
    }

    return {
        groups,
        debts,
        totalOwe: Math.round(totalOwe * 100) / 100,
        totalOwed: Math.round(totalOwed * 100) / 100,
    };
};

export const getLocalSplitDashboardData = async (): Promise<LocalGroupsOverviewData> => {
    return computeAllLocalGroupsOverview();
};

// ─── Group Finalization & CleverCash Integration ──────────────────

/**
 * Calculates the total expense amount that "You" personally consumed across all group expenses.
 */
export const getLocalGroupYourShare = async (groupId: number): Promise<number> => {
    const db = await openDatabase();
    const row = await db.getFirstAsync<{ total_share: number | null }>(
        `SELECT SUM(s.owed_amount) as total_share
         FROM local_split_expense_splits s
         INNER JOIN local_split_expenses e ON s.expense_id = e.id
         INNER JOIN local_split_members m ON s.member_id = m.id
         WHERE e.group_id = ? AND m.is_you = 1`,
        [groupId]
    );
    return Math.round((row?.total_share || 0) * 100) / 100;
};

/**
 * Breakdown of your consumed share: total consumed, already linked to personal transactions, and remaining unimported.
 */
export const getLocalGroupUnimportedYourShare = async (groupId: number): Promise<{
    totalShare: number;
    alreadyImportedShare: number;
    unimportedShare: number;
}> => {
    const db = await openDatabase();
    const totalRow = await db.getFirstAsync<{ total_share: number | null }>(
        `SELECT SUM(s.owed_amount) as total_share
         FROM local_split_expense_splits s
         INNER JOIN local_split_expenses e ON s.expense_id = e.id
         INNER JOIN local_split_members m ON s.member_id = m.id
         WHERE e.group_id = ? AND m.is_you = 1`,
        [groupId]
    );
    const importedRow = await db.getFirstAsync<{ imported_share: number | null }>(
        `SELECT SUM(s.owed_amount) as imported_share
         FROM local_split_expense_splits s
         INNER JOIN local_split_expenses e ON s.expense_id = e.id
         INNER JOIN local_split_members m ON s.member_id = m.id
         WHERE e.group_id = ?
           AND m.is_you = 1
           AND e.linked_transaction_id IS NOT NULL
           AND e.linked_transaction_id > 0
           AND EXISTS (
               SELECT 1 FROM transactions t
               WHERE t.id = e.linked_transaction_id
                 AND COALESCE(t.affects_balance, 1) != 0
           )`,
        [groupId]
    );

    const totalShare = Math.round((totalRow?.total_share || 0) * 100) / 100;
    const alreadyImportedShare = Math.round((importedRow?.imported_share || 0) * 100) / 100;
    const unimportedShare = Math.max(0, Math.round((totalShare - alreadyImportedShare) * 100) / 100);

    return {
        totalShare,
        alreadyImportedShare,
        unimportedShare,
    };
};

export interface CloseGroupOptions {
    groupId: number;
    recordExpense: boolean;
    accountId?: number;
    accountName?: string;
    /** Optional multi-account split allocation summing to the net bank outflow (or inflow). */
    accountAllocations?: AccountAllocation[];
    categoryId?: number;
    importUnsettledIous: boolean;
    /** Optional explicit memberId -> existing CleverCash IOU account ID map. */
    iouAccountIdByMemberId?: Record<number, number | null>;
}

export interface CloseGroupResultBreakdown {
    bankExpenseAmount: number;
    lentBankAmount: number;
    reimbursementAdjustment: number;
    netBankDeducted: number;
}

export interface CloseGroupResult {
    groupId: number;
    finalShare: number;
    expenseTxId?: number | null;
    importedIousCount: number;
    iouDetails: { personName: string; amount: number; direction: 'THEY_OWE_YOU' | 'YOU_OWE_THEM' }[];
    breakdown?: CloseGroupResultBreakdown;
    accountName?: string | null;
}

export const getGroupAlreadyLinkedExpenseOutflow = async (
    linkedExpenseIds: readonly number[],
    fallbackAlreadyImportedShare: number
): Promise<number> => {
    if (!linkedExpenseIds.length) {
        return fallbackAlreadyImportedShare;
    }
    const db = await openDatabase();
    const placeholders = linkedExpenseIds.map(() => '?').join(',');
    const row = await db.getFirstAsync<{ total_outflow: number | null }>(
        `SELECT COALESCE(SUM(amount), 0) as total_outflow
         FROM transactions
         WHERE id IN (${placeholders})
           AND COALESCE(affects_balance, 1) != 0`,
        [...linkedExpenseIds]
    );
    if (row && typeof row.total_outflow === 'number') {
        return roundMoney(row.total_outflow);
    }
    return fallbackAlreadyImportedShare;
};

/**
 * Finalizes and closes a CleverSplit group:
 * 1. Computes your consumed share + unpaid peer IOU loans + reimbursement reconciliation so personal
 *    bank/cash balances reflect exact net cash paid out when `recordExpense` is enabled.
 *    Note: When `recordExpense` is false, personal bank/cash accounts remain completely untouched.
 * 2. Imports any remaining unsettled debts involving "You" into CleverCash IOU Accounts (if selected).
 * 3. Permanently locks the group (is_closed = 1), setting active balance to 0 and preventing duplicate imports or recurrent IOUs.
 */
export const closeLocalGroupAndExportToApp = async (
    options: CloseGroupOptions
): Promise<CloseGroupResult> => {
    const {
        groupId,
        recordExpense,
        accountId,
        accountName,
        accountAllocations,
        categoryId,
        importUnsettledIous,
        iouAccountIdByMemberId,
    } = options;
    const db = await openDatabase();

    const group = await db.getFirstAsync<LocalSplitGroup>(
        `SELECT * FROM local_split_groups WHERE id = ?`,
        [groupId]
    );
    if (!group) {
        throw new Error('Group not found.');
    }
    if (group.is_closed === 1) {
        throw new Error('This group is already settled and closed in CleverCash.');
    }

    // 1. Calculate unimported fair share (excludes expenses already linked/imported to personal finances)
    const { totalShare, alreadyImportedShare, unimportedShare } = await getLocalGroupUnimportedYourShare(groupId);

    // 2. Calculate simplified unsettled debts right before closing (ignoreClosed = true)
    const {
        simplifiedDebts,
        yourBalance,
        linkedExpenseIds = [],
        linkedSettlementOutflow = 0,
        linkedSettlementInflow = 0,
    } = await calculateLocalGroupBalances(groupId, true);

    const debtsYouOwe = simplifiedDebts.filter(d => d.fromIsYou && !d.toIsYou && d.amount > 0.01);
    const totalYouOwe = roundMoney(debtsYouOwe.reduce((sum, d) => sum + d.amount, 0));
    const debtsTheyOwe = simplifiedDebts.filter(d => d.toIsYou && !d.fromIsYou && d.amount > 0.01);
    const totalTheyOwe = roundMoney(debtsTheyOwe.reduce((sum, d) => sum + d.amount, 0));

    const alreadyLinkedExpenseOutflow = linkedExpenseIds.length > 0
        ? await getGroupAlreadyLinkedExpenseOutflow(linkedExpenseIds, alreadyImportedShare)
        : alreadyImportedShare;

    const hasExplicitAllocs = Boolean(accountAllocations && accountAllocations.length > 0);
    const canExportBank = Boolean(recordExpense && (accountId || hasExplicitAllocs));

    const plan = computeCloseGroupAccountPlan({
        recordExpense: canExportBank,
        importUnsettledIous,
        totalShare,
        alreadyImportedShare,
        unimportedShare,
        yourBalance,
        totalYouOwe,
        totalTheyOwe,
        alreadyLinkedExpenseOutflow,
        linkedSettlementOutflow,
        linkedSettlementInflow,
    });

    const targetBankMovement = Math.abs(plan.totalNetBankDeduction);
    const fundingPool = canExportBank
        ? normalizeAllocations(targetBankMovement, accountAllocations, accountId)
        : [];
    const primaryAccountId = fundingPool[0]?.accountId ?? accountId ?? null;

    if (canExportBank && hasExplicitAllocs && targetBankMovement > 0.005) {
        const allocSum = roundMoney(fundingPool.reduce((sum, a) => sum + a.amount, 0));
        if (Math.abs(allocSum - targetBankMovement) > 0.01) {
            throw new Error(
                `Allocated account amounts (${allocSum.toFixed(2)}) must equal ${targetBankMovement.toFixed(2)}.`
            );
        }
    }

    let expenseTxId: number | null = null;
    let firstBankSyncTxId: number | null = null;
    let chosenAccName = accountName || null;
    const accNameById = new Map<number, string>();

    if (canExportBank && fundingPool.length > 0) {
        if (fundingPool.length === 1 && accountName) {
            accNameById.set(fundingPool[0].accountId, accountName);
            chosenAccName = accountName;
        } else {
            for (const alloc of fundingPool) {
                const acc = await db.getFirstAsync<{ name: string }>(
                    `SELECT name FROM accounts WHERE id = ?`,
                    [alloc.accountId]
                );
                if (acc?.name) accNameById.set(alloc.accountId, acc.name);
            }
            if (fundingPool.length > 1) {
                const joined = fundingPool
                    .map((a) => accNameById.get(a.accountId))
                    .filter((n): n is string => Boolean(n))
                    .join(', ');
                if (joined) chosenAccName = joined;
            } else if (!chosenAccName) {
                chosenAccName = accNameById.get(fundingPool[0].accountId) || 'Account';
            }
        }
    }

    // Build ordered outflow slice map when net movement is an outflow
    const isOutflowPool = plan.totalNetBankDeduction >= 0;
    const plannedDebtBudgets = new Map<number, number>();
    let budgetCursor = plan.iouBankTransferBudget;
    if (importUnsettledIous) {
        for (const debt of simplifiedDebts) {
            if (debt.toIsYou && !debt.fromIsYou && debt.amount > 0.01) {
                if (canExportBank && fundingPool.length > 0 && budgetCursor >= debt.amount - 0.005) {
                    plannedDebtBudgets.set(debt.fromMemberId, debt.amount);
                    budgetCursor = Math.max(0, roundMoney(budgetCursor - debt.amount));
                }
            }
        }
    }

    const outflowSlices: { key: string; amount: number }[] = [];
    if (isOutflowPool && canExportBank && fundingPool.length > 0) {
        if (plan.bankExpenseAmount > 0) {
            outflowSlices.push({ key: 'expense', amount: plan.bankExpenseAmount });
        }
        for (const [memberId, amt] of plannedDebtBudgets.entries()) {
            outflowSlices.push({ key: `iou:${memberId}`, amount: amt });
        }
        const plannedAdj = roundMoney(
            plan.totalNetBankDeduction -
            plan.bankExpenseAmount -
            Array.from(plannedDebtBudgets.values()).reduce((s, v) => s + v, 0)
        );
        if (plannedAdj > 0.005) {
            outflowSlices.push({ key: 'adjustment', amount: plannedAdj });
        }
    }
    const allocatedOutflows =
        isOutflowPool && fundingPool.length > 0
            ? allocateSlicesAcrossAccounts(outflowSlices, fundingPool)
            : new Map<string, AccountAllocation[]>();

    // 3. Record personal expense(s) for your fair share if positive
    if (canExportBank && primaryAccountId && plan.bankExpenseAmount > 0) {
        const expSlices = isOutflowPool
            ? (allocatedOutflows.get('expense') || [{ accountId: primaryAccountId, amount: plan.bankExpenseAmount }])
            : [{ accountId: primaryAccountId, amount: plan.bankExpenseAmount }];
        for (const slice of expSlices) {
            const labelSuffix =
                expSlices.length > 1 && accNameById.get(slice.accountId)
                    ? ` (${accNameById.get(slice.accountId)})`
                    : '';
            const txId = await addTransaction(
                slice.amount,
                'EXPENSE',
                slice.accountId,
                `CleverSplit: ${group.name}${labelSuffix}`,
                categoryId || undefined,
                `Consolidated personal share from ${group.name}`,
                undefined,
                new Date().toISOString()
            );
            if (!expenseTxId) expenseTxId = txId;
        }
    }

    // 4. Import unsettled peer balances involving You into CleverCash IOU accounts
    //    When `THEY_OWE_YOU` is synced and `recordExpense` is active, fund the loan from the allocated account(s)
    //    unless already covered by an individual Full Bill expense import!
    const iouDetails: { personName: string; amount: number; direction: 'THEY_OWE_YOU' | 'YOU_OWE_THEM' }[] = [];
    let actualLentFromBank = 0;

    if (importUnsettledIous) {
        const savedMemberLinks = await getLocalMemberIouLinks();
        const resolveTargetIouId = (memberId: number): number | null => {
            if (
                iouAccountIdByMemberId &&
                Object.prototype.hasOwnProperty.call(iouAccountIdByMemberId, memberId)
            ) {
                return iouAccountIdByMemberId[memberId] ?? null;
            }
            return savedMemberLinks[memberId] ?? null;
        };

        for (const debt of simplifiedDebts) {
            if (debt.toIsYou && !debt.fromIsYou && debt.amount > 0.01) {
                const budgetedAmt = plannedDebtBudgets.get(debt.fromMemberId);
                const targetIouId = resolveTargetIouId(debt.fromMemberId);
                let syncRes;
                if (canExportBank && fundingPool.length > 0 && budgetedAmt) {
                    actualLentFromBank = roundMoney(actualLentFromBank + debt.amount);
                    const debtAllocs = isOutflowPool
                        ? (allocatedOutflows.get(`iou:${debt.fromMemberId}`) || [])
                        : (primaryAccountId ? [{ accountId: primaryAccountId, amount: debt.amount }] : []);
                    if (debtAllocs.length > 1) {
                        syncRes = await syncGroupBalanceToLocalIou(
                            debt.fromMemberName,
                            debt.amount,
                            'THEY_OWE_YOU',
                            group.name,
                            null,
                            debtAllocs,
                            targetIouId
                        );
                    } else {
                        syncRes = targetIouId
                            ? await syncGroupBalanceToLocalIou(
                                debt.fromMemberName,
                                debt.amount,
                                'THEY_OWE_YOU',
                                group.name,
                                debtAllocs[0]?.accountId ?? primaryAccountId ?? undefined,
                                null,
                                targetIouId
                            )
                            : await syncGroupBalanceToLocalIou(
                                debt.fromMemberName,
                                debt.amount,
                                'THEY_OWE_YOU',
                                group.name,
                                debtAllocs[0]?.accountId ?? primaryAccountId ?? undefined
                            );
                    }
                    if (!firstBankSyncTxId && syncRes?.transactionId) {
                        firstBankSyncTxId = syncRes.transactionId;
                    }
                } else {
                    syncRes = targetIouId
                        ? await syncGroupBalanceToLocalIou(
                            debt.fromMemberName,
                            debt.amount,
                            'THEY_OWE_YOU',
                            group.name,
                            undefined,
                            null,
                            targetIouId
                        )
                        : await syncGroupBalanceToLocalIou(
                            debt.fromMemberName,
                            debt.amount,
                            'THEY_OWE_YOU',
                            group.name,
                            undefined
                        );
                }
                if (syncRes?.accountId) {
                    await setLocalMemberIouLink(debt.fromMemberId, syncRes.accountId);
                }
                iouDetails.push({
                    personName: syncRes?.accountName || debt.fromMemberName,
                    amount: debt.amount,
                    direction: 'THEY_OWE_YOU',
                });
            } else if (debt.fromIsYou && !debt.toIsYou && debt.amount > 0.01) {
                const targetIouId = resolveTargetIouId(debt.toMemberId);
                const syncRes = targetIouId
                    ? await syncGroupBalanceToLocalIou(
                        debt.toMemberName,
                        debt.amount,
                        'YOU_OWE_THEM',
                        group.name,
                        undefined,
                        null,
                        targetIouId
                    )
                    : await syncGroupBalanceToLocalIou(
                        debt.toMemberName,
                        debt.amount,
                        'YOU_OWE_THEM',
                        group.name
                    );
                if (syncRes?.accountId) {
                    await setLocalMemberIouLink(debt.toMemberId, syncRes.accountId);
                }
                iouDetails.push({
                    personName: syncRes?.accountName || debt.toMemberName,
                    amount: debt.amount,
                    direction: 'YOU_OWE_THEM',
                });
            }
        }
    }

    // 5. Reconcile any unrecorded bill principal (e.g. mid-way settlements linked directly into bank
    //    before the group bill was deducted, or unlinked reimbursements after a Full Bill import)
    let actualAdjustment = 0;
    if (canExportBank && primaryAccountId) {
        const expectedBankNetDelta = plan.totalNetBankDeduction;
        const appliedSoFar = roundMoney(plan.bankExpenseAmount + actualLentFromBank);
        const remainingAdjustment = roundMoney(expectedBankNetDelta - appliedSoFar);

        if (remainingAdjustment > 0.005) {
            const adjSlices =
                isOutflowPool && (allocatedOutflows.get('adjustment')?.length ?? 0) > 0
                    ? allocatedOutflows.get('adjustment')!
                    : [{ accountId: primaryAccountId, amount: remainingAdjustment }];
            for (const slice of adjSlices) {
                const labelSuffix =
                    adjSlices.length > 1 && accNameById.get(slice.accountId)
                        ? ` - ${accNameById.get(slice.accountId)}`
                        : '';
                const adjId = await addTransaction(
                    slice.amount,
                    'EXPENSE',
                    slice.accountId,
                    `CleverSplit: ${group.name} (Group Bill Paid${labelSuffix})`,
                    categoryId || undefined,
                    `Bill paid for reimbursed friends in ${group.name}`,
                    undefined,
                    new Date().toISOString()
                );
                if (!expenseTxId) expenseTxId = adjId;
            }
            actualAdjustment = remainingAdjustment;
        } else if (remainingAdjustment < -0.005) {
            const creditAmt = Math.abs(remainingAdjustment);
            const creditSlices =
                !isOutflowPool && fundingPool.length > 0 && Math.abs(creditAmt - targetBankMovement) <= 0.01
                    ? fundingPool
                    : [{ accountId: primaryAccountId, amount: creditAmt }];
            for (const slice of creditSlices) {
                const labelSuffix =
                    creditSlices.length > 1 && accNameById.get(slice.accountId)
                        ? ` - ${accNameById.get(slice.accountId)}`
                        : '';
                const adjId = await addTransaction(
                    slice.amount,
                    'INCOME',
                    slice.accountId,
                    `CleverSplit: ${group.name} (Reimbursements${labelSuffix})`,
                    categoryId || undefined,
                    `Friend repayments received in ${group.name}`,
                    undefined,
                    new Date().toISOString()
                );
                if (!expenseTxId) expenseTxId = adjId;
            }
            actualAdjustment = remainingAdjustment;
        }
    }

    const netBankDeducted = canExportBank && primaryAccountId
        ? roundMoney(plan.bankExpenseAmount + actualLentFromBank + actualAdjustment)
        : 0;
    const recordedTxId = canExportBank && primaryAccountId ? (expenseTxId ?? firstBankSyncTxId) : null;
    const recordedShare = recordedTxId ? netBankDeducted : 0;
    const recordedAccountName = recordedTxId ? chosenAccName : null;

    // 6. Mark group as permanently closed, locking changes and setting active balance to 0
    await db.runAsync(
        `UPDATE local_split_groups
         SET is_closed = 1,
             closed_at = CURRENT_TIMESTAMP,
             final_imported_tx_id = ?,
             final_imported_share = ?,
             final_imported_account_name = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [recordedTxId, recordedShare, recordedAccountName, groupId]
    );

    const result: CloseGroupResult = {
        groupId,
        finalShare: recordedShare,
        expenseTxId: recordedTxId,
        importedIousCount: iouDetails.length,
        iouDetails,
        ...(recordedTxId !== null ? { accountName: recordedAccountName } : {}),
    };
    if (recordedTxId !== null) {
        result.breakdown = {
            bankExpenseAmount: canExportBank ? plan.bankExpenseAmount : 0,
            lentBankAmount: actualLentFromBank,
            reimbursementAdjustment: actualAdjustment,
            netBankDeducted,
        };
    }
    return result;
};

// ─── UPI & Sharing Helpers ────────────────────────────────────────

/**
 * Generates an NPCI-compliant UPI URI for QR codes or deep-linking.
 * Sanitizes colons, parentheses, and emojis that break PayZapp & bank parsers.
 */
export const buildUpiQrString = (
    upiId: string,
    amount: number,
    payeeName: string = 'CleverSplit',
    note: string = 'Group Settlement'
): string => {
    const cleanUpi = (upiId || '').replace(/\s+/g, '');
    const rawPn = (payeeName || 'CleverSplit').trim().replace(/[^a-zA-Z0-9 .\-_]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'CleverSplit';
    const rawTn = (note || 'Group Settlement').trim().replace(/[^a-zA-Z0-9 .\-_]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Group Settlement';
    const cleanPn = encodeURIComponent(rawPn);
    const cleanAm = typeof amount === 'number' && !isNaN(amount) && amount > 0 ? amount.toFixed(2) : '';
    const cleanTn = encodeURIComponent(rawTn);

    return `upi://pay?pa=${cleanUpi}&pn=${cleanPn}${cleanAm ? `&am=${cleanAm}` : ''}&cu=INR&tn=${cleanTn}`;
};

/**
 * Generates a clean, friendly WhatsApp / text summary for friends.
 */
export const formatWhatsAppSettlementSummary = (
    groupName: string,
    currencySymbol: string,
    totalSpent: number,
    debts: LocalSimplifiedDebt[],
    userUpiId?: string | null
): string => {
    let msg = `💰 *${groupName} — CleverSplit Summary*\n`;
    msg += `Total Group Spend: ${currencySymbol}${totalSpent.toLocaleString('en-IN')}\n\n`;

    if (!debts.length) {
        msg += `✅ *All settled up!* Nobody owes anything. 🎉\n`;
    } else {
        msg += `📋 *Who Pays Whom:*\n`;
        for (const d of debts) {
            msg += `• *${d.fromMemberName}* pays *${d.toMemberName}*: ${currencySymbol}${d.amount.toLocaleString('en-IN')}\n`;
        }
    }

    if (userUpiId) {
        msg += `\n💳 *Settle via UPI to Organizer:* \`${userUpiId}\`\n`;
    }

    msg += `\n_Managed with CleverCash CleverSplit_ ✨`;
    return msg;
};


// ─── Aggregated Debt Breakdown Across All Local Groups ────────────

export interface AggregatedLocalDebtItem {
    groupId: number;
    groupName: string;
    groupEmoji: string;
    otherMemberId: number;
    otherMemberName: string;
    otherUpiId?: string | null;
    amount: number;
    direction: 'YOU_OWE' | 'OWED_TO_YOU';
    debt: LocalSimplifiedDebt;
    group: LocalSplitGroup;
}

export const getAllLocalAggregatedDebts = async (): Promise<{
    debts: AggregatedLocalDebtItem[];
    totalOwe: number;
    totalOwed: number;
}> => {
    const { debts, totalOwe, totalOwed } = await computeAllLocalGroupsOverview();
    return { debts, totalOwe, totalOwed };
};

/**
 * Generates a clean WhatsApp breakdown for an individual expense.
 * Lists only the expense amount, payer, and member shares.
 */
export const formatWhatsAppExpenseShare = (
    groupName: string,
    title: string,
    amount: number,
    paidByName: string,
    currencySymbol: string,
    splits: { name: string; amount: number; isPaid?: boolean }[],
    category?: string
): string => {
    let msg = `*${groupName}* — Expense Logged\n\n`;
    msg += `*${title}*\n`;
    msg += `Amount: ${currencySymbol}${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
    msg += `Paid by: ${paidByName}\n`;
    if (category && category !== 'Miscellaneous') {
        msg += `Category: ${category}\n`;
    }
    msg += `\n*Shares Breakdown:*\n`;
    for (const s of splits) {
        const status = s.isPaid ? ' (Paid)' : '';
        msg += `• ${s.name}: ${currencySymbol}${s.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${status}\n`;
    }
    return msg;
};
