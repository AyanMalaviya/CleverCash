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
    createdByEmail?: string;
    memberUids: string[];
    memberEmails?: string[];
    members: GroupMember[];
    createdAt: number;
    updatedAt: number;
    inviteCode: string;
    totalExpenses: number;
}

/**
 * Deduplicates members by normalized email or uid so no member appears twice.
 */
export const deduplicateMembers = (members: GroupMember[]): GroupMember[] => {
    if (!Array.isArray(members)) return [];
    const seenEmails = new Set<string>();
    const seenUids = new Set<string>();
    const unique: GroupMember[] = [];

    for (const m of members) {
        if (!m) continue;
        const normEmail = (m.email || '').trim().toLowerCase();
        const normUid = (m.uid || '').trim();

        if (normEmail && seenEmails.has(normEmail)) continue;
        if (normUid && seenUids.has(normUid)) continue;

        if (normEmail) seenEmails.add(normEmail);
        if (normUid) seenUids.add(normUid);
        unique.push(m);
    }
    return unique;
};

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

const withTimeout = <T>(promise: Promise<T>, timeoutMs: number, errorMsg: string): Promise<T> => {
    return Promise.race([
        promise,
        new Promise<T>((_, reject) =>
            setTimeout(() => reject(new Error(errorMsg)), timeoutMs)
        ),
    ]);
};

// ─── Group CRUD ──────────────────────────────────────────────────

export const createGroup = async (
    name: string, 
    emoji: string = '👥',
    creator?: { uid: string; displayName: string; email: string }
): Promise<Group> => {
    const db = getRequiredDb();
    const user = getCurrentUser(creator);
    const userEmail = (user.email || '').trim().toLowerCase();

    const now = Date.now();
    const member: GroupMember = {
        uid: user.uid,
        displayName: user.displayName || 'You',
        email: userEmail,
        joinedAt: now,
    };

    const groupData = {
        name: name.trim(),
        emoji,
        createdBy: user.uid,
        createdByName: user.displayName || 'You',
        createdByEmail: userEmail,
        memberUids: [user.uid],
        memberEmails: userEmail ? [userEmail] : [],
        members: [member],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        inviteCode: generateInviteCode(),
        totalExpenses: 0,
    };

    const docRef = await withTimeout(
        addDoc(collection(db, 'groups'), groupData),
        12000,
        'Group creation timed out. Please check your internet connection and Firestore settings.'
    );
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
): Promise<void> => {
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
    const userEmail = (user.email || '').trim().toLowerCase();
    const upperCode = code.trim().toUpperCase();

    const q = query(collection(db, 'groups'), where('inviteCode', '==', upperCode));
    const snapshot = await withTimeout(
        getDocs(q),
        12000,
        'Connecting to Firebase timed out. Please check your internet connection.'
    );

    if (snapshot.empty) throw new Error('Invalid invite code. Please check that the group was created and synced online.');

    const docSnap = snapshot.docs[0];
    const data = docSnap.data() as any;
    const rawMembers: GroupMember[] = Array.isArray(data.members) ? data.members : [];
    const cleanedMembers = deduplicateMembers(rawMembers);

    // Check if user is ALREADY a member by UID or Email
    const isMemberByUid = data.memberUids?.includes(user.uid) || cleanedMembers.some(m => m.uid === user.uid);
    const isMemberByEmail = userEmail ? (
        (Array.isArray(data.memberEmails) && data.memberEmails.includes(userEmail)) ||
        cleanedMembers.some(m => m.email && m.email.trim().toLowerCase() === userEmail)
    ) : false;

    if (isMemberByUid || isMemberByEmail) {
        // User already belongs to this group. Do NOT add duplicate member.
        // Ensure their current UID and Email are registered on the group doc for real-time sync across devices:
        const needsUid = !data.memberUids?.includes(user.uid);
        const needsEmail = userEmail ? (!data.memberEmails || !data.memberEmails.includes(userEmail)) : false;
        const hadDuplicates = rawMembers.length !== cleanedMembers.length;

        if (needsUid || needsEmail || hadDuplicates) {
            await withTimeout(
                updateDoc(docSnap.ref, {
                    ...(needsUid ? { memberUids: arrayUnion(user.uid) } : {}),
                    ...(needsEmail ? { memberEmails: arrayUnion(userEmail) } : {}),
                    ...(hadDuplicates ? { members: cleanedMembers } : {}),
                    updatedAt: serverTimestamp(),
                }),
                12000,
                'Syncing group timed out.'
            );
        }

        return {
            id: docSnap.id,
            ...data,
            memberUids: Array.from(new Set([...(data.memberUids || []), user.uid])),
            memberEmails: userEmail ? Array.from(new Set([...(data.memberEmails || []), userEmail])) : (data.memberEmails || []),
            members: cleanedMembers,
        } as unknown as Group;
    }

    const newMember: GroupMember = {
        uid: user.uid,
        displayName: user.displayName || 'Member',
        email: userEmail,
        joinedAt: Date.now(),
    };

    const updatedMembers = [...cleanedMembers, newMember];

    await withTimeout(
        updateDoc(docSnap.ref, {
            memberUids: arrayUnion(user.uid),
            ...(userEmail ? { memberEmails: arrayUnion(userEmail) } : {}),
            members: updatedMembers,
            updatedAt: serverTimestamp(),
        }),
        12000,
        'Joining group timed out.'
    );

    return {
        id: docSnap.id,
        ...data,
        memberUids: [...(data.memberUids || []), user.uid],
        memberEmails: userEmail ? [...(data.memberEmails || []), userEmail] : (data.memberEmails || []),
        members: updatedMembers,
    } as unknown as Group;
};

