// src/services/BalanceFixAiService.ts
// Strictly read-only step-by-step AI Balance Fix Advisor using the strongest Gemini reasoning model,
// capped at 3 prompts/day, and gated on complete whole-app ledger context.
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    getAccounts,
    getAllTransactions,
    getBalanceAdjustments,
    getPendingApprovals,
} from '../database/services';
import { Account, Transaction } from '../types/database';
import { computeTxBalanceMap, parseTxDate, round2, txAffectsBalance } from '../utils/balanceTimeline';
import { formatCurrencyAmount, loadStoredCurrencyConfig } from './CurrencyService';
import {
    callGeminiModelsWithFallback,
    getTodayDateKey,
    normalizeCacheKey,
    resolveGeminiCredentials,
} from './HelpAiService';

const BALANCE_FIX_USAGE_STORAGE_KEY = '@clevercash_balance_fix_ai_usage_v1';
const BALANCE_FIX_CACHE_STORAGE_KEY = '@clevercash_balance_fix_ai_cache_v1';

export const MAX_DAILY_BALANCE_FIX_QUERIES = 3;
export const BALANCE_FIX_QUERY_COOLDOWN_MS = 15_000;
export const MAX_BALANCE_FIX_PROMPT_CHARS = 320;
export const MIN_BALANCE_FIX_PROMPT_CHARS = 4;
const MAX_CACHE_ENTRIES = 20;

export const BALANCE_FIX_PRIMARY_MODEL = 'gemini-4-carbon';
export const BALANCE_FIX_SECONDARY_MODEL = 'gemini-4-hydrogen';
export const BALANCE_FIX_FALLBACK_MODEL = 'gemini-3.8-flash';
export const BALANCE_FIX_MODEL_ORDER = [
    BALANCE_FIX_PRIMARY_MODEL,
    BALANCE_FIX_SECONDARY_MODEL,
    BALANCE_FIX_FALLBACK_MODEL,
] as const;

interface BalanceFixUsageRecord {
    dateKey: string;
    count: number;
    lastQueryAt: number;
}

interface BalanceFixCacheEntry {
    key: string;
    answer: string;
    modelUsed?: string;
    savedAt: number;
}

export interface BalanceFixAiStatus {
    configured: boolean;
    source: 'proxy' | 'env' | 'user' | 'none';
    remainingToday: number;
    dailyLimit: number;
    usedToday: number;
    cooldownSecondsLeft: number;
}

export interface AccountContextSummary {
    id: number;
    name: string;
    type: Account['type'];
    storedBalance: number;
    initialBalance: number | null;
    computedLatestBalance: number;
    drift: number;
    txCount: number;
    excludedTxCount: number;
    adjustmentCount: number;
}

export interface BalanceFixContextCompleteness {
    hasAccounts: boolean;
    hasAllTransactions: boolean;
    hasAllAdjustments: boolean;
    hasAppSettings: boolean;
    hasPendingApprovals: boolean;
    hasSelectedAccount: boolean;
}

export interface BalanceFixWholeAppContext {
    capturedAt: string;
    currencyCode: string;
    accountSystemMode: string;
    balanceDisplayMode: string;
    selectedAccountId: number;
    selectedAccountName: string;
    totalTransactions: number;
    totalAdjustments: number;
    pendingApprovalsCount: number;
    accounts: AccountContextSummary[];
    integrityFindings: string[];
    contextFingerprint: string;
    serializedContext: string;
    completeness: BalanceFixContextCompleteness;
}

export interface AskBalanceFixResult {
    ok: boolean;
    answer?: string;
    error?: string;
    fromCache?: boolean;
    modelUsed?: string;
    remainingToday: number;
    cooldownSecondsLeft?: number;
}

const readUsage = async (): Promise<BalanceFixUsageRecord> => {
    const today = getTodayDateKey();
    try {
        const raw = await AsyncStorage.getItem(BALANCE_FIX_USAGE_STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<BalanceFixUsageRecord>;
            if (parsed.dateKey === today) {
                return {
                    dateKey: today,
                    count: Math.max(0, Number(parsed.count) || 0),
                    lastQueryAt: Number(parsed.lastQueryAt) || 0,
                };
            }
        }
    } catch {
        // ignore parse errors safely
    }
    return { dateKey: today, count: 0, lastQueryAt: 0 };
};

