import {
    calculateGroupBalances,
    calculateMemberSpendingSummary,
    deduplicateMembers,
    getMyNetBalance,
    GroupExpense,
    GroupMember,
} from '../../src/services/GroupService';

describe('GroupService split balance & summary calculations', () => {
    const members: GroupMember[] = [
        { uid: 'u1', displayName: 'Ayan', email: 'ayan@example.com', joinedAt: 1000 },
        { uid: 'u2', displayName: 'Rohan', email: 'rohan@example.com', joinedAt: 1000 },
        { uid: 'u3', displayName: 'Priya', email: 'priya@example.com', joinedAt: 1000 },
        // Duplicate by case-insensitive email
        { uid: 'u1_dup', displayName: 'Ayan Dup', email: 'AYAN@example.com', joinedAt: 1000 },
    ];

    const expenses: GroupExpense[] = [
        {
            id: 'e1',
            groupId: 'g1',
            title: 'Dinner',
            amount: 100,
            paidBy: 'u1',
            paidByName: 'Ayan',
            category: 'Food',
            createdAt: 1000,
            splits: [
                { uid: 'u1', displayName: 'Ayan', amount: 33.34, isPaid: true },
                { uid: 'u2', displayName: 'Rohan', amount: 33.33, isPaid: false },
                { uid: 'u3', displayName: 'Priya', amount: 33.33, isPaid: false },
            ],
        },
        {
            id: 'e2',
            groupId: 'g1',
            title: 'Cab',
            amount: 60.3,
            paidBy: 'u2',
            paidByName: 'Rohan',
            category: 'Transport',
            createdAt: 2000,
            splits: [
                { uid: 'u1', displayName: 'Ayan', amount: 20.1, isPaid: false },
                { uid: 'u2', displayName: 'Rohan', amount: 20.1, isPaid: true },
                { uid: 'u3', displayName: 'Priya', amount: 20.1, isPaid: false },
            ],
        },
        {
            id: 'e3',
            groupId: 'g1',
            title: 'Pending Settlement (excluded)',
            amount: 50,
            paidBy: 'u3',
            paidByName: 'Priya',
            category: 'Settlement',
            createdAt: 3000,
            isSettlement: true,
            settlementStatus: 'PENDING',
            splits: [{ uid: 'u1', displayName: 'Ayan', amount: 50, isPaid: false }],
        },
    ];

    it('deduplicates members cleanly by normalized email or uid', () => {
        const clean = deduplicateMembers(members);
        expect(clean).toHaveLength(3);
        expect(clean.map((m) => m.uid)).toEqual(['u1', 'u2', 'u3']);
    });

    it('nets bidirectional debts accurately in minor units and skips pending settlements', () => {
        const balances = calculateGroupBalances(expenses);
        // u3 owes u1 33.33; u3 owes u2 20.10; between u1 and u2: u2 owes u1 33.33 - 20.10 = 13.23
        expect(balances).toEqual([
            { from: 'u3', fromName: 'Priya', to: 'u1', toName: 'Ayan', amount: 33.33 },
            { from: 'u3', fromName: 'Priya', to: 'u2', toName: 'Rohan', amount: 20.1 },
            { from: 'u2', fromName: 'Rohan', to: 'u1', toName: 'Ayan', amount: 13.23 },
        ]);
    });

    it('calculates exact youOwe and youAreOwed totals per member', () => {
        const ayan = getMyNetBalance(expenses, 'u1');
        expect(ayan).toEqual({ youOwe: 20.1, youAreOwed: 66.66 });

        const priya = getMyNetBalance(expenses, 'u3');
        expect(priya).toEqual({ youOwe: 53.43, youAreOwed: 0 });
    });

    it('summarizes member spending accurately without float drift', () => {
        const summary = calculateMemberSpendingSummary(members, expenses);
        const byUid = Object.fromEntries(summary.map((s) => [s.uid, s]));

        expect(byUid.u1.totalPaid).toBe(100);
        expect(byUid.u1.totalShare).toBe(53.44);
        expect(byUid.u1.netBalance).toBe(46.56);

        expect(byUid.u2.totalPaid).toBe(60.3);
        expect(byUid.u2.totalShare).toBe(53.43);
        expect(byUid.u2.netBalance).toBe(6.87);

        expect(byUid.u3.totalPaid).toBe(0);
        expect(byUid.u3.totalShare).toBe(53.43);
        expect(byUid.u3.netBalance).toBe(-53.43);
    });
});
