// src/services/GroupService.ts
import {
    collection,
    doc,
    addDoc,
    getDoc,
    getDocs,
    updateDoc,
    deleteDoc,
    writeBatch,
    query,
    where,
    orderBy,
    onSnapshot,
    serverTimestamp,
    increment,
    arrayUnion,
    arrayRemove,
} from '@react-native-firebase/firestore';
import { getDb, getFirebaseAuth } from '../config/firebase';
import { getCachedUserProfile } from './AuthService';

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
    emoji: string;
    createdBy: string;
    createdByName: string;
    memberUids: string[];
    members: GroupMember[];
    createdAt: number;
    updatedAt: number;
    inviteCode: string;
    totalExpenses: number;
}

export interface ExpenseSplit {
    uid: string;
    displayName: string;
    amount: number;
    isPaid: boolean;
}

export interface GroupExpense {
    id: string;
    groupId: string;
    title: string;
    amount: number;
    paidBy: string;
    paidByName: string;
    splits: ExpenseSplit[];
    category: string;
    createdAt: number;
    note?: string;
}

export interface MemberBalance {
    from: string;
    fromName: string;
    to: string;
    toName: string;
    amount: number;
}

// ─── Helpers ─────────────────────────────────────────────────────

function generateInviteCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
        code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
}

export const getCurrentUser = (overrideUser?: { uid: string; displayName: string; email: string }) => {
    if (overrideUser) return overrideUser;
    const cached = getCachedUserProfile();
    if (cached) {
        return {
            uid: cached.uid,
            displayName: cached.displayName || 'You',
            email: cached.email || '',
        };
    }
    const auth = getFirebaseAuth();
    const user = auth?.currentUser;
    if (!user) throw new Error('Please sign in with Google to use Split Groups.');
    return {
        uid: user.uid,
        displayName: user.displayName || user.email?.split('@')[0] || 'You',
        email: user.email || '',
    };
};

export const getCurrentUserId = (overrideUid?: string): string | undefined => {
    if (overrideUid) return overrideUid;
    return getCachedUserProfile()?.uid || getFirebaseAuth()?.currentUser?.uid;
};

const getRequiredDb = () => {
    const db = getDb();
    if (!db) throw new Error('Firebase Firestore is not ready on this device.');
    return db;
};

// ─── Group CRUD ──────────────────────────────────────────────────

export const createGroup = async (
    name: string, 
    emoji: string = '👥',
    creator?: { uid: string; displayName: string; email: string }
): Promise<Group> => {
    const db = getRequiredDb();
    const user = getCurrentUser(creator);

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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        inviteCode: generateInviteCode(),
        totalExpenses: 0,
    };

    const docRef = await addDoc(collection(db, 'groups'), groupData);
    const now = Date.now();
    return { id: docRef.id, ...groupData, createdAt: now, updatedAt: now } as unknown as Group;
};

export const updateGroup = async (groupId: string, updates: { name?: string; emoji?: string }) => {
    const db = getRequiredDb();
    await updateDoc(doc(db, 'groups', groupId), {
        ...updates,
        updatedAt: serverTimestamp(),
    });
};

export const deleteGroup = async (
    groupId: string,
    creatorUser?: { uid: string; displayName: string; email: string }
) => {
    const db = getRequiredDb();
    const user = getCurrentUser(creatorUser);
    const groupRef = doc(db, 'groups', groupId);
    const groupSnap = await getDoc(groupRef);
    if (!groupSnap.exists()) throw new Error('Group not found.');
    if (groupSnap.data()?.createdBy !== user.uid) throw new Error('Only the group creator can delete it.');

    const expensesSnap = await getDocs(collection(db, 'groups', groupId, 'expenses'));
    const batch = writeBatch(db);
    expensesSnap.forEach(exp => batch.delete(exp.ref));
    batch.delete(groupRef);
    await batch.commit();
};

// ─── Join / Leave ────────────────────────────────────────────────