const writeUsage = async (usage: BalanceFixUsageRecord): Promise<void> => {
    try {
        await AsyncStorage.setItem(BALANCE_FIX_USAGE_STORAGE_KEY, JSON.stringify(usage));
    } catch {
        // ignore storage write failures safely
    }
};

const readCache = async (): Promise<BalanceFixCacheEntry[]> => {
    try {
        const raw = await AsyncStorage.getItem(BALANCE_FIX_CACHE_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const writeCacheEntry = async (
    key: string,
    answer: string,
    modelUsed?: string
): Promise<void> => {
    try {
        const existing = await readCache();
        const filtered = existing.filter((entry) => entry.key !== key);
        const updated: BalanceFixCacheEntry[] = [
            { key, answer, modelUsed, savedAt: Date.now() },
            ...filtered,
        ].slice(0, MAX_CACHE_ENTRIES);
        await AsyncStorage.setItem(BALANCE_FIX_CACHE_STORAGE_KEY, JSON.stringify(updated));
    } catch {
        // ignore storage errors
    }
};

export const getBalanceFixAiStatus = async (): Promise<BalanceFixAiStatus> => {
    const [creds, usage] = await Promise.all([resolveGeminiCredentials(), readUsage()]);
    const remainingToday = Math.max(0, MAX_DAILY_BALANCE_FIX_QUERIES - usage.count);
    const elapsedMs = Date.now() - usage.lastQueryAt;
    const cooldownMsLeft =
        usage.lastQueryAt > 0 && elapsedMs < BALANCE_FIX_QUERY_COOLDOWN_MS
            ? BALANCE_FIX_QUERY_COOLDOWN_MS - elapsedMs
            : 0;

    return {
        configured: creds.source !== 'none',
        source: creds.source,
        remainingToday,
        dailyLimit: MAX_DAILY_BALANCE_FIX_QUERIES,
        usedToday: usage.count,
        cooldownSecondsLeft: Math.ceil(cooldownMsLeft / 1000),
    };
};

/**
 * Validates that complete whole-app ledger + settings context has been captured before any AI prompt is allowed.
 */
export const hasWholeAppContext = (
    ctx: BalanceFixWholeAppContext | null | undefined
): { valid: boolean; reason?: string } => {
    if (!ctx) {
        return {
            valid: false,
            reason: 'Whole-app ledger context is not loaded yet. Refresh Fix Balances first.',
        };
    }

    const c = ctx.completeness;
    if (
        !c ||
        !c.hasAccounts ||
        !c.hasAllTransactions ||
        !c.hasAllAdjustments ||
        !c.hasAppSettings ||
        !c.hasPendingApprovals ||
        !c.hasSelectedAccount
    ) {
        return {
            valid: false,
            reason: 'AI Balance Advisor requires complete app context (all accounts, transactions, adjustments, pending approvals, and app display settings).',
        };
    }

    if (!Array.isArray(ctx.accounts) || ctx.accounts.length === 0 || !ctx.serializedContext.trim()) {
        return {
            valid: false,
            reason: 'At least one account and full ledger summary are required for whole-app balance diagnostics.',
        };
    }

    return { valid: true };
};

const getAccountTxPair = (
    tx: Transaction,
    accId: number,
    info: ReturnType<typeof computeTxBalanceMap>[number] | undefined,
    fallbackBal: number
): { before: number; after: number } => {
    if (!info) return { before: fallbackBal, after: fallbackBal };
    if (tx.type === 'TRANSFER' && tx.to_account_id === accId && tx.account_id !== accId) {
        return {
            before: info.toAccountBalanceBefore ?? info.accountBalanceBefore,
            after: info.toAccountBalance ?? info.accountBalance,
        };
    }
    return {
        before: info.accountBalanceBefore,
        after: info.accountBalance,
    };
};

/**
 * Captures a read-only whole-app snapshot (all accounts, all transactions, all balance adjustments,
 * app display/account settings, pending approvals, and deterministic drift diagnostics).
 */
export const buildBalanceFixWholeAppContext = async (
    selectedAccountId?: number | null
): Promise<BalanceFixWholeAppContext | null> => {
    try {
        const [
            accounts,
            allTxs,
            allAdjs,
            pendingApprovals,
            currencyCfg,
            storedModes,
        ] = await Promise.all([
            getAccounts(),
            getAllTransactions(),
            getBalanceAdjustments(),
            getPendingApprovals(),
            loadStoredCurrencyConfig(),
            AsyncStorage.multiGet(['@account_system_mode', '@balance_display_mode']),
        ]);

        if (!accounts || accounts.length === 0) {
            return null;
        }

        const modeMap = new Map(storedModes);
        const accountSystemMode = modeMap.get('@account_system_mode') || 'MULTIPLE';
        const balanceDisplayMode = modeMap.get('@balance_display_mode') || 'ACCOUNT';

        const accMap = new Map<number, Account>();
        for (const acc of accounts) accMap.set(acc.id, acc);

        const txBalMap = computeTxBalanceMap(allTxs, accounts, accMap, allAdjs);
        const selectedAcc =
            accounts.find((a) => a.id === selectedAccountId) || accounts[0];

        const integrityFindings: string[] = [];
        const accountSummaries: AccountContextSummary[] = accounts.map((acc) => {
            const accTxs = allTxs.filter(
                (t) => t.account_id === acc.id || t.to_account_id === acc.id
            );
            const accAdjs = allAdjs.filter((a) => a.account_id === acc.id);
            const excludedTxCount = accTxs.filter((t) => !txAffectsBalance(t)).length;

            // Latest chronological event determines expected closing balance
            const events: { ms: number; id: number; closing: number }[] = [];
            for (const tx of accTxs) {
                const pair = getAccountTxPair(tx, acc.id, txBalMap[tx.id], acc.balance);
                events.push({
                    ms: parseTxDate(tx.date).getTime(),
                    id: tx.id || 0,
                    closing: pair.after,
                });
            }
            for (const adj of accAdjs) {
                events.push({
                    ms: parseTxDate(adj.date).getTime(),
                    id: adj.id || 0,
                    closing: round2(Number(adj.new_balance) || 0),
                });
            }
            events.sort((a, b) => (b.ms - a.ms) || (b.id - a.id));

            const computedLatest =
                events.length > 0
                    ? events[0].closing
                    : round2(
                          acc.initial_balance !== undefined && acc.initial_balance !== null
                              ? Number(acc.initial_balance)
                              : acc.balance
                      );
            const drift = round2(acc.balance - computedLatest);

            if (Math.abs(drift) > 0.01) {
                integrityFindings.push(
                    `Account "${acc.name}" (${acc.type}) live balance (${formatCurrencyAmount(acc.balance, { currencyCode: currencyCfg.currencyCode })}) differs from latest computed timeline (${formatCurrencyAmount(computedLatest, { currencyCode: currencyCfg.currencyCode })}) by ${formatCurrencyAmount(drift, { currencyCode: currencyCfg.currencyCode, prefixSign: true })}.`
                );
            }
            if (excludedTxCount > 0) {
                integrityFindings.push(
                    `Account "${acc.name}" has ${excludedTxCount} transaction(s) with Affect Account Balance turned OFF (recorded only, does not change balance).`
                );
            }
            if (accAdjs.length > 0) {
                integrityFindings.push(
                    `Account "${acc.name}" has ${accAdjs.length} manual balance adjustment record(s) locking earlier closing balances.`
                );
            }
            if (acc.type !== 'CREDIT' && acc.type !== 'IOU' && acc.balance < 0) {
                integrityFindings.push(
                    `Account "${acc.name}" (${acc.type}) has a negative balance (${formatCurrencyAmount(acc.balance, { currencyCode: currencyCfg.currencyCode })}).`
                );
            }

            return {
                id: acc.id,
                name: acc.name,
                type: acc.type,
                storedBalance: round2(acc.balance),
                initialBalance:
                    acc.initial_balance !== undefined && acc.initial_balance !== null
                        ? round2(Number(acc.initial_balance))
                        : null,
                computedLatestBalance: round2(computedLatest),
                drift,
                txCount: accTxs.length,
                excludedTxCount,
                adjustmentCount: accAdjs.length,
            };
        });

        if (pendingApprovals.length > 0) {
            integrityFindings.push(
                `${pendingApprovals.length} pending scheduled payment(s) are awaiting approval on Dashboard (they do not affect balances until approved).`
            );
        }

        // Build full chronological timeline snippet for the focused account (preserving all adjustments + up to 40 latest entries)
        const selectedTxs = allTxs.filter(
            (t) => t.account_id === selectedAcc.id || t.to_account_id === selectedAcc.id
        );
        const selectedAdjs = allAdjs.filter((a) => a.account_id === selectedAcc.id);

        type TimelineRow = {
            ms: number;
            kind: 'TX' | 'ADJ';
            id: number;
            line: string;
        };

        const timelineRows: TimelineRow[] = [
            ...selectedTxs.map((tx) => {
                const pair = getAccountTxPair(tx, selectedAcc.id, txBalMap[tx.id], selectedAcc.balance);
                const affects = txAffectsBalance(tx);
                let transferPartner = '';
                if (tx.type === 'TRANSFER') {
                    const otherId =
                        tx.account_id === selectedAcc.id ? tx.to_account_id : tx.account_id;
                    const otherAcc = otherId ? accMap.get(otherId) : undefined;
                    const dir = tx.account_id === selectedAcc.id ? 'to' : 'from';
                    transferPartner = otherAcc ? ` [Transfer ${dir} ${otherAcc.name}]` : ' [Transfer]';
                }
                const amtText = formatCurrencyAmount(tx.amount, {
                    currencyCode: currencyCfg.currencyCode,
                });
                const beforeText = formatCurrencyAmount(pair.before, {
                    currencyCode: currencyCfg.currencyCode,
                });
                const afterText = formatCurrencyAmount(pair.after, {
                    currencyCode: currencyCfg.currencyCode,
                });
                return {
                    ms: parseTxDate(tx.date).getTime(),
                    kind: 'TX' as const,
                    id: tx.id || 0,
                    line: `TX ${tx.date} | "${tx.title}" (${tx.type}${transferPartner}) ${amtText} | affects_balance=${affects ? 'ON' : 'OFF'} | bal: ${beforeText} -> ${afterText}`,
                };
            }),
            ...selectedAdjs.map((adj) => {
                const prevText = formatCurrencyAmount(adj.previous_balance, {
                    currencyCode: currencyCfg.currencyCode,
                });
                const newText = formatCurrencyAmount(adj.new_balance, {
                    currencyCode: currencyCfg.currencyCode,
                });
                const deltaText = formatCurrencyAmount(adj.delta, {
                    currencyCode: currencyCfg.currencyCode,
                    prefixSign: true,
                });
                return {
                    ms: parseTxDate(adj.date).getTime(),
                    kind: 'ADJ' as const,
                    id: adj.id || 0,
                    line: `ADJ ${adj.date} | delta ${deltaText} (${prevText} -> ${newText})${adj.note ? ` | note: ${adj.note}` : ''}`,
                };
            }),
        ];

        timelineRows.sort((a, b) => (b.ms - a.ms) || (a.kind !== b.kind ? (b.kind === 'ADJ' ? 1 : -1) : b.id - a.id));

        const adjLines = timelineRows.filter((r) => r.kind === 'ADJ').map((r) => r.line);
        const recentTxLines = timelineRows
            .filter((r) => r.kind === 'TX')
            .slice(0, 40)
            .map((r) => r.line);

        const accountsSummaryText = accountSummaries
            .map((a) => {
                const bal = formatCurrencyAmount(a.storedBalance, { currencyCode: currencyCfg.currencyCode });
                const init =
                    a.initialBalance !== null
                        ? formatCurrencyAmount(a.initialBalance, { currencyCode: currencyCfg.currencyCode })
                        : 'unset';
                return `- ${a.name} (${a.type})${a.id === selectedAcc.id ? ' [FOCUSED]' : ''}: live=${bal}, opening/initial=${init}, txs=${a.txCount} (${a.excludedTxCount} excluded), manual_adjustments=${a.adjustmentCount}, drift=${a.drift}`;
            })
            .join('\n');

        const serializedContext = [
            `APP SETTINGS: currency=${currencyCfg.currencyCode}, accountSystemMode=${accountSystemMode}, balanceDisplayMode=${balanceDisplayMode}, pendingScheduledApprovals=${pendingApprovals.length}`,
            `ALL ACCOUNTS (${accountSummaries.length}):\n${accountsSummaryText}`,
            `AUTOMATED INTEGRITY DIAGNOSTICS:\n${integrityFindings.length > 0 ? integrityFindings.map((f) => `- ${f}`).join('\n') : '- No automatic drift or excluded entries detected across accounts.'}`,
            `FOCUSED ACCOUNT ADJUSTMENTS (${selectedAcc.name}, ${adjLines.length} total):\n${adjLines.length > 0 ? adjLines.join('\n') : '- None'}`,
            `FOCUSED ACCOUNT RECENT TIMELINE (${selectedAcc.name}, showing ${recentTxLines.length} of ${selectedTxs.length} txs):\n${recentTxLines.length > 0 ? recentTxLines.join('\n') : '- No transactions yet'}`,
        ].join('\n\n');

        const contextFingerprint = [
            currencyCfg.currencyCode,
            accountSystemMode,
            balanceDisplayMode,
            pendingApprovals.length,
            selectedAcc.id,
            ...accountSummaries.map(
                (a) => `${a.id}:${a.storedBalance}:${a.initialBalance}:${a.txCount}:${a.excludedTxCount}:${a.adjustmentCount}`
            ),
        ].join('|');

        return {
            capturedAt: new Date().toISOString(),
            currencyCode: currencyCfg.currencyCode,
            accountSystemMode,
            balanceDisplayMode,
            selectedAccountId: selectedAcc.id,
            selectedAccountName: selectedAcc.name,
            totalTransactions: allTxs.length,
            totalAdjustments: allAdjs.length,
            pendingApprovalsCount: pendingApprovals.length,
            accounts: accountSummaries,
            integrityFindings,
            contextFingerprint,
            serializedContext,
            completeness: {
                hasAccounts: accounts.length > 0,
                hasAllTransactions: true,
                hasAllAdjustments: true,
                hasAppSettings: true,
                hasPendingApprovals: true,
                hasSelectedAccount: Boolean(selectedAcc?.name),
            },
        };
    } catch (err) {
        console.warn('[BalanceFixAiService] Failed to build whole-app context:', err);
        return null;
    }
};

/**
 * Queries the best available Gemini reasoning model in strictly READ-ONLY advisory mode.
 * Returns actionable step-by-step instructions for Fix Balances & History only when whole-app context is valid.
 */
export const askBalanceFixGuide = async (
    rawPrompt: string,
    context: BalanceFixWholeAppContext | null | undefined,
    language: string = 'en'
): Promise<AskBalanceFixResult> => {
    const statusBefore = await getBalanceFixAiStatus();
    const contextCheck = hasWholeAppContext(context);
    if (!contextCheck.valid || !context) {
        return {
            ok: false,
            error: contextCheck.reason || 'Whole-app context is required before AI can guide balance fixes.',
            remainingToday: statusBefore.remainingToday,
        };
    }

    const trimmed = (rawPrompt || '').trim();
    if (!statusBefore.configured) {
        return {
            ok: false,
            error: 'No Gemini API key or proxy is configured.',
            remainingToday: statusBefore.remainingToday,
        };
    }

    if (trimmed.length < MIN_BALANCE_FIX_PROMPT_CHARS) {
        return {
            ok: false,
            error: `Please enter at least ${MIN_BALANCE_FIX_PROMPT_CHARS} characters describing your balance issue.`,
            remainingToday: statusBefore.remainingToday,
        };
    }

    if (trimmed.length > MAX_BALANCE_FIX_PROMPT_CHARS) {
        return {
            ok: false,
            error: `Prompt exceeds ${MAX_BALANCE_FIX_PROMPT_CHARS} character limit.`,
            remainingToday: statusBefore.remainingToday,
        };
    }

    const cacheKey = `${normalizeCacheKey(trimmed, language)}::${context.contextFingerprint}`;
    const cache = await readCache();
    const cachedHit = cache.find((entry) => entry.key === cacheKey);
    if (cachedHit) {
        return {
            ok: true,
            answer: cachedHit.answer,
            fromCache: true,
            modelUsed: cachedHit.modelUsed,
            remainingToday: statusBefore.remainingToday,
        };
    }

    if (statusBefore.remainingToday <= 0) {
        return {
            ok: false,
            error: `Daily AI Balance Advisor limit reached (${MAX_DAILY_BALANCE_FIX_QUERIES}/${MAX_DAILY_BALANCE_FIX_QUERIES}). Try again tomorrow or use the manual Fix Balances timeline below.`,
            remainingToday: 0,
        };
    }

    if (statusBefore.cooldownSecondsLeft > 0) {
        return {
            ok: false,
            error: `Please wait ${statusBefore.cooldownSecondsLeft}s before sending another Balance Fix question.`,
            remainingToday: statusBefore.remainingToday,
            cooldownSecondsLeft: statusBefore.cooldownSecondsLeft,
        };
    }

    const creds = await resolveGeminiCredentials();
    const langLabel = language === 'hi' ? 'Hindi' : language === 'gu' ? 'Gujarati' : 'English';

    const systemPrompt =
        `You are CleverCash's READ-ONLY Balance Fix Advisor running in strictly step-by-step guidance mode.\n` +
        `CRITICAL RULES:\n` +
        `1. You have NO write/tool/mutation access to the user's database. NEVER claim you fixed, edited, or adjusted anything.\n` +
        `2. Provide concise, numbered step-by-step instructions in ${langLabel} telling the user EXACTLY what to tap in CleverCash using the real UI:\n` +
        `   - In "Fix Balances & History": switch between "Timeline" and "Adjustments" tabs, tap a transaction row ("After Tx" / "Before Tx") or "Set at Date", pick the exact calibration mode among:\n` +
        `     * "This Point & Later (Keep Older Locked)"\n` +
        `     * "Recalculate All Later From This Balance"\n` +
        `     * "Reflect Across Entire History (Older & Later)"\n` +
        `     * "This & Older Only (Keep Current Balance Fixed)"\n` +
        `   - Or in "Adjustments" tab: tap "Edit" ("Update Current & Later Balances" vs "Keep Current Balance Unchanged (Fix Older)") or "Remove / Reverse".\n` +
        `   - Also check Dashboard Pending Approvals, "Affect account balance" OFF entries, or cross-account Transfers when relevant.\n` +
        `3. Ground every number, account name, and adjustment strictly in the Whole-App Context below. Keep total answer under 180 words.\n\n` +
        `CLEVERCASH WHOLE-APP CONTEXT:\n${context.serializedContext}`;

    try {
        let answerText = '';
        let modelUsed: string | undefined;

        if (creds.source === 'proxy' && creds.proxyUrl) {
            const resp = await fetch(creds.proxyUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    mode: 'balance_fix_readonly',
                    prompt: trimmed,
                    language,
                    wholeAppContext: context.serializedContext,
                    preferredModels: [...BALANCE_FIX_MODEL_ORDER],
                }),
            });
            if (!resp.ok) {
                throw new Error(`AI proxy error (${resp.status})`);
            }
            const json = await resp.json();
            answerText = String(json?.answer || json?.text || '').trim();
            modelUsed = typeof json?.model === 'string' ? json.model : 'proxy';
        } else if (creds.apiKey) {
            const res = await callGeminiModelsWithFallback(
                BALANCE_FIX_MODEL_ORDER,
                creds.apiKey,
                systemPrompt,
                trimmed,
                { temperature: 0.15, maxOutputTokens: 1100 }
            );
            answerText = res.answer;
            modelUsed = res.modelUsed;
        }

        if (!answerText) {
            throw new Error('Empty response received from Balance Fix AI.');
        }

        const usage = await readUsage();
        const nextUsage: BalanceFixUsageRecord = {
            dateKey: getTodayDateKey(),
            count: usage.count + 1,
            lastQueryAt: Date.now(),
        };
        await Promise.all([
            writeUsage(nextUsage),
            writeCacheEntry(cacheKey, answerText, modelUsed),
        ]);

        return {
            ok: true,
            answer: answerText,
            fromCache: false,
            modelUsed,
            remainingToday: Math.max(0, MAX_DAILY_BALANCE_FIX_QUERIES - nextUsage.count),
        };
    } catch (err: any) {
        return {
            ok: false,
            error: err?.message || 'Unable to reach AI Balance Advisor right now.',
            remainingToday: statusBefore.remainingToday,
        };
    }
};
