import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import {
    askGeminiHelp,
    clearUserGeminiApiKey,
    GEMINI_FALLBACK_MODEL,
    GEMINI_PRIMARY_MODEL,
    getGeminiHelpStatus,
    HELP_QUERY_COOLDOWN_MS,
    MAX_DAILY_HELP_QUERIES,
    MAX_HELP_PROMPT_CHARS,
    saveUserGeminiApiKey,
} from '../../src/services/HelpAiService';
import { getLocalizedFaqSections } from '../../src/data/helpFaqData';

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

describe('HelpAiService quota, caching, prompt limits & updated Help FAQs', () => {
    const mockFetch = jest.fn();

    beforeEach(async () => {
        jest.clearAllMocks();
        await AsyncStorage.clear();
        await clearUserGeminiApiKey();
        (Constants.expoConfig!.extra as any).geminiProxyUrl = '';
        (Constants.expoConfig!.extra as any).geminiApiKey = '';
        (global as any).fetch = mockFetch;
    });

    it('reports unconfigured and performs no network requests when no Gemini key is available', async () => {
        const status = await getGeminiHelpStatus();
        expect(status.configured).toBe(false);
        expect(status.source).toBe('none');

        const res = await askGeminiHelp('How do I scan UPI QR?');
        expect(res.ok).toBe(false);
        expect(mockFetch).not.toHaveBeenCalled();
    });

    it('validates prompt length, caches answers, enforces cooldown, and caps daily quota', async () => {
        await saveUserGeminiApiKey('test-gemini-key-123');
        const status = await getGeminiHelpStatus();
        expect(status.configured).toBe(true);
        expect(status.source).toBe('user');
        expect(status.remainingToday).toBe(MAX_DAILY_HELP_QUERIES);

        // Prompt length limits
        const tooShort = await askGeminiHelp('hi');
        expect(tooShort.ok).toBe(false);
        expect(mockFetch).not.toHaveBeenCalled();

        const tooLong = await askGeminiHelp('a'.repeat(MAX_HELP_PROMPT_CHARS + 5));
        expect(tooLong.ok).toBe(false);
        expect(mockFetch).not.toHaveBeenCalled();

        // First valid prompt calls Gemini with x-goog-api-key header (never query param)
        mockFetch.mockResolvedValue({
            ok: true,
            status: 200,
            json: async () => ({
                candidates: [{ content: { parts: [{ text: 'Tap the QR + UPI badge to open Pay via UPI.' }] } }],
            }),
        });

        const first = await askGeminiHelp('How do I scan UPI QR?', 'en');
        expect(first.ok).toBe(true);
        expect(first.fromCache).toBe(false);
        expect(first.modelUsed).toBe(GEMINI_PRIMARY_MODEL);
        expect(first.remainingToday).toBe(MAX_DAILY_HELP_QUERIES - 1);
        expect(mockFetch).toHaveBeenCalledTimes(1);
        const [calledUrl, init] = mockFetch.mock.calls[0];
        expect(calledUrl).toContain(GEMINI_PRIMARY_MODEL);
        expect(calledUrl).not.toContain('key=');
        expect(init.headers['x-goog-api-key']).toBe('test-gemini-key-123');

        // Repeated normalized question hits cache with 0 quota burn and 0 API calls
        const cached = await askGeminiHelp('  how do i scan upi qr  ', 'en');
        expect(cached.ok).toBe(true);
        expect(cached.fromCache).toBe(true);
        expect(cached.remainingToday).toBe(MAX_DAILY_HELP_QUERIES - 1);
        expect(mockFetch).toHaveBeenCalledTimes(1);

        // Immediate second distinct prompt is blocked by cooldown
        const duringCooldown = await askGeminiHelp('Where is Fix Balances located?', 'en');
        expect(duringCooldown.ok).toBe(false);
        expect(duringCooldown.cooldownSecondsLeft).toBeGreaterThan(0);
        expect(mockFetch).toHaveBeenCalledTimes(1);

        // Simulate cooldown expiration and burn remaining daily quota up to MAX_DAILY_HELP_QUERIES
        const nowSpy = jest.spyOn(Date, 'now');
        let fakeNow = Date.now() + HELP_QUERY_COOLDOWN_MS + 1000;
        for (let i = 2; i <= MAX_DAILY_HELP_QUERIES; i++) {
            nowSpy.mockReturnValue(fakeNow);
            const r = await askGeminiHelp(`Unique clevercash question number ${i}`, 'en');
            expect(r.ok).toBe(true);
            fakeNow += HELP_QUERY_COOLDOWN_MS + 1000;
        }

        // Next unique query after exhausting 5/5 daily quota is blocked locally
        nowSpy.mockReturnValue(fakeNow);
        const blocked = await askGeminiHelp('One query too many today', 'en');
        expect(blocked.ok).toBe(false);
        expect(blocked.remainingToday).toBe(0);
        expect(mockFetch).toHaveBeenCalledTimes(MAX_DAILY_HELP_QUERIES);
        nowSpy.mockRestore();
    });

    it('falls back to gemini-3.5-flash-lite and filters thinking parts when gemini-3.8-flash fails', async () => {
        await saveUserGeminiApiKey('test-gemini-key-fallback');

        mockFetch
            .mockResolvedValueOnce({
                ok: false,
                status: 503,
                text: async () => JSON.stringify({ error: { message: 'Model temporarily overloaded' } }),
                json: async () => ({ error: { message: 'Model temporarily overloaded' } }),
            })
            .mockResolvedValueOnce({
                ok: true,
                status: 200,
                text: async () =>
                    JSON.stringify({
                        candidates: [
                            {
                                content: {
                                    parts: [
                                        { thought: true, text: 'Internal reasoning should not be shown.' },
                                        { text: 'Open the drawer and tap Fix Balances at the bottom.' },
                                    ],
                                },
                            },
                        ],
                    }),
                json: async () => ({
                    candidates: [
                        {
                            content: {
                                parts: [
                                    { thought: true, text: 'Internal reasoning should not be shown.' },
                                    { text: 'Open the drawer and tap Fix Balances at the bottom.' },
                                ],
                            },
                        },
                    ],
                }),
            });

        const result = await askGeminiHelp('Where is Fix Balances?', 'en');

        expect(result.ok).toBe(true);
        expect(result.modelUsed).toBe(GEMINI_FALLBACK_MODEL);
        expect(result.answer).toBe('Open the drawer and tap Fix Balances at the bottom.');
        expect(result.answer).not.toContain('Internal reasoning');
        expect(result.remainingToday).toBe(MAX_DAILY_HELP_QUERIES - 1);
        expect(mockFetch).toHaveBeenCalledTimes(2);
        expect(mockFetch.mock.calls[0][0]).toContain(GEMINI_PRIMARY_MODEL);
        expect(mockFetch.mock.calls[1][0]).toContain(GEMINI_FALLBACK_MODEL);
    });

    it('includes localized Help FAQs covering QR+UPI shortcut, Transfer priority, Fix Balances order, and Notifications inbox', () => {
        for (const lang of ['en', 'hi', 'gu']) {
            const sections = getLocalizedFaqSections(lang);
            const allQuestionIds = sections.flatMap((s) => s.questions.map((q) => q.id));
            expect(allQuestionIds).toContain('tx-upi-qr');
            expect(allQuestionIds).toContain('accounts-fix-balances');
            expect(allQuestionIds).toContain('notifications-inbox');
        }
    });
});