export const joinGroupByCode = async (
    code: string,
    memberUser?: { uid: string; displayName: string; email: string }
): Promise<Group> => {
    const db = getRequiredDb();
    const user = getCurrentUser(memberUser);
    const upperCode = code.trim().toUpperCase();

    const q = query(collection(db, 'groups'), where('inviteCode', '==', upperCode));
    const snapshot = await getDocs(q);

    if (snapshot.empty) throw new Error('Invalid invite code. Please check and try again.');

    const docSnap = snapshot.docs[0];
    const data = docSnap.data() as any;

    if (data.memberUids?.includes(user.uid)) {
        throw new Error('You are already a member of this group.');
    }

    const newMember: GroupMember = {
        uid: user.uid,
        displayName: user.displayName || 'Member',
        email: user.email || '',
        joinedAt: Date.now(),
    };

    await updateDoc(docSnap.ref, {
        memberUids: arrayUnion(user.uid),
        members: arrayUnion(newMember),
        updatedAt: serverTimestamp(),
    });

    return { id: docSnap.id, ...data, memberUids: [...data.memberUids, user.uid], members: [...data.members, newMember] } as unknown as Group;
};

export const leaveGroup = async (
    groupId: string,
    memberUser?: { uid: string; displayName: string; email: string }
) => {
    const db = getRequiredDb();
    const user = getCurrentUser(memberUser);
    const docRef = doc(db, 'groups', groupId);
    const docSnap = await getDoc(docRef);
    if (!docSnap.exists()) throw new Error('Group not found.');
    const data = docSnap.data() as any;

    if (data.createdBy === user.uid) {
        throw new Error('The group creator cannot leave. Delete the group instead.');
    }

    const updatedMembers = (data.members as GroupMember[]).filter(m => m.uid !== user.uid);

    await updateDoc(docRef, {
        memberUids: arrayRemove(user.uid),
        members: updatedMembers,
        updatedAt: serverTimestamp(),
    });
};

// ─── Real-time Listeners ─────────────────────────────────────────

export const subscribeToMyGroups = (
    callback: (groups: Group[]) => void,
    overrideUid?: string
): (() => void) => {
    try {
        const uid = overrideUid || getCachedUserProfile()?.uid || getFirebaseAuth()?.currentUser?.uid;
        if (!uid) { callback([]); return () => {}; }

        const db = getDb();
        if (!db) { callback([]); return () => {}; }

        const q = query(
            collection(db, 'groups'),
            where('memberUids', 'array-contains', uid),
            orderBy('updatedAt', 'desc')
        );

        return onSnapshot(
            q,
            snapshot => {
                const groups: Group[] = snapshot.docs.map(docSnap => ({
                    id: docSnap.id,
                    ...docSnap.data(),
                    createdAt: (docSnap.data() as any).createdAt?.toMillis?.() ?? Date.now(),
                    updatedAt: (docSnap.data() as any).updatedAt?.toMillis?.() ?? Date.now(),
                } as Group));
                callback(groups);
            },
            error => {
                console.warn('Groups listener warning:', error);
                callback([]);
            }
        );
    } catch (e) {
        console.warn('subscribeToMyGroups error:', e);
        callback([]);
        return () => {};
    }
};

export const subscribeToGroupExpenses = (
    groupId: string,
    callback: (expenses: GroupExpense[]) => void,
): (() => void) => {
    try {
        const db = getDb();
        if (!db) { callback([]); return () => {}; }

        const q = query(
            collection(db, 'groups', groupId, 'expenses'),
            orderBy('createdAt', 'desc')
        );

        return onSnapshot(
            q,
            snapshot => {
                const expenses: GroupExpense[] = snapshot.docs.map(docSnap => ({
                    id: docSnap.id,
                    ...docSnap.data(),
                    createdAt: (docSnap.data() as any).createdAt?.toMillis?.() ?? Date.now(),
                } as GroupExpense));
                callback(expenses);
            },
            error => {
                console.warn('Expenses listener warning:', error);
                callback([]);
            }
        );
    } catch (e) {
        console.warn('subscribeToGroupExpenses error:', e);
        callback([]);
        return () => {};
    }
};

// ─── Expenses ────────────────────────────────────────────────────

