import { isCustomIcon, compressCategoryIconForFirestore } from '../utils/categoryIcon';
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
import { sanitizeText } from './ContentSafetyService';

// ─── Types ───────────────────────────────────────────────────────

export interface GroupMember {
    uid: string;
    displayName: string;
    email: string;
    joinedAt: number;
    upiId?: string | null;
    role?: 'admin' | 'member';
}

export interface GroupSettings {
    allowMemberAddExpense?: boolean; // default true: if false, only admins can add expenses
    allowMemberSettle?: boolean; // default true: if false, only admins can record settlements
    allowMemberInvite?: boolean; // default true: if false, non-admins cannot copy/share invite code
    onlyAdminCanDeleteExpense?: boolean; // default false: if true, only admins can delete expenses
    onlyAdminCanEditExpense?: boolean; // default false: if true, only admins can edit expenses
    onlyAdminCanEditGroup?: boolean; // default true: only admins can rename/change group icon
}

export interface BannedMember {
    uid: string;
    displayName: string;
    email?: string;
    bannedAt: number;
    bannedBy: string;
    bannedByName: string;
    reason?: string;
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
    admins?: string[];
    bannedUids?: string[];
    bannedMembers?: BannedMember[];
    settings?: GroupSettings;
    createdAt: number;
    updatedAt: number;
    inviteCode: string;
    totalExpenses: number;
    isDeleted?: boolean;
    deletedAt?: number | null;
    deletedBy?: string | null;
}

export type SettlementStatus = 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'CANCELLED';

