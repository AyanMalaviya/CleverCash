import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    buildCloudExpenseLinkKey,
    buildCloudSettlementLinkKey,
    buildCloudSplitSettledLinkKey,
    CLOUD_SPLIT_LINKS_STORAGE_KEY,
    getCloudExpenseRelatedLinks,
    getCloudSplitLink,
    getCloudSplitLinks,
    removeCloudSplitLink,
    removeCloudSplitLinksByKeys,
    setCloudSplitLink,
} from '../../src/services/CloudSplitLinkService';

describe('CloudSplitLinkService', () => {
    beforeEach(async () => {
        await AsyncStorage.clear();
    });

    it('stores, reads, updates, and removes cloud split links', async () => {
        const expKey = buildCloudExpenseLinkKey('g1', 'e1');
        const settleKey = buildCloudSettlementLinkKey('g1', 's1');
        const splitKey = buildCloudSplitSettledLinkKey('g1', 'e1', 'u2');

        await setCloudSplitLink(expKey, {
            txId: 101,
            accountId: 10,
            categoryId: 2,
            kind: 'EXPENSE',
            mode: 'FULL_AMOUNT',
            amount: 1200,
            updatedAt: 1000,
        });
        await setCloudSplitLink(settleKey, {
            txId: 102,
            accountId: 10,
            kind: 'SETTLEMENT',
            amount: 300,
            updatedAt: 1001,
        });
        await setCloudSplitLink(splitKey, {
            txId: 103,
            accountId: 11,
            kind: 'SPLIT_SETTLED',
            amount: 600,
            updatedAt: 1002,
        });

        expect(await getCloudSplitLink(expKey)).toMatchObject({ txId: 101, accountId: 10, mode: 'FULL_AMOUNT' });
        expect(Object.keys(await getCloudSplitLinks())).toHaveLength(3);

        await removeCloudSplitLink(settleKey);
        expect(await getCloudSplitLink(settleKey)).toBeNull();
        expect(Object.keys(await getCloudSplitLinks())).toHaveLength(2);
    });

    it('finds only related links for a given group expense and removes by keys', async () => {
        const expKey = buildCloudExpenseLinkKey('grp-1', 'exp-9');
        const splitA = buildCloudSplitSettledLinkKey('grp-1', 'exp-9', 'alice');
        const splitB = buildCloudSplitSettledLinkKey('grp-1', 'exp-9', 'bob');
        const otherExp = buildCloudExpenseLinkKey('grp-1', 'exp-99');
        const otherGroup = buildCloudExpenseLinkKey('grp-2', 'exp-9');

        await setCloudSplitLink(expKey, { txId: 1, accountId: 10, kind: 'EXPENSE', mode: 'FULL_AMOUNT', amount: 900, updatedAt: 1 });
        await setCloudSplitLink(splitA, { txId: 2, accountId: 10, kind: 'SPLIT_SETTLED', amount: 300, updatedAt: 2 });
        await setCloudSplitLink(splitB, { txId: 3, accountId: 10, kind: 'SPLIT_SETTLED', amount: 300, updatedAt: 3 });
        await setCloudSplitLink(otherExp, { txId: 4, accountId: 10, kind: 'EXPENSE', mode: 'SHARE_ONLY', amount: 150, updatedAt: 4 });
        await setCloudSplitLink(otherGroup, { txId: 5, accountId: 10, kind: 'EXPENSE', mode: 'FULL_AMOUNT', amount: 500, updatedAt: 5 });

        const related = await getCloudExpenseRelatedLinks('grp-1', 'exp-9');
        expect(related.map(r => r.key).sort()).toEqual([expKey, splitA, splitB].sort());

        await removeCloudSplitLinksByKeys(related.map(r => r.key));
        const remaining = await getCloudSplitLinks();
        expect(Object.keys(remaining).sort()).toEqual([otherExp, otherGroup].sort());
    });

    it('recovers cleanly from malformed AsyncStorage data', async () => {
        await AsyncStorage.setItem(CLOUD_SPLIT_LINKS_STORAGE_KEY, '{not-json');
        expect(await getCloudSplitLinks()).toEqual({});
    });
});
