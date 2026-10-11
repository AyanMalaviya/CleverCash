// src/services/GroupService.ts
import { db, firebaseAuth } from '../config/firebase';
import firestore from '@react-native-firebase/firestore';

// ─── Types ───────────────────────────────────────────────────────

export interface GroupMember {
    uid: string;
    displayName: string;
    email: string;
    joinedAt: number;
}

export interface Group {
    id: string;
    name: string;
    emoji: string;           // e.g. "🏠", "✈️", "🍕"
    createdBy: string;
    createdByName: string;
    memberUids: string[];    // quick array for queries
    members: GroupMember[];   // full member details
    createdAt: number;
    updatedAt: number;
    inviteCode: string;      // 6-char alphanumeric join code
    totalExpenses: number;   // denormalised running total
}

export interface ExpenseSplit {
    uid: string;
    displayName: string;
    amount: number;          // what this person owes for this expense
    isPaid: boolean;         // has this person settled their share?
}

export interface GroupExpense {
    id: string;
    groupId: string;
    title: string;
    amount: number;
    paidBy: string;          // uid of the person who paid
    paidByName: string;
    splits: ExpenseSplit[];
    category: string;        // emoji or icon name
    createdAt: number;
    note?: string;
}

/** Per-group running balance between two members */
export interface MemberBalance {
    from: string;            // who owes
    fromName: string;
    to: string;              // who is owed
    toName: string;
    amount: number;          // net amount owed (always positive)
}

// ─── Helpers ─────────────────────────────────────────────────────

function generateInviteCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I/O/0/1
    let code = '';
    for (let i = 0; i < 6; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
}

function getCurrentUser() {
    const user = firebaseAuth.currentUser;
    if (!user) throw new Error('You must be signed in.');
    return user;
}

// ─── Group CRUD ──────────────────────────────────────────────────

export const createGroup = async (name: string, emoji: string = '👥'): Promise<Group> => {
    const user = getCurrentUser();

    const member: GroupMember = {
        uid: user.uid,
        displayName: user.displayName || 'You',
        email: user.email || '',
        joinedAt: Date.now(),
    };

    const groupData = {
        name: name.trim(),
        emoji,
        createdBy: user.uid,
        createdByName: user.displayName || 'You',
        memberUids: [user.uid],
        members: [member],
        createdAt: firestore.FieldValue.serverTimestamp(),
        updatedAt: firestore.FieldValue.serverTimestamp(),
        inviteCode: generateInviteCode(),
        totalExpenses: 0,
    };

    const docRef = await db.collection('groups').add(groupData);
    const now = Date.now();
    return { id: docRef.id, ...groupData, createdAt: now, updatedAt: now } as unknown as Group;
};

export const updateGroup = async (groupId: string, updates: { name?: string; emoji?: string }) => {
    await db.collection('groups').doc(groupId).update({
        ...updates,
        updatedAt: firestore.FieldValue.serverTimestamp(),
    });
};

export const deleteGroup = async (groupId: string) => {
    const user = getCurrentUser();
    const doc = await db.collection('groups').doc(groupId).get();
    if (!doc.exists) throw new Error('Group not found.');
    if (doc.data()?.createdBy !== user.uid) throw new Error('Only the group creator can delete it.');

    // Delete all expenses in the sub-collection
    const expenses = await db.collection('groups').doc(groupId).collection('expenses').get();
    const batch = db.batch();
    expenses.forEach(exp => batch.delete(exp.ref));
    batch.delete(db.collection('groups').doc(groupId));
    await batch.commit();
};

// ─── Join / Leave ────────────────────────────────────────────────