export interface GroupNotification {
    id?: string;
    groupId: string;
    groupName: string;
    fromUid: string;
    fromName: string;
    toUid: string;
    toName: string;
    amount: number;
    type: 'SETTLEMENT_RECORDED' | 'SETTLEMENT_REMINDER' | 'SETTLEMENT_CONFIRMED' | 'SETTLEMENT_DECLINED' | 'GROUP_MOVED_TO_RECYCLE_BIN';
    note?: string;
    createdAt?: number;
    read?: boolean;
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
    createdBy?: string;
    createdByName?: string;
    splits: ExpenseSplit[];
    category: string;
    categoryIcon?: string;
    categoryColor?: string;
    createdAt: number;
    note?: string;
    receiptImage?: string;
    isSettlement?: boolean;
    settlementStatus?: SettlementStatus;
    settlementConfirmedBy?: string;
    settlementConfirmedByName?: string;
    settlementConfirmedAt?: number;
    settlementDeclinedBy?: string;
    settlementDeclinedByName?: string;
    settlementDeclinedAt?: number;
    declineReason?: string;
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

/**
 * Checks whether a user has administrative authority in a group.
 * Creator is always the root admin. Members in group.admins or with role: 'admin' are also admins.
 */
export const isUserGroupAdmin = (group?: Group | null, uid?: string | null): boolean => {
    if (!group || !uid) return false;
    if (group.createdBy === uid) return true;
    if (Array.isArray(group.admins) && group.admins.includes(uid)) return true;
    const member = group.members?.find(m => m.uid === uid);
    return member?.role === 'admin';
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

let firestorePermissionDeniedLogged = false;
type PermDeniedListener = () => void;
const permDeniedListeners = new Set<PermDeniedListener>();

export const isFirestorePermissionDeniedError = (error: any): boolean => {
    if (!error) return false;
    const code = error?.code || '';
    const message = error?.message || String(error);
    return code === 'firestore/permission-denied' || message.includes('permission-denied');
};

const logFirestorePermissionWarningOnce = (context: string) => {
    if (!firestorePermissionDeniedLogged) {
        firestorePermissionDeniedLogged = true;
        console.warn(
            `[GroupService] Firestore permission denied in ${context}.\n` +
            `To fix: Deploy "firestore.rules" to Firebase Console -> Firestore Database -> Rules tab.`
        );
    }
    permDeniedListeners.forEach(listener => {
        try { listener(); } catch {}
    });
};

export const onFirestorePermissionDenied = (listener: PermDeniedListener): (() => void) => {
    permDeniedListeners.add(listener);
    if (firestorePermissionDeniedLogged) {
        try { listener(); } catch {}
    }
    return () => {
        permDeniedListeners.delete(listener);
    };
};

// ─── Group CRUD ──────────────────────────────────────────────────

export const getUpiPaymentUrl = (upiId: string, name: string, amount: number, note?: string): string => {
    const cleanUpi = (upiId || '').trim();
    const cleanName = encodeURIComponent((name || 'Friend').trim());
    const cleanAmount = (amount || 0).toFixed(2);
    const cleanNote = encodeURIComponent((note || 'CleverCash Settlement').trim());
    return `upi://pay?pa=${cleanUpi}&pn=${cleanName}&am=${cleanAmount}&cu=INR&tn=${cleanNote}`;
};

export const createGroup = async (
    name: string, 
    emoji: string = '👥',
    creator?: { uid: string; displayName: string; email: string }
): Promise<Group> => {
    const db = getRequiredDb();
    const user = getCurrentUser(creator);
    const userEmail = (user.email || '').trim().toLowerCase();
    const cachedProfile = getCachedUserProfile();

    const now = Date.now();
    const member: GroupMember = {
        uid: user.uid,
        displayName: user.displayName || 'You',
        email: userEmail,
        joinedAt: now,
        upiId: cachedProfile?.upiId || null,
        role: 'admin',
    };

    const groupData = {
        name: sanitizeText(name.trim()),
        emoji,
        createdBy: user.uid,
        createdByName: user.displayName || 'You',
        createdByEmail: userEmail,
        memberUids: [user.uid],
        memberEmails: userEmail ? [userEmail] : [],
        members: [member],
        admins: [user.uid],
        settings: {
            allowMemberAddExpense: true,
            allowMemberSettle: true,
            allowMemberInvite: true,
            onlyAdminCanDeleteExpense: false,
            onlyAdminCanEditExpense: false,
            onlyAdminCanEditGroup: true,
        },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        inviteCode: generateInviteCode(),
        totalExpenses: 0,
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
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
    const sanitizedUpdates = { ...updates };
    if (sanitizedUpdates.name) {
        sanitizedUpdates.name = sanitizeText(sanitizedUpdates.name.trim());
    }
    await updateDoc(doc(db, 'groups', groupId), {
        ...sanitizedUpdates,
        updatedAt: serverTimestamp(),
    });
};

/**
 * Soft deletes group into 15-day Recycle Bin so settlements remain intact and accidental deletion can be restored.
 */
export const deleteGroup = async (
    groupId: string,
    creatorUser?: { uid: string; displayName: string; email: string }
): Promise<void> => {
    const db = getRequiredDb();
    const user = getCurrentUser(creatorUser);
    const groupRef = doc(db, 'groups', groupId);
    const groupSnap = await getDoc(groupRef);
    if (!groupSnap.exists()) throw new Error('Group not found.');
    if (groupSnap.data()?.createdBy !== user.uid) throw new Error('Only the group creator can delete this group.');

    // Soft delete to 15-day Recycle Bin
    await updateDoc(groupRef, {
        isDeleted: true,
        deletedAt: Date.now(),
        deletedBy: user.uid,
        updatedAt: serverTimestamp(),
    });
};

/**
 * Restores a soft-deleted group from Recycle Bin.
 */
export const restoreGroup = async (
    groupId: string,
    creatorUser?: { uid: string; displayName: string; email: string }
): Promise<void> => {
    const db = getRequiredDb();
    const user = getCurrentUser(creatorUser);
    const groupRef = doc(db, 'groups', groupId);
    const groupSnap = await getDoc(groupRef);
    if (!groupSnap.exists()) throw new Error('Group not found.');
    if (groupSnap.data()?.createdBy !== user.uid) throw new Error('Only the group creator can restore this group.');

    await updateDoc(groupRef, {
        isDeleted: false,
        deletedAt: null,
        deletedBy: null,
        updatedAt: serverTimestamp(),
    });
};

/**
 * Permanently deletes group document, expenses, and notifications from Firestore.
 * Strictly enforces 15-day Recycle Bin retention before permanent deletion is permitted.
 */
export const permanentlyDeleteGroup = async (
    groupId: string,
    creatorUser?: { uid: string; displayName: string; email: string }
): Promise<void> => {
    const db = getRequiredDb();
    const user = getCurrentUser(creatorUser);
    const groupRef = doc(db, 'groups', groupId);
    const groupSnap = await getDoc(groupRef);
    if (!groupSnap.exists()) return;
    const data = groupSnap.data() as any;

    if (creatorUser && data?.createdBy !== user.uid) {
        throw new Error('Only the group creator can permanently delete this group.');
    }

    // 15-day Recycle Bin retention enforcement:
    const FIFTEEN_DAYS_MS = 15 * 86400000;
    const deletedAt = data?.deletedAt?.toMillis?.() ?? (typeof data?.deletedAt === 'number' ? data.deletedAt : 0);
    if (!data?.isDeleted || !deletedAt || (Date.now() - deletedAt) < FIFTEEN_DAYS_MS) {
        const remainingDays = Math.max(1, Math.ceil((FIFTEEN_DAYS_MS - (Date.now() - deletedAt)) / 86400000));
        throw new Error(`Group data is protected in the Recycle Bin for 15 days. It can be permanently deleted in ${remainingDays} day(s).`);
    }

    // After 15 days, permanently purge all subcollection expenses and notifications from Firestore
    try {
        const expensesSnap = await getDocs(collection(db, 'groups', groupId, 'expenses'));
        let batch = writeBatch(db);
        let opCount = 0;
        for (const exp of expensesSnap.docs) {
            batch.delete(exp.ref);
            opCount++;
            if (opCount >= 400) {
                await batch.commit();
                batch = writeBatch(db);
                opCount = 0;
            }
        }
        if (opCount > 0) {
            await batch.commit();
        }
    } catch (e) {
        console.warn('[GroupService] Note during expenses purge:', e);
    }

    try {
        const notifsSnap = await getDocs(query(collection(db, 'group_notifications'), where('groupId', '==', groupId)));
        let batch = writeBatch(db);
        let opCount = 0;
        for (const n of notifsSnap.docs) {
            batch.delete(n.ref);
            opCount++;
            if (opCount >= 400) {
                await batch.commit();
                batch = writeBatch(db);
                opCount = 0;
            }
        }
        if (opCount > 0) {
            await batch.commit();
        }
    } catch {
        // Continue if notifications cleanup fails
    }

    await deleteDoc(groupRef);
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

    // Check if user is banned from this group
    if (Array.isArray(data.bannedUids) && data.bannedUids.includes(user.uid)) {
        throw new Error('You have been banned from this group by an admin.');
    }
    if (userEmail && Array.isArray(data.bannedMembers)) {
        const isBannedByEmail = data.bannedMembers.some(
            (b: any) => b.email && b.email.trim().toLowerCase() === userEmail
        );
        if (isBannedByEmail) {
            throw new Error('You have been banned from this group by an admin.');
        }
    }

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

    const cachedProfile = getCachedUserProfile();
    const newMember: GroupMember = {
        uid: user.uid,
        displayName: user.displayName || 'Member',
        email: userEmail,
        joinedAt: Date.now(),
        upiId: cachedProfile?.upiId || null,
        role: 'member',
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

    const updatedMembers = (data.members as GroupMember[] || []).filter(
        m => m.uid !== user.uid && (!userEmail || !m.email || m.email.trim().toLowerCase() !== userEmail)
    );
    const updatedUids = (data.memberUids as string[] || []).filter(uid => uid !== user.uid);
    const updatedAdmins = (data.admins as string[] || []).filter((uid: string) => uid !== user.uid);

    // If everyone leaves the group (0 members remaining), delete the group completely:
    if (updatedMembers.length === 0 || updatedUids.length === 0) {
        await deleteDoc(docRef);
        return;
    }

    const updates: any = {
        memberUids: updatedUids,
        ...(userEmail ? { memberEmails: arrayRemove(userEmail) } : {}),
        members: updatedMembers,
        admins: updatedAdmins,
        updatedAt: serverTimestamp(),
    };

    // If creator is leaving but other members remain, transfer creator to next member and make them admin
    if (data.createdBy === user.uid && updatedMembers.length > 0) {
        updates.createdBy = updatedMembers[0].uid;
        if (!updatedAdmins.includes(updatedMembers[0].uid)) {
            updatedAdmins.push(updatedMembers[0].uid);
        }
        updates.admins = updatedAdmins;
    }

    await updateDoc(docRef, updates);
};

// ─── Admin Member & Settings Management ─────────────────────────

export const addMemberToGroup = async (
    groupId: string,
    displayName: string,
    upiId?: string,
    actingUser?: { uid: string; displayName: string; email: string }
): Promise<GroupMember> => {
    const db = getRequiredDb();
    const user = getCurrentUser(actingUser);
    const groupRef = doc(db, 'groups', groupId);
    const snap = await getDoc(groupRef);
    if (!snap.exists()) throw new Error('Group not found.');
    const group = snap.data() as Group;

    if (group.settings?.allowMemberInvite === false && !isUserGroupAdmin(group, user.uid)) {
        throw new Error('Only group admins are permitted to add members.');
    }

    const cleanName = sanitizeText(displayName.trim());
    if (!cleanName) throw new Error('Member name cannot be empty.');

    const exists = (group.members || []).some(
        m => m.displayName.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (exists) {
        throw new Error(`A member named "${cleanName}" is already in this group.`);
    }

    const tempUid = `member_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const newMember: GroupMember = {
        uid: tempUid,
        displayName: cleanName,
        email: '',
        joinedAt: Date.now(),
        upiId: upiId?.trim() || null,
        role: 'member',
    };

    const updatedMembers = [...(group.members || []), newMember];
    const updatedUids = [...(group.memberUids || []), tempUid];

    await updateDoc(groupRef, {
        members: updatedMembers,
        memberUids: updatedUids,
        updatedAt: serverTimestamp(),
    });

    return newMember;
};

/**
 * Formats a clean WhatsApp settlement summary for Cloud Groups.
 * Contains only total spend and who owes whom — no personal email or user IDs.
 */
export const formatCloudGroupSettlementSummary = (
    groupName: string,
    currencySymbol: string,
    totalSpent: number,
    balances: MemberBalance[]
): string => {
    let msg = `*${groupName} — Split Summary*\n`;
    msg += `Total Group Spend: ${currencySymbol}${totalSpent.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n\n`;

    if (!balances.length) {
        msg += `All settled up! Nobody owes anything.`;
    } else {
        msg += `*Who Owes Whom:*\n`;
        for (const b of balances) {
            msg += `• *${b.fromName}* owes *${b.toName}*: ${currencySymbol}${b.amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\n`;
        }
        msg += `\nAll other balances are settled.`;
    }

    return msg;
};

export const kickGroupMember = async (
    groupId: string,
    targetUid: string,
    actingUser?: { uid: string; displayName: string; email: string }
): Promise<void> => {
    const db = getRequiredDb();
    const user = getCurrentUser(actingUser);
    const groupRef = doc(db, 'groups', groupId);
    const snap = await getDoc(groupRef);
    if (!snap.exists()) throw new Error('Group not found.');
    const group = snap.data() as Group;

    if (!isUserGroupAdmin(group, user.uid)) {
        throw new Error('Only group admins can kick members.');
    }
    if (group.createdBy === targetUid) {
        throw new Error('The group creator cannot be removed from the group.');
    }
    if (targetUid === user.uid) {
        throw new Error('You cannot kick yourself. Use "Leave Group" instead.');
    }

    const targetMember = group.members.find(m => m.uid === targetUid);
    const targetEmail = targetMember?.email?.trim().toLowerCase();

    const updatedMembers = group.members.filter(m => m.uid !== targetUid);
    const updatedUids = (group.memberUids || []).filter(u => u !== targetUid);
    const updatedEmails = targetEmail
        ? (group.memberEmails || []).filter(e => e.trim().toLowerCase() !== targetEmail)
        : group.memberEmails || [];
    const updatedAdmins = (group.admins || []).filter(u => u !== targetUid);

    await updateDoc(groupRef, {
        members: updatedMembers,
        memberUids: updatedUids,
        memberEmails: updatedEmails,
        admins: updatedAdmins,
        updatedAt: serverTimestamp(),
    });
};

export const banGroupMember = async (
    groupId: string,
    targetUid: string,
    reason?: string,
    actingUser?: { uid: string; displayName: string; email: string }
): Promise<void> => {
    const db = getRequiredDb();
    const user = getCurrentUser(actingUser);
    const groupRef = doc(db, 'groups', groupId);
    const snap = await getDoc(groupRef);
    if (!snap.exists()) throw new Error('Group not found.');
    const group = snap.data() as Group;

    if (!isUserGroupAdmin(group, user.uid)) {
        throw new Error('Only group admins can ban members.');
    }
    if (group.createdBy === targetUid) {
        throw new Error('The group creator cannot be banned.');
    }
    if (targetUid === user.uid) {
        throw new Error('You cannot ban yourself.');
    }

    const targetMember = group.members.find(m => m.uid === targetUid);
    const targetEmail = targetMember?.email?.trim().toLowerCase();

    const updatedMembers = group.members.filter(m => m.uid !== targetUid);
    const updatedUids = (group.memberUids || []).filter(u => u !== targetUid);
    const updatedEmails = targetEmail
        ? (group.memberEmails || []).filter(e => e.trim().toLowerCase() !== targetEmail)
        : group.memberEmails || [];
    const updatedAdmins = (group.admins || []).filter(u => u !== targetUid);

    const bannedRecord: BannedMember = {
        uid: targetUid,
        displayName: targetMember?.displayName || 'Member',
        email: targetEmail || undefined,
        bannedAt: Date.now(),
        bannedBy: user.uid,
        bannedByName: user.displayName || 'Admin',
        reason: reason?.trim() || undefined,
    };

    const existingBanned = (group.bannedMembers || []).filter(b => b.uid !== targetUid);

    await updateDoc(groupRef, {
        members: updatedMembers,
        memberUids: updatedUids,
        memberEmails: updatedEmails,
        admins: updatedAdmins,
        bannedUids: arrayUnion(targetUid),
        bannedMembers: [...existingBanned, bannedRecord],
        updatedAt: serverTimestamp(),
    });
};

export const unbanGroupMember = async (
    groupId: string,
    targetUid: string,
    actingUser?: { uid: string; displayName: string; email: string }
): Promise<void> => {
    const db = getRequiredDb();
    const user = getCurrentUser(actingUser);
    const groupRef = doc(db, 'groups', groupId);
    const snap = await getDoc(groupRef);
    if (!snap.exists()) throw new Error('Group not found.');
    const group = snap.data() as Group;

    if (!isUserGroupAdmin(group, user.uid)) {
        throw new Error('Only group admins can unban members.');
    }

    const updatedBannedUids = (group.bannedUids || []).filter(u => u !== targetUid);
    const updatedBannedMembers = (group.bannedMembers || []).filter(b => b.uid !== targetUid);

    await updateDoc(groupRef, {
        bannedUids: updatedBannedUids,
        bannedMembers: updatedBannedMembers,
        updatedAt: serverTimestamp(),
    });
};

export const setMemberAdminRole = async (
    groupId: string,
    targetUid: string,
    role: 'admin' | 'member',
    actingUser?: { uid: string; displayName: string; email: string }
): Promise<void> => {
    const db = getRequiredDb();
    const user = getCurrentUser(actingUser);
    const groupRef = doc(db, 'groups', groupId);
    const snap = await getDoc(groupRef);
    if (!snap.exists()) throw new Error('Group not found.');
    const group = snap.data() as Group;

    if (!isUserGroupAdmin(group, user.uid)) {
        throw new Error('Only group admins can promote or demote members.');
    }
    if (group.createdBy === targetUid && role !== 'admin') {
        throw new Error('The group creator must remain an admin.');
    }

    const updatedMembers = group.members.map(m => {
        if (m.uid === targetUid) {
            return { ...m, role };
        }
        return m;
    });

    const currentAdmins = new Set(group.admins || []);
    if (role === 'admin') {
        currentAdmins.add(targetUid);
    } else {
        currentAdmins.delete(targetUid);
    }

    await updateDoc(groupRef, {
        members: updatedMembers,
        admins: Array.from(currentAdmins),
        updatedAt: serverTimestamp(),
    });
};

export const updateGroupSettings = async (
    groupId: string,
    settings: Partial<GroupSettings>,
    actingUser?: { uid: string; displayName: string; email: string }
): Promise<void> => {
    const db = getRequiredDb();
    const user = getCurrentUser(actingUser);
    const groupRef = doc(db, 'groups', groupId);
    const snap = await getDoc(groupRef);
    if (!snap.exists()) throw new Error('Group not found.');
    const group = snap.data() as Group;

    if (!isUserGroupAdmin(group, user.uid)) {
        throw new Error('Only group admins can update group settings.');
    }

    const currentSettings = group.settings || {
        allowMemberAddExpense: true,
        allowMemberSettle: true,
        allowMemberInvite: true,
        onlyAdminCanDeleteExpense: false,
        onlyAdminCanEditExpense: false,
        onlyAdminCanEditGroup: true,
    };
    const newSettings: GroupSettings = {
        ...currentSettings,
        ...settings,
    };

    await updateDoc(groupRef, {
        settings: newSettings,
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

        const groups = Array.from(groupMap.values()).filter(g => !g.isDeleted);
        groups.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        return groups;
    } catch (e) {
        if (isFirestorePermissionDeniedError(e)) {
            logFirestorePermissionWarningOnce('getMyGroupsOnce');
        } else {
            console.warn('getMyGroupsOnce error:', e);
        }
        return [];
    }
};

export const getRecycleBinGroupsOnce = async (overrideUid?: string, overrideEmail?: string): Promise<Group[]> => {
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
        const now = Date.now();
        const FIFTEEN_DAYS_MS = 15 * 86400000;

        for (const snapshot of snapshots) {
            if (!snapshot || snapshot.empty) continue;
            for (const docSnap of snapshot.docs) {
                const data = docSnap.data() as any;
                if (!data.isDeleted) continue;

                const deletedAt = data.deletedAt?.toMillis?.() ?? (typeof data.deletedAt === 'number' ? data.deletedAt : 0);
                // If past 15 days, auto-prune permanently in background
                if (deletedAt && (now - deletedAt) > FIFTEEN_DAYS_MS) {
                    permanentlyDeleteGroup(docSnap.id, uid ? { uid, displayName: '', email: '' } : undefined).catch(() => {});
                    continue;
                }

                if (!groupMap.has(docSnap.id)) {
                    groupMap.set(docSnap.id, {
                        id: docSnap.id,
                        ...data,
                        members: deduplicateMembers(data.members || []),
                        createdAt: data.createdAt?.toMillis?.() ?? (typeof data.createdAt === 'number' ? data.createdAt : Date.now()),
                        updatedAt: data.updatedAt?.toMillis?.() ?? (typeof data.updatedAt === 'number' ? data.updatedAt : Date.now()),
                        deletedAt,
                    });
                }
            }
        }

        const deletedGroups = Array.from(groupMap.values());
        deletedGroups.sort((a, b) => (b.deletedAt || 0) - (a.deletedAt || 0));
        return deletedGroups;
    } catch (e) {
        if (isFirestorePermissionDeniedError(e)) {
            logFirestorePermissionWarningOnce('getRecycleBinGroupsOnce');
        } else {
            console.warn('getRecycleBinGroupsOnce error:', e);
        }
        return [];
    }
};

/**
 * Batch updates the user\'s display name across all groups they belong to.
 */
export const updateUserNameInAllGroups = async (userUid: string, newDisplayName: string): Promise<void> => {
    try {
        const db = getDb();
        if (!db || !userUid) return;
        const groupsSnap = await getDocs(query(collection(db, 'groups'), where('memberUids', 'array-contains', userUid)));
        if (groupsSnap.empty) return;

        const cleanName = newDisplayName.trim();
        if (!cleanName) return;

        const batch = writeBatch(db);
        for (const docSnap of groupsSnap.docs) {
            const data = docSnap.data() as any;
            if (Array.isArray(data.members)) {
                let changed = false;
                const updatedMembers = data.members.map((m: GroupMember) => {
                    if (m.uid === userUid && m.displayName !== cleanName) {
                        changed = true;
                        return { ...m, displayName: cleanName };
                    }
                    return m;
                });
                if (changed) {
                    batch.update(docSnap.ref, { members: updatedMembers, updatedAt: serverTimestamp() });
                }
            }
        }
        await batch.commit();
    } catch (e) {
        console.warn('updateUserNameInAllGroups warning:', e);
    }
};

export const updateUserUpiInAllGroups = async (userUid: string, newUpiId: string): Promise<void> => {
    try {
        const db = getDb();
        if (!db || !userUid) return;
        const groupsSnap = await getDocs(query(collection(db, 'groups'), where('memberUids', 'array-contains', userUid)));
        if (groupsSnap.empty) return;

        const batch = writeBatch(db);
        for (const docSnap of groupsSnap.docs) {
            const data = docSnap.data() as any;
            if (Array.isArray(data.members)) {
                let changed = false;
                const updatedMembers = data.members.map((m: GroupMember) => {
                    if (m.uid === userUid) {
                        changed = true;
                        return { ...m, upiId: newUpiId.trim() || null };
                    }
                    return m;
                });
                if (changed) {
                    batch.update(docSnap.ref, { members: updatedMembers, updatedAt: serverTimestamp() });
                }
            }
        }
        await batch.commit();
    } catch (e) {
        console.warn('updateUserUpiInAllGroups warning:', e);
    }
};

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const checkedGroupsForInactivity = new Set<string>();

export const checkAndMoveInactiveGroupsToRecycleBin = async (groups: Group[]): Promise<void> => {
    try {
        const db = getDb();
        if (!db || !groups || groups.length === 0) return;
        const now = Date.now();

        for (const grp of groups) {
            if ((grp as any).isDeleted || checkedGroupsForInactivity.has(grp.id)) continue;
            checkedGroupsForInactivity.add(grp.id);

            const lastActivity = (grp as any).updatedAt || grp.createdAt || 0;
            if (lastActivity && (now - lastActivity) > THIRTY_DAYS_MS) {
                const groupRef = doc(db, 'groups', grp.id);
                await updateDoc(groupRef, {
                    isDeleted: true,
                    deletedAt: Date.now(),
                    deletedBy: 'system_inactivity_30d',
                    deletedReason: 'Moved to Recycle Bin due to 30 days of inactivity',
                    updatedAt: serverTimestamp(),
                });

                for (const member of grp.members || []) {
                    if (!member.uid) continue;
                    try {
                        await addDoc(collection(db, 'group_notifications'), {
                            groupId: grp.id,
                            groupName: grp.name,
                            fromUid: 'system',
                            fromName: 'CleverSplit',
                            toUid: member.uid,
                            toName: member.displayName || 'Member',
                            amount: 0,
                            type: 'GROUP_MOVED_TO_RECYCLE_BIN',
                            note: `Group "${grp.name}" was moved to the Recycle Bin due to 30 days of inactivity. You can restore it from the Recycle Bin within 15 days.`,
                            read: false,
                            createdAt: serverTimestamp(),
                        });
                    } catch (nErr) {
                        console.warn('Inactivity notification warning for member:', member.uid, nErr);
                    }
                }
            }
        }
    } catch (e) {
        console.warn('checkAndMoveInactiveGroupsToRecycleBin error:', e);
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
            const list = Array.from(groupMap.values()).filter(g => !g.isDeleted);
            list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
            callback(list);
            checkAndMoveInactiveGroupsToRecycleBin(Array.from(groupMap.values())).catch(() => {});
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
                if (isFirestorePermissionDeniedError(error)) {
                    logFirestorePermissionWarningOnce('Groups UID listener');
                } else {
                    console.warn('Groups UID listener warning:', error);
                }
            });
            unsubs.push(unsubUid);
        }

        if (email) {
            const qEmail = query(collection(db, 'groups'), where('memberEmails', 'array-contains', email));
            const unsubEmail = onSnapshot(qEmail, processSnapshot, error => {
                if (isFirestorePermissionDeniedError(error)) {
                    logFirestorePermissionWarningOnce('Groups Email listener');
                } else {
                    console.warn('Groups Email listener warning:', error);
                }
            });
            unsubs.push(unsubEmail);
        }

        return () => {
            unsubs.forEach(u => u());
        };
    } catch (e) {
        if (isFirestorePermissionDeniedError(e)) {
            logFirestorePermissionWarningOnce('subscribeToMyGroups');
        } else {
            console.warn('subscribeToMyGroups error:', e);
        }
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
                if (isFirestorePermissionDeniedError(error)) {
                    logFirestorePermissionWarningOnce('Expenses listener');
                } else {
                    console.warn('Expenses listener warning:', error);
                }
            }
        );
    } catch (e) {
        if (isFirestorePermissionDeniedError(e)) {
            logFirestorePermissionWarningOnce('subscribeToGroupExpenses');
        } else {
            console.warn('subscribeToGroupExpenses error:', e);
        }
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
    receiptImage?: string,
    createdByUser?: { uid: string; displayName: string; email: string },
    categoryIcon?: string,
    categoryColor?: string
): Promise<GroupExpense> => {
    const db = getRequiredDb();
    const user = getCurrentUser(paidByUser);
    const creator = createdByUser || (paidByUser ? getCurrentUser() : user);
    const perPersonAmount = parseFloat((amount / splitAmong.length).toFixed(2));
    const remainder = parseFloat((amount - perPersonAmount * splitAmong.length).toFixed(2));

    const splits: ExpenseSplit[] = splitAmong.map((member, index) => ({
        uid: member.uid,
        displayName: member.displayName,
        amount: index === 0 ? perPersonAmount + remainder : perPersonAmount,
        isPaid: member.uid === user.uid,
    }));

    let processedCategoryIcon = categoryIcon;
    if (processedCategoryIcon && isCustomIcon(processedCategoryIcon)) {
        processedCategoryIcon = await compressCategoryIconForFirestore(processedCategoryIcon);
    }

    const expenseData = {
        groupId,
        title: sanitizeText(title.trim()),
        amount,
        paidBy: user.uid,
        paidByName: user.displayName || 'You',
        ...(creator && creator.uid !== user.uid ? {
            createdBy: creator.uid,
            createdByName: creator.displayName || 'Member',
        } : {}),
        splits,
        category,
        ...(processedCategoryIcon ? { categoryIcon: processedCategoryIcon } : {}),
        ...(categoryColor ? { categoryColor } : {}),
        createdAt: serverTimestamp(),
        ...(note ? { note: sanitizeText(note.trim()) } : {}),
        ...(receiptImage ? { receiptImage } : {}),
    };

    const docRef = await addDoc(collection(db, 'groups', groupId, 'expenses'), expenseData);

    await updateDoc(doc(db, 'groups', groupId), {
        totalExpenses: increment(amount),
        updatedAt: serverTimestamp(),
    });

    return { id: docRef.id, ...expenseData, createdAt: Date.now() } as unknown as GroupExpense;
};

export const updateGroupExpense = async (
    groupId: string,
    expenseId: string,
    updates: {
        title: string;
        amount: number;
        category: string;
        categoryIcon?: string;
        categoryColor?: string;
        splitAmong: GroupMember[];
        note?: string;
        paidByUser?: { uid: string; displayName: string; email: string };
        receiptImage?: string | null;
    },
    actingUser?: { uid: string; displayName: string; email: string }
): Promise<GroupExpense> => {
    const db = getRequiredDb();
    const user = getCurrentUser(actingUser);
    const expenseRef = doc(db, 'groups', groupId, 'expenses', expenseId);
    const expenseSnap = await getDoc(expenseRef);
    if (!expenseSnap.exists()) throw new Error('Expense not found.');

    const oldData = expenseSnap.data() as any;
    const groupSnap = await getDoc(doc(db, 'groups', groupId));
    const groupData = groupSnap.data() as Group | undefined;

    const isAdmin = isUserGroupAdmin(groupData, user.uid);
    const isPayerOrCreator = oldData.paidBy === user.uid || oldData.createdBy === user.uid;

    if (!isAdmin && !isPayerOrCreator) {
        throw new Error('You do not have permission to edit this expense.');
    }

    if (!isAdmin && groupData?.settings?.onlyAdminCanEditExpense) {
        throw new Error('Only group admins are permitted to edit expenses in this group.');
    }

    const payer = updates.paidByUser || { uid: oldData.paidBy, displayName: oldData.paidByName };
    const perPersonAmount = parseFloat((updates.amount / updates.splitAmong.length).toFixed(2));
    const remainder = parseFloat((updates.amount - perPersonAmount * updates.splitAmong.length).toFixed(2));

    // Preserve existing split paid status where possible
    const oldSplitsMap = new Map<string, boolean>();
    if (Array.isArray(oldData.splits)) {
        oldData.splits.forEach((s: any) => oldSplitsMap.set(s.uid, !!s.isPaid));
    }

    const newSplits: ExpenseSplit[] = updates.splitAmong.map((member, index) => ({
        uid: member.uid,
        displayName: member.displayName,
        amount: index === 0 ? perPersonAmount + remainder : perPersonAmount,
        isPaid: member.uid === payer.uid ? true : (oldSplitsMap.get(member.uid) ?? false),
    }));

    let processedCategoryIcon = updates.categoryIcon;
    if (processedCategoryIcon && isCustomIcon(processedCategoryIcon)) {
        processedCategoryIcon = await compressCategoryIconForFirestore(processedCategoryIcon);
    }

    const expenseUpdates: any = {
        title: sanitizeText(updates.title.trim()),
        amount: updates.amount,
        category: updates.category,
        ...(processedCategoryIcon !== undefined ? { categoryIcon: processedCategoryIcon } : {}),
        ...(updates.categoryColor !== undefined ? { categoryColor: updates.categoryColor } : {}),
        paidBy: payer.uid,
        paidByName: payer.displayName,
        splits: newSplits,
        updatedAt: serverTimestamp(),
        note: updates.note ? sanitizeText(updates.note.trim()) : '',
    };

    if (updates.receiptImage !== undefined) {
        expenseUpdates.receiptImage = updates.receiptImage;
    }

    await updateDoc(expenseRef, expenseUpdates);

    const amountDiff = updates.amount - (oldData.amount || 0);
    if (Math.abs(amountDiff) > 0.001) {
        await updateDoc(doc(db, 'groups', groupId), {
            totalExpenses: increment(amountDiff),
            updatedAt: serverTimestamp(),
        });
    } else {
        await updateDoc(doc(db, 'groups', groupId), {
            updatedAt: serverTimestamp(),
        });
    }

    return {
        id: expenseId,
        ...oldData,
        ...expenseUpdates,
        splits: newSplits,
        updatedAt: Date.now(),
    } as unknown as GroupExpense;
};

export const deleteGroupExpense = async (
    groupId: string, 
    expenseId: string, 
    amount: number, 
    isSettlement?: boolean,
    actingUser?: { uid: string; displayName: string; email: string }
) => {
    const db = getRequiredDb();
    if (actingUser) {
        const user = getCurrentUser(actingUser);
        const groupSnap = await getDoc(doc(db, 'groups', groupId));
        const groupData = groupSnap.data() as Group | undefined;
        const expenseSnap = await getDoc(doc(db, 'groups', groupId, 'expenses', expenseId));
        if (expenseSnap.exists()) {
            const expData = expenseSnap.data() as any;
            const isAdmin = isUserGroupAdmin(groupData, user.uid);
            const isCreatorOrPayer = expData.paidBy === user.uid || expData.createdBy === user.uid;
            if (!isAdmin && !isCreatorOrPayer) {
                throw new Error('Only admins or the creator/payer can delete this expense.');
            }
            if (!isAdmin && groupData?.settings?.onlyAdminCanDeleteExpense) {
                throw new Error('Only admins are permitted to delete expenses in this group.');
            }
        }
    }
    await deleteDoc(doc(db, 'groups', groupId, 'expenses', expenseId));
    if (!isSettlement) {
        await updateDoc(doc(db, 'groups', groupId), {
            totalExpenses: increment(-amount),
            updatedAt: serverTimestamp(),
        });
    } else {
        await updateDoc(doc(db, 'groups', groupId), {
            updatedAt: serverTimestamp(),
        });
    }
};

export const setExpenseSplitSettled = async (
    groupId: string, 
    expenseId: string, 
    memberUid: string, 
    isPaid: boolean = true
) => {
    const db = getRequiredDb();
    const expenseRef = doc(db, 'groups', groupId, 'expenses', expenseId);
    const expenseSnap = await getDoc(expenseRef);
    if (!expenseSnap.exists()) throw new Error('Expense not found.');

    const splits: ExpenseSplit[] = (expenseSnap.data() as any).splits;
    const updatedSplits = splits.map(s =>
        s.uid === memberUid ? { ...s, isPaid } : s,
    );

    await updateDoc(expenseRef, { 
        splits: updatedSplits,
        updatedAt: serverTimestamp(),
    });
};

export const settleExpenseSplit = async (groupId: string, expenseId: string, memberUid: string) => {
    return setExpenseSplitSettled(groupId, expenseId, memberUid, true);
};

export const recordGroupSettlement = async (
    groupId: string,
    fromMember: { uid: string; displayName: string },
    toMember: { uid: string; displayName: string },
    amount: number,
    note?: string,
    recordedByUser?: { uid: string; displayName: string; email: string },
    receiptImage?: string
): Promise<GroupExpense> => {
    const db = getRequiredDb();
    const user = getCurrentUser(recordedByUser);
    const safeAmount = parseFloat(amount.toFixed(2));

    const splits: ExpenseSplit[] = [
        {
            uid: toMember.uid,
            displayName: toMember.displayName,
            amount: safeAmount,
            isPaid: false,
        }
    ];

    // If recorded by receiver (toMember), they already acknowledge receipt -> CONFIRMED
    // If recorded by payer (fromMember) or other member -> PENDING receiver confirmation
    const isRecordedByReceiver = user.uid === toMember.uid;
    const settlementStatus: SettlementStatus = isRecordedByReceiver ? 'CONFIRMED' : 'PENDING';

    // Duplicate protection: If this is a PENDING settlement, check if an identical or pending settlement
    // already exists between fromMember and toMember to prevent multi-click duplicate spam
    if (!isRecordedByReceiver) {
        try {
            const pendingQuery = query(
                collection(db, 'groups', groupId, 'expenses'),
                where('isSettlement', '==', true),
                where('settlementStatus', '==', 'PENDING'),
                where('paidBy', '==', fromMember.uid)
            );
            const pendingSnap = await withTimeout(
                getDocs(pendingQuery),
                8000,
                'Checking existing settlements'
            );
            const existingDuplicate = pendingSnap.docs.find(d => {
                const data = d.data();
                return data.splits?.[0]?.uid === toMember.uid;
            });

            if (existingDuplicate) {
                const existingData = existingDuplicate.data();
                // If the user attached a receipt that was missing, update it
                if (receiptImage && !existingData.receiptImage) {
                    await updateDoc(existingDuplicate.ref, {
                        receiptImage,
                        updatedAt: serverTimestamp(),
                    });
                }
                // Return the existing pending settlement instead of creating a duplicate document!
                return {
                    id: existingDuplicate.id,
                    ...existingData,
                    ...(receiptImage ? { receiptImage } : {}),
                    createdAt: existingData.createdAt?.toMillis?.() || Date.now(),
                } as unknown as GroupExpense;
            }
        } catch (checkErr) {
            console.warn('Warning during duplicate settlement check, proceeding:', checkErr);
        }
    }

    const expenseData = {
        groupId,
        title: `Settlement • ${fromMember.displayName} paid ${toMember.displayName}`,
        amount: safeAmount,
        paidBy: fromMember.uid,
        paidByName: fromMember.displayName,
        splits,
        category: 'Settlement',
        isSettlement: true,
        settlementStatus,
        ...(isRecordedByReceiver ? {
            settlementConfirmedBy: user.uid,
            settlementConfirmedByName: user.displayName || toMember.displayName,
            settlementConfirmedAt: Date.now(),
        } : {}),
        createdAt: serverTimestamp(),
        ...(note && note.trim().length > 0 ? { note: note.trim() } : {}),
        ...(receiptImage ? { receiptImage } : {}),
    };

    const docRef = await withTimeout(
        addDoc(collection(db, 'groups', groupId, 'expenses'), expenseData),
        12000,
        'Recording settlement timed out.'
    );

    await updateDoc(doc(db, 'groups', groupId), {
        updatedAt: serverTimestamp(),
    });

    return { id: docRef.id, ...expenseData, createdAt: Date.now() } as unknown as GroupExpense;
};

export const confirmGroupSettlement = async (
    groupId: string,
    expenseId: string,
    confirmerUser?: { uid: string; displayName: string; email: string }
): Promise<GroupExpense> => {
    const db = getRequiredDb();
    const user = getCurrentUser(confirmerUser);
    const expenseRef = doc(db, 'groups', groupId, 'expenses', expenseId);
    const snap = await getDoc(expenseRef);
    if (!snap.exists()) throw new Error('Settlement record not found.');

    const data = snap.data() as any;
    if (!data.isSettlement) throw new Error('Target expense is not a settlement.');

    const groupSnap = await getDoc(doc(db, 'groups', groupId));
    const groupData = groupSnap.data() as Group | undefined;
    const isAdmin = isUserGroupAdmin(groupData, user.uid);

    // Only the receiver (toMember) OR an admin can confirm receipt
    const receiverUid = data.splits?.[0]?.uid;
    if (receiverUid && receiverUid !== user.uid && !isAdmin) {
        throw new Error('Only the recipient of this settlement or a group admin can confirm receipt.');
    }

    const updates = {
        settlementStatus: 'CONFIRMED' as SettlementStatus,
        settlementConfirmedBy: user.uid,
        settlementConfirmedByName: isAdmin && receiverUid !== user.uid ? `${user.displayName || 'Admin'} (Admin)` : (user.displayName || 'Receiver'),
        settlementConfirmedAt: Date.now(),
        updatedAt: serverTimestamp(),
    };

    await updateDoc(expenseRef, updates);

    // Auto-resolve any sibling duplicate PENDING settlements between this payer and receiver
    // so they do not stay dangling or prompt rejection notifications
    const payerUid = data.paidBy;
    if (payerUid && receiverUid) {
        try {
            const siblingQuery = query(
                collection(db, 'groups', groupId, 'expenses'),
                where('isSettlement', '==', true),
                where('settlementStatus', '==', 'PENDING'),
                where('paidBy', '==', payerUid)
            );
            const siblingSnap = await getDocs(siblingQuery);
            for (const docSnap of siblingSnap.docs) {
                if (docSnap.id === expenseId) continue;
                const sibData = docSnap.data();
                if (sibData.splits?.[0]?.uid === receiverUid) {
                    await updateDoc(docSnap.ref, {
                        settlementStatus: 'CANCELLED' as SettlementStatus,
                        note: sibData.note ? `${sibData.note} (Auto-resolved by confirmed settlement)` : 'Auto-resolved: Debt settled by confirmed payment',
                        updatedAt: serverTimestamp(),
                    });
                }
            }
        } catch (sibErr) {
            console.warn('Error resolving sibling settlements:', sibErr);
        }
    }

    await updateDoc(doc(db, 'groups', groupId), {
        updatedAt: serverTimestamp(),
    });

    return { id: snap.id, ...data, ...updates } as unknown as GroupExpense;
};

export const declineGroupSettlement = async (
    groupId: string,
    expenseId: string,
    reason?: string,
    declinerUser?: { uid: string; displayName: string; email: string }
): Promise<GroupExpense> => {
    const db = getRequiredDb();
    const user = getCurrentUser(declinerUser);
    const expenseRef = doc(db, 'groups', groupId, 'expenses', expenseId);
    const snap = await getDoc(expenseRef);
    if (!snap.exists()) throw new Error('Settlement record not found.');

    const data = snap.data() as any;
    if (!data.isSettlement) throw new Error('Target expense is not a settlement.');

    if (data.settlementStatus === 'CANCELLED') {
        throw new Error('This settlement claim was already auto-resolved because the debt was cleared.');
    }
    if (data.settlementStatus === 'CONFIRMED') {
        throw new Error('This settlement has already been confirmed.');
    }

    const groupSnap = await getDoc(doc(db, 'groups', groupId));
    const groupData = groupSnap.data() as Group | undefined;
    const isAdmin = isUserGroupAdmin(groupData, user.uid);

    const receiverUid = data.splits?.[0]?.uid;
    const payerUid = data.paidBy;
    if (receiverUid !== user.uid && payerUid !== user.uid && !isAdmin) {
        throw new Error('Only parties involved in this settlement or a group admin can decline it.');
    }

    const updates = {
        settlementStatus: 'DECLINED' as SettlementStatus,
        settlementDeclinedBy: user.uid,
        settlementDeclinedByName: isAdmin && receiverUid !== user.uid && payerUid !== user.uid ? `${user.displayName || 'Admin'} (Admin)` : (user.displayName || 'Recipient'),
        settlementDeclinedAt: Date.now(),
        ...(reason && reason.trim().length > 0 ? { declineReason: reason.trim() } : {}),
        updatedAt: serverTimestamp(),
    };

    await updateDoc(expenseRef, updates);

    await updateDoc(doc(db, 'groups', groupId), {
        updatedAt: serverTimestamp(),
    });

    return { id: snap.id, ...data, ...updates } as unknown as GroupExpense;
};

// ─── Balance Calculation ─────────────────────────────────────────

export const calculateGroupBalances = (expenses: GroupExpense[]): MemberBalance[] => {
    const net: Record<string, Record<string, number>> = {};
    const names: Record<string, string> = {};

    for (const expense of expenses) {
        // Exclude pending, declined, or cancelled settlements from debt deductions
        if (expense.isSettlement && (expense.settlementStatus === 'PENDING' || expense.settlementStatus === 'DECLINED' || expense.settlementStatus === 'CANCELLED')) {
            continue;
        }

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
        // Exclude pending, declined, or cancelled settlements from debt deductions
        if (expense.isSettlement && (expense.settlementStatus === 'PENDING' || expense.settlementStatus === 'DECLINED' || expense.settlementStatus === 'CANCELLED')) {
            continue;
        }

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
    actualExpense: number;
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
            actualExpense: 0,
            netBalance: 0,
            categories: [],
        };
    }

    const memberCatMap: Record<string, Record<string, { amount: number; count: number }>> = {};

    for (const exp of expenses) {
        // Exclude pending, declined, or cancelled settlements from spending summary
        if (exp.isSettlement && (exp.settlementStatus === 'PENDING' || exp.settlementStatus === 'DECLINED' || exp.settlementStatus === 'CANCELLED')) {
            continue;
        }

        if (!summaryMap[exp.paidBy]) {
            summaryMap[exp.paidBy] = {
                uid: exp.paidBy,
                displayName: exp.paidByName,
                totalPaid: 0,
                totalShare: 0,
                actualExpense: 0,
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
                    actualExpense: 0,
                    netBalance: 0,
                    categories: [],
                };
            }
            summaryMap[split.uid].totalShare += split.amount;
            if (!exp.isSettlement) {
                summaryMap[split.uid].actualExpense += split.amount;
            }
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
        const actualExpense = parseFloat(m.actualExpense.toFixed(2));
        const netBalance = parseFloat((totalPaid - totalShare).toFixed(2));

        return {
            ...m,
            totalPaid,
            totalShare,
            actualExpense,
            netBalance,
            categories,
        };
    });

    return result.sort((a, b) => b.totalPaid - a.totalPaid);
};

// ─── Group Settlement Notifications & Spam Restriction ───────

const NOTIFICATION_COOLDOWN_MS = 120_000; // 2 minutes (120 seconds)
const localNotificationCooldownCache = new Map<string, number>();

export const sendGroupNotification = async (
    params: {
        groupId: string;
        groupName: string;
        toUid: string;
        toName: string;
        amount: number;
        type: GroupNotification['type'];
        note?: string;
    },
    senderUser?: { uid: string; displayName: string; email: string }
): Promise<void> => {
    const db = getRequiredDb();
    const user = getCurrentUser(senderUser);
    const { groupId, groupName, toUid, toName, amount, type, note } = params;

    if (!toUid || toUid === user.uid) {
        // Do not notify oneself
        return;
    }

    const now = Date.now();
    const cacheKey = `${groupId}_${user.uid}_${toUid}`;
    const lastSent = localNotificationCooldownCache.get(cacheKey);

    // Enforce cooldown primarily for requests/claims (reminders and recorded claims)
    const shouldEnforceCooldown = type === 'SETTLEMENT_REMINDER' || type === 'SETTLEMENT_RECORDED';

    if (shouldEnforceCooldown && lastSent && (now - lastSent) < NOTIFICATION_COOLDOWN_MS) {
        const remainingSeconds = Math.ceil((NOTIFICATION_COOLDOWN_MS - (now - lastSent)) / 1000);
        throw new Error(`Spam protection: Please wait ${remainingSeconds}s before notifying ${toName} again.`);
    }

    // Verify recent notifications in Firestore to enforce cooldown across restarts
    if (shouldEnforceCooldown) {
        try {
            const notifRef = collection(db, 'group_notifications');
            const recentQuery = query(notifRef, where('fromUid', '==', user.uid));
            const snapshot = await withTimeout(getDocs(recentQuery), 5000, 'Checking cooldown').catch(() => null);

            if (snapshot && !snapshot.empty) {
                for (const docSnap of snapshot.docs) {
                    const data = docSnap.data();
                    if (data.toUid === toUid && data.groupId === groupId && data.type === type) {
                        const createdTime = data.createdAt?.toMillis?.() ?? (typeof data.createdAt === 'number' ? data.createdAt : 0);
                        if (createdTime && (now - createdTime) < NOTIFICATION_COOLDOWN_MS) {
                            const remainingSeconds = Math.ceil((NOTIFICATION_COOLDOWN_MS - (now - createdTime)) / 1000);
                            localNotificationCooldownCache.set(cacheKey, createdTime);
                            throw new Error(`Spam protection: Please wait ${remainingSeconds}s before notifying ${toName} again.`);
                        }
                    }
                }
            }
        } catch (e: any) {
            if (e?.message?.includes?.('Spam protection')) {
                throw e;
            }
        }
    }

    const newNotifDoc = {
        groupId,
        groupName,
        fromUid: user.uid,
        fromName: user.displayName || 'A group member',
        toUid,
        toName,
        amount,
        type,
        note: note || '',
        createdAt: serverTimestamp(),
        read: false,
    };

    await addDoc(collection(db, 'group_notifications'), newNotifDoc);
    localNotificationCooldownCache.set(cacheKey, now);
};

export const subscribeToMyGroupNotifications = (
    currentUserId: string,
    callback: (notif: GroupNotification) => void
): (() => void) => {
    try {
        const db = getDb();
        const authUser = getFirebaseAuth()?.currentUser;
        if (!db || !currentUserId || !authUser) return () => {};

        const startTime = Date.now();
        const notifRef = collection(db, 'group_notifications');
        const q = query(notifRef, where('toUid', '==', currentUserId));

        const unsub = onSnapshot(
            q,
            (snapshot) => {
                snapshot.docChanges().forEach((change) => {
                    if (change.type === 'added') {
                        const data = change.doc.data() as any;
                        const createdMillis = data.createdAt?.toMillis?.() ?? (typeof data.createdAt === 'number' ? data.createdAt : 0);
                        // Deliver if created after subscription started or unread within the last 15 minutes
                        if (createdMillis > (startTime - 60_000) || (!data.read && createdMillis > (Date.now() - 900_000))) {
                            callback({
                                id: change.doc.id,
                                ...data,
                                createdAt: createdMillis,
                            });
                        }
                    }
                });
            },
            (err: any) => {
                if (isFirestorePermissionDeniedError(err)) {
                    logFirestorePermissionWarningOnce('Notifications listener');
                } else {
                    console.warn('subscribeToMyGroupNotifications error:', err);
                }
            }
        );

        return unsub;
    } catch (e) {
        if (isFirestorePermissionDeniedError(e)) {
            logFirestorePermissionWarningOnce('subscribeToMyGroupNotifications');
        } else {
            console.warn('subscribeToMyGroupNotifications init error:', e);
        }
        return () => {};
    }
};

export const markGroupNotificationAsRead = async (notificationId: string): Promise<void> => {
    try {
        const db = getDb();
        if (!db || !notificationId) return;
        await updateDoc(doc(db, 'group_notifications', notificationId), {
            read: true,
        });
    } catch (e) {
        console.warn('markGroupNotificationAsRead error:', e);
    }
};