export const leaveGroup = async (
    groupId: string,
    memberUser?: { uid: string; displayName: string; email: string }
) => {
    const db = getRequiredDb();
    const user = getCurrentUser(memberUser);
    const userEmail = (user.email || '').trim().toLowerCase();
    const docRef = doc(db, 'groups', groupId);
    const docSnap = await getDoc(docRef);
    if (!docSnap.exists()) throw new Error('Group not found.');
    const data = docSnap.data() as any;

    if (data.createdBy === user.uid) {
        throw new Error('The group creator cannot leave. Delete the group instead.');
    }

    const updatedMembers = (data.members as GroupMember[] || []).filter(
        m => m.uid !== user.uid && (!userEmail || !m.email || m.email.trim().toLowerCase() !== userEmail)
    );

    await updateDoc(docRef, {
        memberUids: arrayRemove(user.uid),
        ...(userEmail ? { memberEmails: arrayRemove(userEmail) } : {}),
        members: updatedMembers,
        updatedAt: serverTimestamp(),
    });
};

// ─── Real-time Listeners & Fetch ─────────────────────────────────

export const getMyGroupsOnce = async (overrideUid?: string, overrideEmail?: string): Promise<Group[]> => {
    try {
        const profile = getCachedUserProfile();
        const uid = overrideUid || profile?.uid || getFirebaseAuth()?.currentUser?.uid;
        const email = (overrideEmail || profile?.email || getFirebaseAuth()?.currentUser?.email || '').trim().toLowerCase();
        if (!uid && !email) return [];
        const db = getDb();
        if (!db) return [];

        const queries: Promise<any>[] = [];
        if (uid) {
            queries.push(
                withTimeout(
                    getDocs(query(collection(db, 'groups'), where('memberUids', 'array-contains', uid))),
                    8000,
                    'UID fetch timed out'
                ).catch(() => null)
            );
        }
        if (email) {
            queries.push(
                withTimeout(
                    getDocs(query(collection(db, 'groups'), where('memberEmails', 'array-contains', email))),
                    8000,
                    'Email fetch timed out'
                ).catch(() => null)
            );
        }

        const snapshots = await Promise.all(queries);
        const groupMap = new Map<string, Group>();

        for (const snapshot of snapshots) {
            if (!snapshot || snapshot.empty) continue;
            for (const docSnap of snapshot.docs) {
                if (!groupMap.has(docSnap.id)) {
                    const data = docSnap.data() as any;
                    const rawMembers: GroupMember[] = Array.isArray(data.members) ? data.members : [];
                    const uniqueMembers = deduplicateMembers(rawMembers);

                    const groupObj: Group = {
                        id: docSnap.id,
                        ...data,
                        members: uniqueMembers,
                        createdAt: data.createdAt?.toMillis?.() ?? (typeof data.createdAt === 'number' ? data.createdAt : Date.now()),
                        updatedAt: data.updatedAt?.toMillis?.() ?? (typeof data.updatedAt === 'number' ? data.updatedAt : Date.now()),
                    };
                    groupMap.set(docSnap.id, groupObj);

                    // Self-healing: if group was found by email but current UID is not in memberUids,
                    // or memberEmails is missing, or members had duplicates:
                    const missingUid = uid && (!data.memberUids || !data.memberUids.includes(uid));
                    const missingEmail = email && (!data.memberEmails || !data.memberEmails.includes(email));
                    const hasDuplicates = rawMembers.length !== uniqueMembers.length;

                    if (missingUid || missingEmail || hasDuplicates) {
                        updateDoc(docSnap.ref, {
                            ...(missingUid ? { memberUids: arrayUnion(uid) } : {}),
                            ...(missingEmail ? { memberEmails: arrayUnion(email) } : {}),
                            ...(hasDuplicates ? { members: uniqueMembers } : {}),
                        }).catch(() => {});
                    }
                }
            }
        }

        const groups = Array.from(groupMap.values());
        groups.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        return groups;
    } catch (e) {
        console.warn('getMyGroupsOnce error:', e);
        return [];
    }
};