export const joinGroupByCode = async (code: string): Promise<Group> => {
    const user = getCurrentUser();
    const upperCode = code.trim().toUpperCase();

    const snapshot = await db.collection('groups')
        .where('inviteCode', '==', upperCode)
        .limit(1)
        .get();

    if (snapshot.empty) throw new Error('Invalid invite code. Please check and try again.');

    const doc = snapshot.docs[0];
    const data = doc.data();

    if (data.memberUids?.includes(user.uid)) {
        throw new Error('You are already a member of this group.');
    }

    const newMember: GroupMember = {
        uid: user.uid,
        displayName: user.displayName || 'Member',
        email: user.email || '',
        joinedAt: Date.now(),
    };

    await doc.ref.update({
        memberUids: firestore.FieldValue.arrayUnion(user.uid),
        members: firestore.FieldValue.arrayUnion(newMember),
        updatedAt: firestore.FieldValue.serverTimestamp(),
    });

    return { id: doc.id, ...data, memberUids: [...data.memberUids, user.uid], members: [...data.members, newMember] } as unknown as Group;
};

export const leaveGroup = async (groupId: string) => {
    const user = getCurrentUser();
    const docRef = db.collection('groups').doc(groupId);
    const doc = await docRef.get();
    if (!doc.exists) throw new Error('Group not found.');
    const data = doc.data()!;

    if (data.createdBy === user.uid) {
        throw new Error('The group creator cannot leave. Delete the group instead.');
    }

    const updatedMembers = (data.members as GroupMember[]).filter(m => m.uid !== user.uid);

    await docRef.update({
        memberUids: firestore.FieldValue.arrayRemove(user.uid),
        members: updatedMembers,
        updatedAt: firestore.FieldValue.serverTimestamp(),
    });
};

// ─── Real-time Listeners ─────────────────────────────────────────

export const subscribeToMyGroups = (callback: (groups: Group[]) => void): (() => void) => {
    const user = firebaseAuth.currentUser;
    if (!user) { callback([]); return () => {}; }

    return db.collection('groups')
        .where('memberUids', 'array-contains', user.uid)
        .orderBy('updatedAt', 'desc')
        .onSnapshot(
            snapshot => {
                const groups: Group[] = snapshot.docs.map(doc => ({
                    id: doc.id,
                    ...doc.data(),
                    // serverTimestamp may be null on optimistic writes
                    createdAt: doc.data().createdAt?.toMillis?.() ?? Date.now(),
                    updatedAt: doc.data().updatedAt?.toMillis?.() ?? Date.now(),
                } as Group));
                callback(groups);
            },
            error => console.error('Groups listener error:', error),
        );
};

export const subscribeToGroupExpenses = (
    groupId: string,
    callback: (expenses: GroupExpense[]) => void,
): (() => void) => {
    return db.collection('groups').doc(groupId).collection('expenses')
        .orderBy('createdAt', 'desc')
        .onSnapshot(
            snapshot => {
                const expenses: GroupExpense[] = snapshot.docs.map(doc => ({
                    id: doc.id,
                    ...doc.data(),
                    createdAt: doc.data().createdAt?.toMillis?.() ?? Date.now(),
                } as GroupExpense));
                callback(expenses);
            },
            error => console.error('Expenses listener error:', error),
        );
};

// ─── Expenses ────────────────────────────────────────────────────

export const addGroupExpense = async (
    groupId: string,
    title: string,
    amount: number,
    splitAmong: GroupMember[],  // members who share this expense
    category: string = '💰',
    note?: string,
): Promise<GroupExpense> => {
    const user = getCurrentUser();
    const perPersonAmount = parseFloat((amount / splitAmong.length).toFixed(2));

    // Handle rounding — give the remainder to the first person
    let remainder = parseFloat((amount - perPersonAmount * splitAmong.length).toFixed(2));

    const splits: ExpenseSplit[] = splitAmong.map((member, index) => ({
        uid: member.uid,
        displayName: member.displayName,
        amount: index === 0 ? perPersonAmount + remainder : perPersonAmount,
        isPaid: member.uid === user.uid, // payer's share is auto-settled
    }));

    const expenseData = {
        groupId,
        title: title.trim(),
        amount,
        paidBy: user.uid,
        paidByName: user.displayName || 'You',
        splits,
        category,
        createdAt: firestore.FieldValue.serverTimestamp(),
        ...(note ? { note: note.trim() } : {}),
    };

    const docRef = await db.collection('groups').doc(groupId).collection('expenses').add(expenseData);

    // Update group's total
    await db.collection('groups').doc(groupId).update({
        totalExpenses: firestore.FieldValue.increment(amount),
        updatedAt: firestore.FieldValue.serverTimestamp(),
    });

    return { id: docRef.id, ...expenseData, createdAt: Date.now() } as unknown as GroupExpense;
};

