// src/services/LocalSplitService.ts
import { openDatabase } from '../database/db';
import { addTransaction, deleteTransaction } from '../database/services';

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
    const db = await openDatabase();
    const groups = await db.getAllAsync<LocalSplitGroup>(
        `SELECT * FROM local_split_groups WHERE is_archived = 0 ORDER BY updated_at DESC, id DESC`
    );

    // Populate total spend, member count, and user's net balance for each group
    const enriched: LocalSplitGroup[] = [];
    for (const g of groups) {
        const members = await db.getAllAsync<LocalSplitMember>(
            `SELECT * FROM local_split_members WHERE group_id = ?`,
            [g.id]
        );
        const totalRow = await db.getFirstAsync<{ total: number | null }>(
            `SELECT SUM(amount) as total FROM local_split_expenses WHERE group_id = ?`,
            [g.id]
        );

        const { yourBalance } = await calculateLocalGroupBalances(g.id);

        enriched.push({
            ...g,
            member_count: members.length,
            total_spent: totalRow?.total || 0,
            your_net_balance: yourBalance,
        });
    }

    return enriched;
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
    const { yourBalance } = await calculateLocalGroupBalances(groupId);

    return {
        ...group,
        member_count: members.length,
        total_spent: totalRow?.total || 0,
        your_net_balance: yourBalance,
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
    const linkedTxs = await db.getAllAsync<{ linked_transaction_id: number | null }>(
        `SELECT linked_transaction_id FROM local_split_expenses WHERE group_id = ? AND linked_transaction_id IS NOT NULL`,
        [groupId]
    );
    for (const item of linkedTxs) {
        if (item.linked_transaction_id) {
            try {
                await deleteTransaction(item.linked_transaction_id);
            } catch (e) {
                console.warn('Failed to clean up linked transaction on group delete:', e);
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
        linkPersonalTransaction, personalAccountId, personalLinkMode, personalCategoryId,
        categoryIcon, categoryColor,
    } = input;

    const txDate = date || new Date().toISOString();
    let linkedTxId: number | null = null;

    // 1. If user opted to record this in personal accounts
    if (linkPersonalTransaction && personalAccountId) {
        try {
            // Find "You" member in this group
            const youMember = await db.getFirstAsync<LocalSplitMember>(
                `SELECT * FROM local_split_members WHERE group_id = ? AND is_you = 1`,
                [groupId]
            );

            // Calculate how much personal money was spent
            let personalAmount = amount;
            if (personalLinkMode === 'SHARE_ONLY' && youMember) {
                const yourSplit = splits.find(s => s.memberId === youMember.id);
                personalAmount = yourSplit ? yourSplit.amount : (amount / Math.max(splits.length, 1));
            }

            if (personalAmount > 0) {
                const group = await db.getFirstAsync<LocalSplitGroup>(
                    `SELECT name FROM local_split_groups WHERE id = ?`,
                    [groupId]
                );
                const groupName = group?.name || 'CleverSplit';

                linkedTxId = await addTransaction(
                    personalAmount,
                    'EXPENSE',
                    personalAccountId,
                    title.trim(),
                    personalCategoryId || undefined,
                    `CleverSplit (${groupName}) • ${notes?.trim() || ''}`.trim(),
                    receiptUri || undefined,
                    txDate
                );
            }
        } catch (e) {
            console.warn('Failed to record personal finance transaction for CleverSplit expense:', e);
        }
    }

    // 2. Insert into local_split_expenses
    const result = await db.runAsync(
        `INSERT INTO local_split_expenses (
            group_id, title, amount, category, date, paid_by_member_id, split_type, notes, receipt_uri, linked_transaction_id, category_icon, category_color
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            groupId, title.trim(), amount, category || 'Miscellaneous', txDate,
            paidByMemberId, splitType, notes?.trim() || null, receiptUri || null, linkedTxId,
            categoryIcon || null, categoryColor || null,
        ]
    );
    const expenseId = result.lastInsertRowId;

    // 3. Insert splits
    for (const s of splits) {
        if (s.amount > 0) {
            await db.runAsync(
                `INSERT INTO local_split_expense_splits (expense_id, member_id, owed_amount) VALUES (?, ?, ?)`,
                [expenseId, s.memberId, s.amount]
            );
        }
    }

    // Update group timestamp
    await db.runAsync(`UPDATE local_split_groups SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [groupId]);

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

    const expenses: LocalSplitExpense[] = [];
    for (const r of rows) {
        const splits = await db.getAllAsync<any>(
            `SELECT s.*, m.name as member_name
             FROM local_split_expense_splits s
             LEFT JOIN local_split_members m ON s.member_id = m.id
             WHERE s.expense_id = ?`,
            [r.id]
        );
        expenses.push({
            ...r,
            splits,
        });
    }

    return expenses;
};

export const deleteLocalExpense = async (expenseId: number): Promise<void> => {
    const db = await openDatabase();
    // Check if linked to personal transaction and clean up
    const exp = await db.getFirstAsync<LocalSplitExpense>(
        `SELECT * FROM local_split_expenses WHERE id = ?`,
        [expenseId]
    );
    if (exp?.linked_transaction_id) {
        try {
            await deleteTransaction(exp.linked_transaction_id);
        } catch (e) {
            console.warn('Failed to delete linked personal transaction:', e);
        }
    }

    await db.runAsync(`DELETE FROM local_split_expense_splits WHERE expense_id = ?`, [expenseId]);
    await db.runAsync(`DELETE FROM local_split_expenses WHERE id = ?`, [expenseId]);
};

// ─── Settlement Operations ────────────────────────────────────────

export const recordLocalSettlement = async (
    groupId: number,
    payerMemberId: number,
    payeeMemberId: number,
    amount: number,
    method: 'CASH' | 'UPI' | 'OTHER' = 'CASH',
    notes?: string
): Promise<number> => {
    const db = await openDatabase();
    const result = await db.runAsync(
        `INSERT INTO local_split_settlements (
            group_id, payer_member_id, payee_member_id, amount, method, notes
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        [groupId, payerMemberId, payeeMemberId, amount, method, notes?.trim() || null]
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
    await db.runAsync(`DELETE FROM local_split_settlements WHERE id = ?`, [settlementId]);
};

// ─── Calculation & Debt Simplification Algorithm ─────────────────

export interface GroupBalanceCalculationResult {
    totalGroupSpent: number;
    yourBalance: number; // positive = friends owe you, negative = you owe friends
    memberBalances: LocalMemberBalance[];
    simplifiedDebts: LocalSimplifiedDebt[];
}

export const calculateLocalGroupBalances = async (groupId: number): Promise<GroupBalanceCalculationResult> => {
    const db = await openDatabase();

    const members = await db.getAllAsync<LocalSplitMember>(
        `SELECT * FROM local_split_members WHERE group_id = ?`,
        [groupId]
    );

    if (!members.length) {
        return { totalGroupSpent: 0, yourBalance: 0, memberBalances: [], simplifiedDebts: [] };
    }

    // Initialize balance tracking map
    const balanceMap = new Map<number, {
        member: LocalSplitMember;
        paidExpenses: number;
        owedExpenses: number;
        paidSettlements: number;
        receivedSettlements: number;
    }>();

    for (const m of members) {
        balanceMap.set(m.id, {
            member: m,
            paidExpenses: 0,
            owedExpenses: 0,
            paidSettlements: 0,
            receivedSettlements: 0,
        });
    }

    // 1. Calculate expense payments
    const expenseTotals = await db.getAllAsync<{ paid_by_member_id: number; sum_amount: number }>(
        `SELECT paid_by_member_id, SUM(amount) as sum_amount
         FROM local_split_expenses
         WHERE group_id = ?
         GROUP BY paid_by_member_id`,
        [groupId]
    );
    let totalGroupSpent = 0;
    for (const r of expenseTotals) {
        const item = balanceMap.get(r.paid_by_member_id);
        if (item) {
            item.paidExpenses += (r.sum_amount || 0);
        }
        totalGroupSpent += (r.sum_amount || 0);
    }

    // 2. Calculate expense splits owed
    const splitTotals = await db.getAllAsync<{ member_id: number; sum_owed: number }>(
        `SELECT s.member_id, SUM(s.owed_amount) as sum_owed
         FROM local_split_expense_splits s
         INNER JOIN local_split_expenses e ON s.expense_id = e.id
         WHERE e.group_id = ?
         GROUP BY s.member_id`,
        [groupId]
    );
    for (const r of splitTotals) {
        const item = balanceMap.get(r.member_id);
        if (item) {
            item.owedExpenses += (r.sum_owed || 0);
        }
    }

    // 3. Calculate settlements paid and received
    const settlements = await db.getAllAsync<{ payer_member_id: number; payee_member_id: number; amount: number }>(
        `SELECT payer_member_id, payee_member_id, amount
         FROM local_split_settlements
         WHERE group_id = ?`,
        [groupId]
    );
    for (const s of settlements) {
        const payer = balanceMap.get(s.payer_member_id);
        if (payer) payer.paidSettlements += (s.amount || 0);

        const payee = balanceMap.get(s.payee_member_id);
        if (payee) payee.receivedSettlements += (s.amount || 0);
    }

    // 4. Compute Net Balance for each member
    // netBalance = (paidExpenses + paidSettlements) - (owedExpenses + receivedSettlements)
    const memberBalances: LocalMemberBalance[] = [];
    let yourBalance = 0;

    for (const [id, data] of balanceMap.entries()) {
        const net = Math.round(((data.paidExpenses + data.paidSettlements) - (data.owedExpenses + data.receivedSettlements)) * 100) / 100;
        const isYou = data.member.is_you === 1;

        if (isYou) {
            yourBalance = net;
        }

        memberBalances.push({
            memberId: id,
            name: data.member.name,
            isYou,
            totalPaid: Math.round((data.paidExpenses + data.paidSettlements) * 100) / 100,
            totalOwed: Math.round((data.owedExpenses + data.receivedSettlements) * 100) / 100,
            netBalance: net,
            upiId: data.member.upi_id,
            avatarColor: data.member.avatar_color,
        });
    }

    // 5. Debt Simplification Algorithm
    // Separates positive balances (creditors) and negative balances (debtors) to find optimal direct transfers
    const debtors: { member: LocalSplitMember; amount: number }[] = [];
    const creditors: { member: LocalSplitMember; amount: number }[] = [];

    for (const mb of memberBalances) {
        const memberObj = balanceMap.get(mb.memberId)!.member;
        if (mb.netBalance < -0.01) {
            debtors.push({ member: memberObj, amount: Math.abs(mb.netBalance) });
        } else if (mb.netBalance > 0.01) {
            creditors.push({ member: memberObj, amount: mb.netBalance });
        }
    }

    // Sort descending by amount for greedy resolution
    debtors.sort((a, b) => b.amount - a.amount);
    creditors.sort((a, b) => b.amount - a.amount);

    const simplifiedDebts: LocalSimplifiedDebt[] = [];
    let dIdx = 0;
    let cIdx = 0;

    while (dIdx < debtors.length && cIdx < creditors.length) {
        const debtor = debtors[dIdx];
        const creditor = creditors[cIdx];
        const transferAmount = Math.min(debtor.amount, creditor.amount);

        if (transferAmount > 0.01) {
            simplifiedDebts.push({
                fromMemberId: debtor.member.id,
                fromMemberName: debtor.member.name,
                fromIsYou: debtor.member.is_you === 1,
                toMemberId: creditor.member.id,
                toMemberName: creditor.member.name,
                toIsYou: creditor.member.is_you === 1,
                toUpiId: creditor.member.upi_id,
                amount: Math.round(transferAmount * 100) / 100,
            });
        }

        debtor.amount -= transferAmount;
        creditor.amount -= transferAmount;

        if (debtor.amount < 0.01) dIdx++;
        if (creditor.amount < 0.01) cIdx++;
    }

    return {
        totalGroupSpent: Math.round(totalGroupSpent * 100) / 100,
        yourBalance: Math.round(yourBalance * 100) / 100,
        memberBalances,
        simplifiedDebts,
    };
};

// ─── UPI & Sharing Helpers ────────────────────────────────────────

/**
 * Generates an NPCI-compliant UPI URI for QR codes or deep-linking.
 */
export const buildUpiQrString = (
    upiId: string,
    amount: number,
    payeeName: string = 'CleverSplit',
    note: string = 'Group Settlement'
): string => {
    const cleanUpi = upiId.trim();
    const cleanPn = encodeURIComponent(payeeName.trim());
    const cleanAm = amount > 0 ? amount.toFixed(2) : '';
    const cleanTn = encodeURIComponent(note.trim());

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
    const groups = await getLocalGroups();
    const debts: AggregatedLocalDebtItem[] = [];
    let totalOwe = 0;
    let totalOwed = 0;

    for (const g of groups) {
        const { simplifiedDebts } = await calculateLocalGroupBalances(g.id);
        for (const d of simplifiedDebts) {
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
                    group: g,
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
                    group: g,
                });
                totalOwed += d.amount;
            }
        }
    }

    return {
        debts,
        totalOwe: Math.round(totalOwe * 100) / 100,
        totalOwed: Math.round(totalOwed * 100) / 100,
    };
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