export const subscribeToMyGroups = (
    callback: (groups: Group[]) => void,
    overrideUid?: string,
    overrideEmail?: string
): (() => void) => {
    try {
        const profile = getCachedUserProfile();
        const uid = overrideUid || profile?.uid || getFirebaseAuth()?.currentUser?.uid;
        const email = (overrideEmail || profile?.email || getFirebaseAuth()?.currentUser?.email || '').trim().toLowerCase();
        if (!uid && !email) { callback([]); return () => {}; }

        const db = getDb();
        if (!db) { callback([]); return () => {}; }

        const groupMap = new Map<string, Group>();
        const emitMerged = () => {
            const list = Array.from(groupMap.values());
            list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
            callback(list);
        };

        const processSnapshot = (snapshot: any) => {
            snapshot.docs.forEach((docSnap: any) => {
                const data = docSnap.data() as any;
                const rawMembers: GroupMember[] = Array.isArray(data.members) ? data.members : [];
                const uniqueMembers = deduplicateMembers(rawMembers);

                groupMap.set(docSnap.id, {
                    id: docSnap.id,
                    ...data,
                    members: uniqueMembers,
                    createdAt: data.createdAt?.toMillis?.() ?? (typeof data.createdAt === 'number' ? data.createdAt : Date.now()),
                    updatedAt: data.updatedAt?.toMillis?.() ?? (typeof data.updatedAt === 'number' ? data.updatedAt : Date.now()),
                } as Group);

                // Auto-heal in background
                const missingUid = uid && (!data.memberUids || !data.memberUids.includes(uid));
                const missingEmail = email && (!data.memberEmails || !data.memberEmails.includes(email));
                if (missingUid || missingEmail) {
                    updateDoc(docSnap.ref, {
                        ...(missingUid ? { memberUids: arrayUnion(uid) } : {}),
                        ...(missingEmail ? { memberEmails: arrayUnion(email) } : {}),
                    }).catch(() => {});
                }
            });
            emitMerged();
        };

        const unsubs: (() => void)[] = [];

        if (uid) {
            const qUid = query(collection(db, 'groups'), where('memberUids', 'array-contains', uid));
            const unsubUid = onSnapshot(qUid, processSnapshot, error => {
                console.warn('Groups UID listener warning:', error);
            });
            unsubs.push(unsubUid);
        }

        if (email) {
            const qEmail = query(collection(db, 'groups'), where('memberEmails', 'array-contains', email));
            const unsubEmail = onSnapshot(qEmail, processSnapshot, error => {
                console.warn('Groups Email listener warning:', error);
            });
            unsubs.push(unsubEmail);
        }

        return () => {
            unsubs.forEach(u => u());
        };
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
            collection(db, 'groups', groupId, 'expenses')
        );

        return onSnapshot(
            q,
            snapshot => {
                const expenses: GroupExpense[] = snapshot.docs.map(docSnap => {
                    const data = docSnap.data() as any;
                    return {
                        id: docSnap.id,
                        ...data,
                        createdAt: data.createdAt?.toMillis?.() ?? (typeof data.createdAt === 'number' ? data.createdAt : Date.now()),
                    } as GroupExpense;
                });
                expenses.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
                callback(expenses);
            },
            error => {
                console.warn('Expenses listener warning:', error);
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
            if (split.isPaid) continue; // Skip already settled splits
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

export interface MemberSpendingCategory {
    category: string;
    amount: number;
    count: number;
}

export interface MemberSpendingSummary {
    uid: string;
    displayName: string;
    email?: string;
    totalPaid: number;
    totalShare: number;
    netBalance: number;
    categories: MemberSpendingCategory[];
}

export const calculateMemberSpendingSummary = (
    members: GroupMember[],
    expenses: GroupExpense[]
): MemberSpendingSummary[] => {
    const cleanMembers = deduplicateMembers(members);
    const summaryMap: Record<string, MemberSpendingSummary> = {};

    for (const m of cleanMembers) {
        summaryMap[m.uid] = {
            uid: m.uid,
            displayName: m.displayName,
            email: m.email,
            totalPaid: 0,
            totalShare: 0,
            netBalance: 0,
            categories: [],
        };
    }

    const memberCatMap: Record<string, Record<string, { amount: number; count: number }>> = {};

    for (const exp of expenses) {
        if (!summaryMap[exp.paidBy]) {
            summaryMap[exp.paidBy] = {
                uid: exp.paidBy,
                displayName: exp.paidByName,
                totalPaid: 0,
                totalShare: 0,
                netBalance: 0,
                categories: [],
            };
        }
        summaryMap[exp.paidBy].totalPaid += exp.amount;

        if (!memberCatMap[exp.paidBy]) memberCatMap[exp.paidBy] = {};
        const catKey = exp.category || 'Miscellaneous';
        if (!memberCatMap[exp.paidBy][catKey]) {
            memberCatMap[exp.paidBy][catKey] = { amount: 0, count: 0 };
        }
        memberCatMap[exp.paidBy][catKey].amount += exp.amount;
        memberCatMap[exp.paidBy][catKey].count += 1;

        for (const split of exp.splits) {
            if (!summaryMap[split.uid]) {
                summaryMap[split.uid] = {
                    uid: split.uid,
                    displayName: split.displayName,
                    totalPaid: 0,
                    totalShare: 0,
                    netBalance: 0,
                    categories: [],
                };
            }
            summaryMap[split.uid].totalShare += split.amount;
        }
    }

    const result: MemberSpendingSummary[] = Object.values(summaryMap).map((m) => {
        const catObj = memberCatMap[m.uid] || {};
        const categories: MemberSpendingCategory[] = Object.entries(catObj)
            .map(([category, val]) => ({
                category,
                amount: parseFloat(val.amount.toFixed(2)),
                count: val.count,
            }))
            .sort((a, b) => b.amount - a.amount);

        const totalPaid = parseFloat(m.totalPaid.toFixed(2));
        const totalShare = parseFloat(m.totalShare.toFixed(2));
        const netBalance = parseFloat((totalPaid - totalShare).toFixed(2));

        return {
            ...m,
            totalPaid,
            totalShare,
            netBalance,
            categories,
        };
    });

    return result.sort((a, b) => b.totalPaid - a.totalPaid);
};