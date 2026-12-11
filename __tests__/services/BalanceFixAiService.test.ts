import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import {
    askBalanceFixGuide,
    BALANCE_FIX_PRIMARY_MODEL,
    BALANCE_FIX_SECONDARY_MODEL,
    BALANCE_FIX_QUERY_COOLDOWN_MS,
    buildBalanceFixWholeAppContext,
    getBalanceFixAiStatus,
    hasWholeAppContext,
    MAX_DAILY_BALANCE_FIX_QUERIES,
} from '../../src/services/BalanceFixAiService';
import { clearUserGeminiApiKey, saveUserGeminiApiKey } from '../../src/services/HelpAiService';
import {
    getAccounts,
    getAllTransactions,
    getBalanceAdjustments,
    getPendingApprovals,
} from '../../src/database/services';

jest.mock('expo-constants', () => ({
    __esModule: true,
    default: {
        expoConfig: {
            extra: {
                geminiProxyUrl: '',
                geminiApiKey: '',
            },
        },
    },
}));

jest.mock('../../src/database/services', () => ({
    getAccounts: jest.fn(),
    getAllTransactions: jest.fn(),
    getBalanceAdjustments: jest.fn(),
    getPendingApprovals: jest.fn(),
}));

describe('BalanceFixAiService', () => {
    const mockFetch = jest.fn();

    const sampleAccounts = [
        { id: 1, name: 'HDFC Bank', type: 'BANK', balance: 1500, initial_balance: 2000 },
        { id: 2, name: 'Wallet Cash', type: 'CASH', balance: 400, initial_balance: 500 },
    ];
    const sampleTxs = [
        {
            id: 10,
            amount: 500,
            type: 'EXPENSE',
            account_id: 1,
            title: 'Groceries',
            date: '2026-12-10T10:00:00.000Z',
            affects_balance: 1,
        },
        {
            id: 11,
            amount: 200,
            type: 'EXPENSE',
            account_id: 2,
            title: 'Cash Coffee',
            date: '2026-12-10T12:00:00.000Z',
            affects_balance: 0,
        },
    ];
    const sampleAdjustments = [
        {
            id: 20,
            account_id: 2,
            previous_balance: 500,
            new_balance: 400,
            delta: -100,
            date: '2026-12-11T09:00:00.000Z',
            note: 'Cash recount',
        },
    ];

    beforeEach(async () => {
        jest.clearAllMocks();
        await AsyncStorage.clear();
        await clearUserGeminiApiKey();
        (Constants.expoConfig!.extra as any).geminiProxyUrl = '';
        (Constants.expoConfig!.extra as any).geminiApiKey = '';
        (global as any).fetch = mockFetch;

        (getAccounts as jest.Mock).mockResolvedValue(sampleAccounts);
        (getAllTransactions as jest.Mock).mockResolvedValue(sampleTxs);
        (getBalanceAdjustments as jest.Mock).mockResolvedValue(sampleAdjustments);
        (getPendingApprovals as jest.Mock).mockResolvedValue([{ id: 99, title: 'Rent' }]);
        await AsyncStorage.setItem('@account_system_mode', 'MULTIPLE');
        await AsyncStorage.setItem('@balance_display_mode', 'ACCOUNT');
    });

    it('builds full-app ledger context and rejects requests when context is missing or incomplete', async () => {
        await saveUserGeminiApiKey('test-balance-fix-key');

        const missingCheck = hasWholeAppContext(null);
        expect(missingCheck.valid).toBe(false);

        const rejectedMissing = await askBalanceFixGuide('Why is balance off?', null, 'en');
        expect(rejectedMissing.ok).toBe(false);
        expect(rejectedMissing.remainingToday).toBe(MAX_DAILY_BALANCE_FIX_QUERIES);
        expect(mockFetch).not.toHaveBeenCalled();

        const validCtx = await buildBalanceFixWholeAppContext(1);
        expect(validCtx).not.toBeNull();
        expect(hasWholeAppContext(validCtx).valid).toBe(true);
        expect(validCtx!.accounts).toHaveLength(2);
        expect(validCtx!.totalTransactions).toBe(2);
        expect(validCtx!.totalAdjustments).toBe(1);
        expect(validCtx!.pendingApprovalsCount).toBe(1);
        expect(validCtx!.integrityFindings.some((f) => f.includes('Affect Account Balance turned OFF'))).toBe(true);

        const partialCtx = {
            ...validCtx!,
            completeness: { ...validCtx!.completeness, hasAllTransactions: false },
        };
        const rejectedPartial = await askBalanceFixGuide('How to fix?', partialCtx, 'en');
        expect(rejectedPartial.ok).toBe(false);
        expect(rejectedPartial.remainingToday).toBe(MAX_DAILY_BALANCE_FIX_QUERIES);
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it('uses best reasoning model in read-only mode, caches per ledger state, and enforces 3/day cap', async () => {
        await saveUserGeminiApiKey('test-balance-fix-key');
        const ctx = await buildBalanceFixWholeAppContext(1);
        expect(ctx).not.toBeNull();

        mockFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                candidates: [
                    {
                        content: {
                            parts: [
                                { thought: true, text: 'Analyzing timeline...' },
                                { text: '1. Open Fix Balances & History.\n2. Tap Adjustments tab.' },
                            ],
                        },
                    },
                ],
            }),
        });

        const res1 = await askBalanceFixGuide("Why doesn't my balance match?", ctx, 'en');
        expect(res1.ok).toBe(true);
        expect(res1.modelUsed).toBe(BALANCE_FIX_PRIMARY_MODEL);
        expect(res1.remainingToday).toBe(MAX_DAILY_BALANCE_FIX_QUERIES - 1);
        expect(res1.answer).toContain('1. Open Fix Balances');
        expect(res1.answer).not.toContain('Analyzing timeline');

        const [calledUrl, reqInit] = mockFetch.mock.calls[0];
        expect(calledUrl).toContain(BALANCE_FIX_PRIMARY_MODEL);
        const body = JSON.parse(reqInit.body);
        expect(body.tools).toBeUndefined();
        expect(body.systemInstruction.parts[0].text).toContain('READ-ONLY');
        expect(body.systemInstruction.parts[0].text).toContain('CLEVERCASH WHOLE-APP CONTEXT');

        // Repeated identical prompt with same context hits cache with 0 quota burn
        const cached = await askBalanceFixGuide("why doesn't my balance match?", ctx, 'en');
        expect(cached.ok).toBe(true);
        expect(cached.fromCache).toBe(true);
        expect(cached.remainingToday).toBe(MAX_DAILY_BALANCE_FIX_QUERIES - 1);
        expect(mockFetch).toHaveBeenCalledTimes(1);

        // Fallback test on second distinct prompt when Carbon returns 404/503
        const nowSpy = jest.spyOn(Date, 'now');
        let fakeNow = Date.now() + BALANCE_FIX_QUERY_COOLDOWN_MS + 1000;
        nowSpy.mockReturnValue(fakeNow);

        mockFetch
            .mockResolvedValueOnce({ ok: false, status: 503 })
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                json: async () => ({
                    candidates: [{ content: { parts: [{ text: '1. Pick Reflect Across Entire History.' }] } }],
                }),
            });

        const res2 = await askBalanceFixGuide('Which fix mode should I pick?', ctx, 'en');
        expect(res2.ok).toBe(true);
        expect(res2.modelUsed).toBe(BALANCE_FIX_SECONDARY_MODEL);
        expect(res2.remainingToday).toBe(1);

        // Third distinct prompt uses last remaining daily quota
        fakeNow += BALANCE_FIX_QUERY_COOLDOWN_MS + 1000;
        nowSpy.mockReturnValue(fakeNow);
        mockFetch.mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: async () => ({
                candidates: [{ content: { parts: [{ text: '1. Tap Remove / Reverse.' }] } }],
            }),
        });
        const res3 = await askBalanceFixGuide('How to undo a manual adjustment?', ctx, 'en');
        expect(res3.ok).toBe(true);
        expect(res3.remainingToday).toBe(0);

        // Fourth unique prompt today must be blocked at 0/3 left
        fakeNow += BALANCE_FIX_QUERY_COOLDOWN_MS + 1000;
        nowSpy.mockReturnValue(fakeNow);
        const statusBeforeBlock = await getBalanceFixAiStatus();
        expect(statusBeforeBlock.remainingToday).toBe(0);
        const blocked = await askBalanceFixGuide('One more balance question today', ctx, 'en');
        expect(blocked.ok).toBe(false);
        expect(blocked.remainingToday).toBe(0);
        expect(blocked.error).toContain('3/3');

        nowSpy.mockRestore();
    });
});