export const addGroupExpense = async (
    groupId: string,
    title: string,
    amount: number,
    splitAmong: GroupMember[],
    category: string = '💰',
    note?: string,
    paidByUser?: { uid: string; displayName: string; email: string },
): Promise<GroupExpense> => {
    const db = getRequiredDb();
    const user = getCurrentUser(paidByUser);
    const perPersonAmount = parseFloat((amount / splitAmong.length).toFixed(2));
    const remainder = parseFloat((amount - perPersonAmount * splitAmong.length).toFixed(2));

    const splits: ExpenseSplit[] = splitAmong.map((member, index) => ({
        uid: member.uid,
        displayName: member.displayName,
        amount: index === 0 ? perPersonAmount + remainder : perPersonAmount,
        isPaid: member.uid === user.uid,
    }));

    const expenseData = {
        groupId,
        title: title.trim(),
        amount,
        paidBy: user.uid,
        paidByName: user.displayName || 'You',
        splits,
        category,
        createdAt: serverTimestamp(),
        ...(note ? { note: note.trim() } : {}),
    };

    const docRef = await addDoc(collection(db, 'groups', groupId, 'expenses'), expenseData);

    await updateDoc(doc(db, 'groups', groupId), {
        totalExpenses: increment(amount),
        updatedAt: serverTimestamp(),
    });

    return { id: docRef.id, ...expenseData, createdAt: Date.now() } as unknown as GroupExpense;
};

export const deleteGroupExpense = async (groupId: string, expenseId: string, amount: number) => {
    const db = getRequiredDb();
    await deleteDoc(doc(db, 'groups', groupId, 'expenses', expenseId));
    await updateDoc(doc(db, 'groups', groupId), {
        totalExpenses: increment(-amount),
        updatedAt: serverTimestamp(),
    });
};

export const settleExpenseSplit = async (groupId: string, expenseId: string, memberUid: string) => {
    const db = getRequiredDb();
    const expenseRef = doc(db, 'groups', groupId, 'expenses', expenseId);
    const expenseSnap = await getDoc(expenseRef);
    if (!expenseSnap.exists()) throw new Error('Expense not found.');

    const splits: ExpenseSplit[] = (expenseSnap.data() as any).splits;
    const updatedSplits = splits.map(s =>
        s.uid === memberUid ? { ...s, isPaid: true } : s,
    );

    await updateDoc(expenseRef, { splits: updatedSplits });
};

// ─── Balance Calculation ─────────────────────────────────────────

export const calculateGroupBalances = (expenses: GroupExpense[]): MemberBalance[] => {
    const net: Record<string, Record<string, number>> = {};
    const names: Record<string, string> = {};

    for (const expense of expenses) {
        const payer = expense.paidBy;
        names[payer] = expense.paidByName;

        for (const split of expense.splits) {
            if (split.uid === payer) continue;
            names[split.uid] = split.displayName;

            if (!net[payer]) net[payer] = {};
            if (!net[split.uid]) net[split.uid] = {};

            net[payer][split.uid] = (net[payer][split.uid] || 0) + split.amount;
            net[split.uid][payer] = (net[split.uid][payer] || 0) - split.amount;
        }
    }

    const balances: MemberBalance[] = [];
    const processed = new Set<string>();

    for (const a of Object.keys(net)) {
        for (const b of Object.keys(net[a] || {})) {
            const pairKey = [a, b].sort().join('|');
            if (processed.has(pairKey)) continue;
            processed.add(pairKey);

            const netAmount = (net[a]?.[b] || 0);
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

export const getMyNetBalance = (
    expenses: GroupExpense[],
    overrideUid?: string
): { youOwe: number; youAreOwed: number } => {
    const myUid = getCurrentUserId(overrideUid);
    if (!myUid) return { youOwe: 0, youAreOwed: 0 };

    let youOwe = 0;
    let youAreOwed = 0;

    for (const expense of expenses) {
        if (expense.paidBy === myUid) {
            for (const split of expense.splits) {
                if (split.uid !== myUid && !split.isPaid) {
                    youAreOwed += split.amount;
                }
            }
        } else {
            const mySplit = expense.splits.find(s => s.uid === myUid);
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