export const deleteGroupExpense = async (groupId: string, expenseId: string, amount: number) => {
    await db.collection('groups').doc(groupId).collection('expenses').doc(expenseId).delete();
    await db.collection('groups').doc(groupId).update({
        totalExpenses: firestore.FieldValue.increment(-amount),
        updatedAt: firestore.FieldValue.serverTimestamp(),
    });
};

export const settleExpenseSplit = async (groupId: string, expenseId: string, memberUid: string) => {
    const docRef = db.collection('groups').doc(groupId).collection('expenses').doc(expenseId);
    const doc = await docRef.get();
    if (!doc.exists) throw new Error('Expense not found.');

    const splits: ExpenseSplit[] = doc.data()!.splits;
    const updatedSplits = splits.map(s =>
        s.uid === memberUid ? { ...s, isPaid: true } : s,
    );

    await docRef.update({ splits: updatedSplits });
};

// ─── Balance Calculation ─────────────────────────────────────────

/**
 * Calculates the simplified net balances between all members in a group.
 * Returns an array of "X owes Y ₹Z" relationships.
 */
export const calculateGroupBalances = (expenses: GroupExpense[]): MemberBalance[] => {
    // net[A][B] > 0 means A is owed by B (B owes A)
    const net: Record<string, Record<string, number>> = {};
    const names: Record<string, string> = {};

    for (const expense of expenses) {
        const payer = expense.paidBy;
        names[payer] = expense.paidByName;

        for (const split of expense.splits) {
            if (split.uid === payer) continue; // skip self
            names[split.uid] = split.displayName;

            // split.uid owes payer split.amount
            if (!net[payer]) net[payer] = {};
            if (!net[split.uid]) net[split.uid] = {};

            net[payer][split.uid] = (net[payer][split.uid] || 0) + split.amount;
            net[split.uid][payer] = (net[split.uid][payer] || 0) - split.amount;
        }
    }

    // Simplify to net balances
    const balances: MemberBalance[] = [];
    const processed = new Set<string>();

    for (const a of Object.keys(net)) {
        for (const b of Object.keys(net[a] || {})) {
            const pairKey = [a, b].sort().join('|');
            if (processed.has(pairKey)) continue;
            processed.add(pairKey);

            const netAmount = (net[a]?.[b] || 0); // positive = b owes a
            if (Math.abs(netAmount) < 0.01) continue;

            if (netAmount > 0) {
                balances.push({ from: b, fromName: names[b], to: a, toName: names[a], amount: parseFloat(netAmount.toFixed(2)) });
            } else {
                balances.push({ from: a, fromName: names[a], to: b, toName: names[b], amount: parseFloat(Math.abs(netAmount).toFixed(2)) });
            }
        }
    }

    return balances.sort((a, b) => b.amount - a.amount);
};

/**
 * Returns what the current user owes or is owed across ALL groups.
 */
export const getMyNetBalance = (expenses: GroupExpense[]): { youOwe: number; youAreOwed: number } => {
    const user = firebaseAuth.currentUser;
    if (!user) return { youOwe: 0, youAreOwed: 0 };

    let youOwe = 0;
    let youAreOwed = 0;

    for (const expense of expenses) {
        if (expense.paidBy === user.uid) {
            // You paid — everyone else owes you their share
            for (const split of expense.splits) {
                if (split.uid !== user.uid && !split.isPaid) {
                    youAreOwed += split.amount;
                }
            }
        } else {
            // Someone else paid — you owe your share
            const mySplit = expense.splits.find(s => s.uid === user.uid);
            if (mySplit && !mySplit.isPaid) {
                youOwe += mySplit.amount;
            }
        }
    }

    return {
        youOwe: parseFloat(youOwe.toFixed(2)),
        youAreOwed: parseFloat(youAreOwed.toFixed(2)),
    };
};