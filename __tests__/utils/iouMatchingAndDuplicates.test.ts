import {
    findExactIouAccountMatch,
    getRankedIouSuggestions,
    isExactGroupSyncNote,
    normalizeIouLookupName,
    stripIouSuffix,
} from '../../src/utils/iouMatching';
import { Account } from '../../src/types/database';

const makeIou = (id: number, name: string, balance = 0): Account => ({
    id,
    name,
    type: 'IOU',
    balance,
    initial_balance: 0,
    currency: 'INR',
});

describe('iouMatching utilities', () => {
    it('normalizes whitespace and strips IOU suffixes', () => {
        expect(normalizeIouLookupName('  Sam   Patel  ')).toBe('sam patel');
        expect(stripIouSuffix('Sam (IOU)')).toBe('sam');
        expect(stripIouSuffix('Sam - IOU')).toBe('sam');
        expect(stripIouSuffix('Sam [iou]')).toBe('sam');
        expect(stripIouSuffix('Sam IOU')).toBe('sam');
    });

    it('matches exact normalized and unambiguous stripped-suffix IOU accounts', () => {
        const ious = [
            makeIou(10, 'Sam (IOU)', 500),
            makeIou(11, 'Neha  Verma', 0),
            makeIou(12, 'Amit', 0),
            makeIou(13, 'Amit (IOU)', 0),
        ];

        expect(findExactIouAccountMatch('sam', ious)?.id).toBe(10);
        expect(findExactIouAccountMatch('Neha Verma', ious)?.id).toBe(11);
        // Exact match takes priority even when a "(IOU)" twin exists
        expect(findExactIouAccountMatch('Amit', ious)?.id).toBe(12);
        // Ambiguous stripped matches never silently auto-merge
        const ambig = [makeIou(20, 'Rohan (IOU)'), makeIou(21, 'Rohan - IOU')];
        expect(findExactIouAccountMatch('Rohan', ambig)).toBeNull();
    });

    it('ranks likely existing IOU suggestions without auto-merging different names', () => {
        const ious = [
            makeIou(1, 'Rahul Mehta'),
            makeIou(2, 'Sam Patel'),
            makeIou(3, 'Sam (IOU)'),
        ];
        expect(findExactIouAccountMatch('Sam', ious)?.id).toBe(3);
        const ranked = getRankedIouSuggestions('Sam', ious);
        expect(ranked.map((a) => a.id)).toEqual([3, 2]);
    });

    it('prevents substring collisions on group sync notes', () => {
        expect(isExactGroupSyncNote('Synced from Group: Goa', 'Goa')).toBe(true);
        expect(isExactGroupSyncNote('Synced from Group: Goa [Account Split]', 'Goa')).toBe(true);
        expect(isExactGroupSyncNote('Synced from Group: Goa\nExtra', 'Goa')).toBe(true);
        expect(isExactGroupSyncNote('Synced from Group: Goa Trip', 'Goa')).toBe(false);
        expect(isExactGroupSyncNote('Synced from Group: Goa Trip [Account Split]', 'Goa')).toBe(false);
    });
});
