// src/services/HelpAiService.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { getLocalizedFaqSections, FaqQuestion } from '../data/helpFaqData';

const USER_GEMINI_KEY_STORE = 'clevercash_help_gemini_api_key_v1';
const HELP_USAGE_STORAGE_KEY = '@clevercash_help_ai_usage_v1';
const HELP_CACHE_STORAGE_KEY = '@clevercash_help_ai_cache_v1';

export const MAX_DAILY_HELP_QUERIES = 5;
export const HELP_QUERY_COOLDOWN_MS = 15_000;
export const MAX_HELP_PROMPT_CHARS = 220;
export const MIN_HELP_PROMPT_CHARS = 4;
const MAX_CACHE_ENTRIES = 30;
export const GEMINI_PRIMARY_MODEL = 'gemini-3.8-flash';
export const GEMINI_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_MODEL_FALLBACK_ORDER = [GEMINI_PRIMARY_MODEL, GEMINI_FALLBACK_MODEL] as const;

interface HelpUsageRecord {
    dateKey: string;
    count: number;
    lastQueryAt: number;
}

interface HelpCacheEntry {
    key: string;
    answer: string;
    savedAt: number;
}

export interface GeminiHelpStatus {
    configured: boolean;
    source: 'proxy' | 'env' | 'user' | 'none';
    remainingToday: number;
    dailyLimit: number;
    usedToday: number;
    cooldownSecondsLeft: number;
}

export interface AskGeminiHelpResult {
    ok: boolean;
    answer?: string;
    error?: string;
    fromCache?: boolean;
    modelUsed?: string;
    remainingToday: number;
    cooldownSecondsLeft?: number;
}

export const getTodayDateKey = (): string => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

export const normalizeCacheKey = (prompt: string, language: string): string => {
    const cleaned = prompt
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return `${language}:${cleaned}`;
};

const readUsage = async (): Promise<HelpUsageRecord> => {
    const today = getTodayDateKey();
    try {
        const raw = await AsyncStorage.getItem(HELP_USAGE_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<HelpUsageRecord>;
            if (parsed.dateKey === today) {
                return {
                    dateKey: today,
                    count: Math.max(0, Number(parsed.count) || 0),
                    lastQueryAt: Number(parsed.lastQueryAt) || 0,
                };
            }
        }
    } catch {
        // fallback cleanly
    }
    return { dateKey: today, count: 0, lastQueryAt: 0 };
};

const writeUsage = async (usage: HelpUsageRecord): Promise<void> => {
    try {
        await AsyncStorage.setItem(HELP_USAGE_STORAGE_KEY, JSON.stringify(usage));
    } catch {
        // ignore storage errors safely
    }
};

