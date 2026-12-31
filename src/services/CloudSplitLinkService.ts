// src/services/CloudSplitLinkService.ts
// Persists links between Cloud CleverSplit (Firestore) expenses/settlements/splits
// and local SQLite personal finance transactions so edits, unlinks, and deletes
// stay balanced without creating duplicate or orphaned deductions.
import AsyncStorage from '@react-native-async-storage/async-storage';

export const CLOUD_SPLIT_LINKS_STORAGE_KEY = '@cloud_split_tx_links_v1';

export type CloudSplitLinkKind = 'EXPENSE' | 'SETTLEMENT' | 'SPLIT_SETTLED';

export interface CloudSplitTxLinkSlice {
    txId: number;
    accountId: number;
    amount: number;
}

export interface CloudSplitTxLink {
    txId: number;
    accountId: number;
    categoryId?: number | null;
    kind: CloudSplitLinkKind;
    mode?: 'FULL_AMOUNT' | 'SHARE_ONLY';
    amount: number;
    /** Additional linked transactions when a single cloud expense/import is split across multiple accounts. */
    extraLinks?: CloudSplitTxLinkSlice[];
    updatedAt: number;
}

export type CloudSplitLinksMap = Record<string, CloudSplitTxLink>;

export const buildCloudExpenseLinkKey = (groupId: string, expenseId: string): string =>
    `expense:${groupId}:${expenseId}`;

export const buildCloudSettlementLinkKey = (groupId: string, settlementId: string): string =>
    `settlement:${groupId}:${settlementId}`;

export const buildCloudSplitSettledLinkKey = (
    groupId: string,
    expenseId: string,
    memberUid: string
): string => `split:${groupId}:${expenseId}:${memberUid}`;

const parseLinks = (raw: string | null): CloudSplitLinksMap => {
    if (!raw) return {};
    try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as CloudSplitLinksMap;
        }
    } catch {
        // Ignore malformed cache and recover with empty map
    }
    return {};
};

export const getCloudSplitLinks = async (): Promise<CloudSplitLinksMap> => {
    try {
        const raw = await AsyncStorage.getItem(CLOUD_SPLIT_LINKS_STORAGE_KEY);
        return parseLinks(raw);
    } catch {
        return {};
    }
};

export const getCloudSplitLink = async (key: string): Promise<CloudSplitTxLink | null> => {
    const map = await getCloudSplitLinks();
    return map[key] ?? null;
};

export const setCloudSplitLink = async (key: string, link: CloudSplitTxLink): Promise<CloudSplitLinksMap> => {
    const map = await getCloudSplitLinks();
    map[key] = link;
    await AsyncStorage.setItem(CLOUD_SPLIT_LINKS_STORAGE_KEY, JSON.stringify(map));
    return map;
};

export const removeCloudSplitLink = async (key: string): Promise<CloudSplitLinksMap> => {
    const map = await getCloudSplitLinks();
    if (key in map) {
        delete map[key];
        await AsyncStorage.setItem(CLOUD_SPLIT_LINKS_STORAGE_KEY, JSON.stringify(map));
    }
    return map;
};

export const removeCloudSplitLinksByKeys = async (keys: string[]): Promise<CloudSplitLinksMap> => {
    if (!keys.length) return getCloudSplitLinks();
    const map = await getCloudSplitLinks();
    let changed = false;
    for (const key of keys) {
        if (key in map) {
            delete map[key];
            changed = true;
        }
    }
    if (changed) {
        await AsyncStorage.setItem(CLOUD_SPLIT_LINKS_STORAGE_KEY, JSON.stringify(map));
    }
    return map;
};

export const getCloudExpenseRelatedLinks = async (
    groupId: string,
    expenseId: string
): Promise<{ key: string; link: CloudSplitTxLink }[]> => {
    const map = await getCloudSplitLinks();
    const expenseKey = buildCloudExpenseLinkKey(groupId, expenseId);
    const settlementKey = buildCloudSettlementLinkKey(groupId, expenseId);
    const splitPrefix = `split:${groupId}:${expenseId}:`;
    const matched: { key: string; link: CloudSplitTxLink }[] = [];

    for (const [key, link] of Object.entries(map)) {
        if (key === expenseKey || key === settlementKey || key.startsWith(splitPrefix)) {
            matched.push({ key, link });
        }
    }
    return matched;
};