const readCache = async (): Promise<HelpCacheEntry[]> => {
    try {
        const raw = await AsyncStorage.getItem(HELP_CACHE_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const writeCacheEntry = async (key: string, answer: string): Promise<void> => {
    try {
        const existing = await readCache();
        const filtered = existing.filter((item) => item.key !== key);
        const updated: HelpCacheEntry[] = [
            { key, answer, savedAt: Date.now() },
            ...filtered,
        ].slice(0, MAX_CACHE_ENTRIES);
        await AsyncStorage.setItem(HELP_CACHE_STORAGE_KEY, JSON.stringify(updated));
    } catch {
        // ignore
    }
};

export interface ResolvedGeminiCredentials {
    source: 'proxy' | 'env' | 'user' | 'none';
    proxyUrl?: string;
    apiKey?: string;
}

export const resolveGeminiCredentials = async (): Promise<ResolvedGeminiCredentials> => {
    const extra = (Constants.expoConfig?.extra || {}) as Record<string, unknown>;
    const proxyUrl = typeof extra.geminiProxyUrl === 'string' ? extra.geminiProxyUrl.trim() : '';
    if (proxyUrl) {
        return { source: 'proxy', proxyUrl };
    }

    const envKey = typeof extra.geminiApiKey === 'string' ? extra.geminiApiKey.trim() : '';
    if (envKey) {
        return { source: 'env', apiKey: envKey };
    }

    try {
        const userKey = await SecureStore.getItemAsync(USER_GEMINI_KEY_STORE);
        if (userKey && userKey.trim()) {
            return { source: 'user', apiKey: userKey.trim() };
        }
    } catch {
        // SecureStore unavailable
    }

    return { source: 'none' };
};

export const saveUserGeminiApiKey = async (rawKey: string): Promise<void> => {
    const clean = rawKey.trim();
    if (!clean) {
        await clearUserGeminiApiKey();
        return;
    }
    await SecureStore.setItemAsync(USER_GEMINI_KEY_STORE, clean);
};

export const clearUserGeminiApiKey = async (): Promise<void> => {
    await SecureStore.deleteItemAsync(USER_GEMINI_KEY_STORE).catch(() => {});
};

export const getGeminiHelpStatus = async (): Promise<GeminiHelpStatus> => {
    const [creds, usage] = await Promise.all([resolveGeminiCredentials(), readUsage()]);
    const remainingToday = Math.max(0, MAX_DAILY_HELP_QUERIES - usage.count);
    const elapsedMs = Date.now() - usage.lastQueryAt;
    const cooldownMsLeft = usage.lastQueryAt > 0 && elapsedMs < HELP_QUERY_COOLDOWN_MS
        ? HELP_QUERY_COOLDOWN_MS - elapsedMs
        : 0;

    return {
        configured: creds.source !== 'none',
        source: creds.source,
        remainingToday,
        dailyLimit: MAX_DAILY_HELP_QUERIES,
        usedToday: usage.count,
        cooldownSecondsLeft: Math.ceil(cooldownMsLeft / 1000),
    };
};

/**
 * Selects only the top 3 matching FAQ items so each Gemini prompt stays compact and token-efficient.
 */
const buildRelevantFaqContext = (prompt: string, language: string): string => {
    const sections = getLocalizedFaqSections(language);
    const tokens = prompt
        .toLowerCase()
        .split(/\s+/)
        .map((t) => t.replace(/[^\p{L}\p{N}]/gu, ''))
        .filter((t) => t.length >= 2);

    const scored: { score: number; question: FaqQuestion }[] = [];

    for (const sec of sections) {
        for (const q of sec.questions) {
            const haystack = `${sec.title} ${q.question} ${q.summary} ${q.steps
                .map((s) => `${s.title} ${s.summary}`)
                .join(' ')}`.toLowerCase();
            let score = 0;
            for (const tok of tokens) {
                if (haystack.includes(tok)) score += 1;
            }
            if (score > 0) {
                scored.push({ score, question: q });
            }
        }
    }

    scored.sort((a, b) => b.score - a.score);
    const top = scored.slice(0, 3).map((item) => item.question);
    if (top.length === 0) {
        return 'No exact FAQ entry matched; answer strictly about CleverCash offline personal finance features (Accounts, Add Expense/Income/Transfer, QR+UPI, IOU, Budgets, Schedules, Activity/Notifications, Google Drive encrypted backups).';
    }

    return top
        .map((q) => {
            const stepSummary = q.steps.map((s) => `${s.stepNumber}. ${s.title}: ${s.summary}`).join(' | ');
            return `Q: ${q.question}\nSummary: ${q.summary}\nSteps: ${stepSummary}`;
        })
        .join('\n---\n');
};

export interface GeminiCallOptions {
    temperature?: number;
    maxOutputTokens?: number;
}

const callGeminiModel = async (
    model: string,
    apiKey: string,
    systemPrompt: string,
    userPrompt: string,
    options: GeminiCallOptions = {}
): Promise<string> => {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    const resp = await fetch(endpoint, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
            systemInstruction: {
                parts: [{ text: systemPrompt }],
            },
            contents: [
                {
                    role: 'user',
                    parts: [{ text: userPrompt }],
                },
            ],
            generationConfig: {
                temperature: options.temperature ?? 0.2,
                // Allow room for reasoning/thinking tokens alongside concise final reply
                maxOutputTokens: options.maxOutputTokens ?? 700,
            },
        }),
    });

    if (!resp.ok) {
        if (resp.status === 429) {
            throw new Error('Gemini rate limit reached. Please try again later.');
        }
        if (resp.status === 401 || resp.status === 403) {
            throw new Error('Gemini API key was rejected. Check your configured key.');
        }
        throw new Error(`Gemini request failed (${resp.status}).`);
    }

    const json = await resp.json();
    const parts = json?.candidates?.[0]?.content?.parts;
    if (Array.isArray(parts)) {
        return parts
            .filter((p: { text?: string; thought?: boolean }) => !p?.thought)
            .map((p: { text?: string }) => p?.text || '')
            .join('')
            .trim();
    }
    return '';
};

export const callGeminiModelsWithFallback = async (
    models: readonly string[],
    apiKey: string,
    systemPrompt: string,
    userPrompt: string,
    options: GeminiCallOptions = {}
): Promise<{ answer: string; modelUsed: string }> => {
    let lastError: Error | null = null;
    for (const model of models) {
        try {
            const candidate = await callGeminiModel(model, apiKey, systemPrompt, userPrompt, options);
            if (candidate) {
                return { answer: candidate, modelUsed: model };
            }
            lastError = new Error(`Empty response received from ${model}.`);
        } catch (err: any) {
            lastError = err instanceof Error ? err : new Error(String(err));
        }
    }
    throw lastError || new Error('Unable to reach Gemini AI right now.');
};

export const askGeminiHelp = async (
    rawPrompt: string,
    language: string = 'en'
): Promise<AskGeminiHelpResult> => {
    const trimmed = (rawPrompt || '').trim();
    const statusBefore = await getGeminiHelpStatus();

    if (!statusBefore.configured) {
        return {
            ok: false,
            error: 'No Gemini API key or proxy is configured.',
            remainingToday: statusBefore.remainingToday,
        };
    }

    if (trimmed.length < MIN_HELP_PROMPT_CHARS) {
        return {
            ok: false,
            error: `Please enter at least ${MIN_HELP_PROMPT_CHARS} characters.`,
            remainingToday: statusBefore.remainingToday,
        };
    }

    if (trimmed.length > MAX_HELP_PROMPT_CHARS) {
        return {
            ok: false,
            error: `Question exceeds ${MAX_HELP_PROMPT_CHARS} character limit.`,
            remainingToday: statusBefore.remainingToday,
        };
    }

    // Serve identical repeated prompts from local cache without burning quota or cooldown.
    const cacheKey = normalizeCacheKey(trimmed, language);
    const cache = await readCache();
    const cachedHit = cache.find((entry) => entry.key === cacheKey);
    if (cachedHit) {
        return {
            ok: true,
            answer: cachedHit.answer,
            fromCache: true,
            remainingToday: statusBefore.remainingToday,
        };
    }

    if (statusBefore.remainingToday <= 0) {
        return {
            ok: false,
            error: `Daily AI Help limit reached (${MAX_DAILY_HELP_QUERIES}/${MAX_DAILY_HELP_QUERIES}). Browse local guides below or try again tomorrow.`,
            remainingToday: 0,
        };
    }

    if (statusBefore.cooldownSecondsLeft > 0) {
        return {
            ok: false,
            error: `Please wait ${statusBefore.cooldownSecondsLeft}s before sending another AI question.`,
            remainingToday: statusBefore.remainingToday,
            cooldownSecondsLeft: statusBefore.cooldownSecondsLeft,
        };
    }

    const creds = await resolveGeminiCredentials();
    const faqContext = buildRelevantFaqContext(trimmed, language);
    const langLabel = language === 'hi' ? 'Hindi' : language === 'gu' ? 'Gujarati' : 'English';

    const systemPrompt =
        `You are CleverCash in-app Help Assistant. Reply concisely in ${langLabel} (under 110 words, bullet steps if helpful). ` +
        `Only answer questions about CleverCash app features using the context below. Do not invent features or ask for personal data.\n\n` +
        `FAQ Context:\n${faqContext}`;

    try {
        let answerText = '';
        let modelUsed: string | undefined;

        if (creds.source === 'proxy' && creds.proxyUrl) {
            const resp = await fetch(creds.proxyUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    prompt: trimmed,
                    language,
                    faqContext,
                    preferredModels: [...GEMINI_MODEL_FALLBACK_ORDER],
                }),
            });
            if (!resp.ok) {
                throw new Error(`Help proxy error (${resp.status})`);
            }
            const json = await resp.json();
            answerText = String(json?.answer || json?.text || '').trim();
            modelUsed = typeof json?.model === 'string' ? json.model : 'proxy';
        } else if (creds.apiKey) {
            const result = await callGeminiModelsWithFallback(
                GEMINI_MODEL_FALLBACK_ORDER,
                creds.apiKey,
                systemPrompt,
                trimmed
            );
            answerText = result.answer;
            modelUsed = result.modelUsed;
        }

        if (!answerText) {
            throw new Error('Empty response received from Gemini.');
        }

        const usage = await readUsage();
        const nextUsage: HelpUsageRecord = {
            dateKey: getTodayDateKey(),
            count: usage.count + 1,
            lastQueryAt: Date.now(),
        };
        await Promise.all([writeUsage(nextUsage), writeCacheEntry(cacheKey, answerText)]);

        return {
            ok: true,
            answer: answerText,
            fromCache: false,
            modelUsed,
            remainingToday: Math.max(0, MAX_DAILY_HELP_QUERIES - nextUsage.count),
        };
    } catch (err: any) {
        return {
            ok: false,
            error: err?.message || 'Unable to reach Gemini Help right now. Search local guides below.',
            remainingToday: statusBefore.remainingToday,
        };
    }
};
