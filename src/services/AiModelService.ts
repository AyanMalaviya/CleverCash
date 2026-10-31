// src/services/AiModelService.ts
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform, AppState, AppStateStatus } from 'react-native';
import * as Notifications from 'expo-notifications';
import { initLlama, LlamaContext } from 'llama.rn';
import { openDatabase } from '../database/db';
import { getCategories, getAccounts } from '../database/services';
import { Account } from '../types/database';
import {
    loadStoredTimezone,
    getUserLocalTimeDetails,
    convertUtcIsoToLocal,
    LocalTimeDetails,
} from '../utils/dateUtils';

export type ModelId = 'qwen-3.5-2b' | 'qwen-3.5-4b' | 'gemma-4-e2b';
export type ModelStatus = 'not_downloaded' | 'downloading' | 'paused' | 'ready' | 'error';

// ─────────────────────────────────────────────────────────────────────────────
// REAL ON-DEVICE LLAMA.RN INFERENCE CONTEXT FOR CLEVERAI CORE
// ─────────────────────────────────────────────────────────────────────────────
let activeLlamaContext: LlamaContext | null = null;
let activeLlamaModelId: string | null = null;

export const getActiveLlamaContext = (): LlamaContext | null => {
    return activeLlamaContext;
};

export interface AiModelSpec {
    id: ModelId;
    name: string;
    tagline: string;
    provider: string;
    ramUsage: string;
    deviceRequirement: string;
    speedRating: string;
    sizeBytes: number;
    sizeFormatted: string;
    badge: string;
    badgeColor: string;
    badgeBg: string;
    description: string;
    downloadUrl: string;
    status: ModelStatus;
    progressPercent: number; // 0 - 100
    downloadedBytes: number;
    downloadSpeed?: string;
    filePath?: string;
    verifiedOnDisk?: boolean;
    isActive: boolean;
    // Optional compatibility aliases
    parameters?: string;
    precision?: string;
    ramRequired?: string;
}

const STORAGE_KEY_PREFIX_STATUS = '@clevercash_model_status_';
const STORAGE_KEY_PREFIX_PROGRESS = '@clevercash_model_progress_';
const STORAGE_KEY_PREFIX_RESUME = '@clevercash_model_resume_';
const STORAGE_KEY_ACTIVE_MODEL = '@clevercash_active_model_id';

const MODEL_SPECS_BASE: Record<ModelId, Omit<AiModelSpec, 'status' | 'progressPercent' | 'downloadedBytes' | 'downloadSpeed' | 'filePath' | 'verifiedOnDisk' | 'isActive'>> = {
    'qwen-3.5-2b': {
        id: 'qwen-3.5-2b',
        name: 'Fast AI',
        tagline: 'Instant financial answers with the lowest memory footprint',
        provider: 'On-Device Engine',
        ramUsage: '~1.2 GB RAM',
        deviceRequirement: 'Works smoothly on all 4 GB+ phones (Recommended)',
        speedRating: 'Ultra Fast',
        sizeBytes: 1280835840, // ~1.19 GB
        sizeFormatted: '1.19 GB',
        badge: 'RECOMMENDED • FASTEST',
        badgeColor: '#059669',
        badgeBg: '#d1fae5',
        downloadUrl: 'https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/main/Qwen3.5-2B-Q4_K_M.gguf',
        description: 'Optimized for instant responses and daily spending queries. Extremely lightweight on battery and memory, running smoothly on virtually any phone without memory pressure.',
        parameters: '~1.2 GB RAM',
        precision: 'Fast Offline',
        ramRequired: '~1.2 GB RAM',
    },
    'qwen-3.5-4b': {
        id: 'qwen-3.5-4b',
        name: 'Pro AI',
        tagline: 'Deep financial analysis, budget allocations & debt strategies',
        provider: 'On-Device Engine',
        ramUsage: '~2.5 GB RAM',
        deviceRequirement: 'Requires 8 GB+ RAM phone (Heavy on 4-6 GB phones)',
        speedRating: 'Fast (Deep Analysis)',
        sizeBytes: 2740937888, // ~2.55 GB
        sizeFormatted: '2.55 GB',
        badge: 'PRO • 8 GB+ RAM',
        badgeColor: '#7c3aed',
        badgeBg: '#ede9fe',
        downloadUrl: 'https://huggingface.co/unsloth/Qwen3.5-4B-GGUF/resolve/main/Qwen3.5-4B-Q4_K_M.gguf',
        description: 'Provides thorough multi-step reasoning for customized 50/30/20 budgets. Due to its large 2.55 GB footprint, it requires a phone with at least 8 GB RAM to avoid out-of-memory pressure.',
        parameters: '~2.5 GB RAM',
        precision: 'Deep Reasoning',
        ramRequired: '~2.5 GB RAM',
    },
    'gemma-4-e2b': {
        id: 'gemma-4-e2b',
        name: 'Standard AI',
        tagline: 'Balanced on-device offline intelligence for daily tracking',
        provider: 'On-Device Engine',
        ramUsage: '~2.2 GB RAM',
        deviceRequirement: 'Recommended for 6 GB+ RAM phones',
        speedRating: 'Fast',
        sizeBytes: 3106738272, // ~2.89 GB
        sizeFormatted: '2.89 GB',
        badge: 'BALANCED',
        badgeColor: '#0284c7',
        badgeBg: '#e0f2fe',
        downloadUrl: 'https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/resolve/main/gemma-4-E2B-it-Q4_K_M.gguf',
        description: 'A balanced offline engine for transaction categorization, spending velocity, and category thresholds.',
        parameters: '~2.2 GB RAM',
        precision: 'Standard Offline',
        ramRequired: '~2.2 GB RAM',
    },
};

interface ModelState {
    status: ModelStatus;
    progressPercent: number;
    downloadedBytes: number;
    downloadSpeed?: string;
    filePath?: string;
    verifiedOnDisk?: boolean;
}

const modelStates: Record<ModelId, ModelState> = {
    'qwen-3.5-2b': { status: 'not_downloaded', progressPercent: 0, downloadedBytes: 0 },
    'qwen-3.5-4b': { status: 'not_downloaded', progressPercent: 0, downloadedBytes: 0 },
    'gemma-4-e2b': { status: 'not_downloaded', progressPercent: 0, downloadedBytes: 0 },
};

let activeModelId: ModelId = 'qwen-3.5-2b';
let activeDownloadResumable: FileSystem.DownloadResumable | null = null;
let activeDownloadingId: ModelId | null = null;
let isUserInitiatedPause = false;

type ModelRegistryListener = (models: AiModelSpec[], active: AiModelSpec) => void;
const listeners = new Set<ModelRegistryListener>();

const getModelsDirectory = (): string => {
    const base = FileSystem.documentDirectory || '';
    return `${base}ai_models/`;
};

export const getModelFilePath = (id: ModelId): string => {
    return `${getModelsDirectory()}${id}.gguf`;
};

const ensureModelsDirectory = async (): Promise<boolean> => {
    if (Platform.OS === 'web') return true;
    try {
        const dir = getModelsDirectory();
        if (!dir) return false;
        const info = await FileSystem.getInfoAsync(dir);
        if (!info.exists) {
            await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
        }
        return true;
    } catch (e) {
        console.warn('[AiModelService] ensureModelsDirectory error:', e);
        return false;
    }
};

/**
 * Matches a filename to its corresponding ModelId, supporting standard names, original HF names, and keywords.
 */
export const matchModelIdFromFileName = (fileName: string): ModelId | null => {
    const clean = fileName.toLowerCase().replace(/[\-_]/g, '');
    for (const id of Object.keys(MODEL_SPECS_BASE) as ModelId[]) {
        if (fileName === `${id}.gguf` || fileName.toLowerCase() === `${id}.gguf`.toLowerCase()) return id;
        const spec = MODEL_SPECS_BASE[id];
        const orig = spec.downloadUrl.split('/').pop();
        if (orig && fileName.toLowerCase() === orig.toLowerCase()) return id;
    }
    // Keyword fallback
    if (clean.includes('qwen') && clean.includes('2b')) return 'qwen-3.5-2b';
    if (clean.includes('qwen') && clean.includes('4b')) return 'qwen-3.5-4b';
    if (clean.includes('gemma') && (clean.includes('e2b') || clean.includes('2b'))) return 'gemma-4-e2b';
    return null;
};

/**
 * Scans storage directories to locate model weights for the specified ID.
 * If found in an alternate directory or with an alternate name, relocates it to standard path.
 */
export const resolveModelFileOnDisk = async (
    id: ModelId
): Promise<{ path: string; size: number; exists: boolean } | null> => {
    if (Platform.OS === 'web') return null;

    const baseDoc = FileSystem.documentDirectory || '';
    const standardPath = getModelFilePath(id);

    // 1. Direct standard path check
    try {
        const directInfo = await FileSystem.getInfoAsync(standardPath);
        if (directInfo.exists && typeof directInfo.size === 'number' && directInfo.size > 0) {
            return { path: standardPath, size: directInfo.size, exists: true };
        }
    } catch {}

    const searchDirs = [
        `${baseDoc}ai_models/`,
        `${baseDoc}models/`,
        baseDoc,
    ];

    // 2. Scan search directories for matching files
    for (const dir of searchDirs) {
        try {
            const dirInfo = await FileSystem.getInfoAsync(dir);
            if (!dirInfo.exists) continue;

            const fileNames = await FileSystem.readDirectoryAsync(dir);
            for (const name of fileNames) {
                if (!name.endsWith('.gguf')) continue;
                const matched = matchModelIdFromFileName(name);
                if (matched === id) {
                    const filePath = `${dir}${name}`;
                    const info = await FileSystem.getInfoAsync(filePath);
                    if (info.exists && typeof info.size === 'number' && info.size > 0) {
                        // Relocate to standard path so all future checks are instant
                        if (filePath !== standardPath) {
                            try {
                                await ensureModelsDirectory();
                                await FileSystem.moveAsync({ from: filePath, to: standardPath });
                                return { path: standardPath, size: info.size, exists: true };
                            } catch {
                                return { path: filePath, size: info.size, exists: true };
                            }
                        }
                        return { path: filePath, size: info.size, exists: true };
                    }
                }
            }
        } catch {}
    }

    return null;
};

export const loadOnDeviceGemmaModel = async (
    modelId: ModelId = 'qwen-3.5-2b',
    onProgress?: (progress: number) => void
): Promise<LlamaContext> => {
    const spec = MODEL_SPECS_BASE[modelId];
    const resolved = await resolveModelFileOnDisk(modelId);

    if (!resolved || !resolved.exists || resolved.size < spec.sizeBytes * 0.70) {
        modelStates[modelId].status = 'not_downloaded';
        notifyListeners();
        throw new Error(
            `Model weights file for ${spec?.name || modelId} was deleted or not found on device storage. Please select another downloaded model or re-download.`
        );
    }

    const filePath = resolved.path;

    if (activeLlamaContext && activeLlamaModelId === modelId) {
        return activeLlamaContext;
    }

    if (activeLlamaContext) {
        try {
            await activeLlamaContext.release();
        } catch {}
        activeLlamaContext = null;
        activeLlamaModelId = null;
    }

    try {
        // Generous context sizing with single sequence slot (n_parallel: 1)
        const ctxSize = modelId === 'qwen-3.5-4b' ? 3072 : 4096;

        const initPromise = initLlama(
            {
                model: filePath,
                n_ctx: ctxSize,
                n_batch: 512,
                n_ubatch: 512,
                n_parallel: 1, // Single sequence slot: reduces KV cache memory by up to ~87.5%
                n_threads: 4,
                n_gpu_layers: 0,
                no_extra_bufts: true, // Disables redundant weight repacking buffers to save RAM
                use_mmap: true, // Memory-map weights from flash storage rather than copying entire model to anonymous RAM
                use_mlock: false,
                ctx_shift: true,
            },
            onProgress
        );

        activeLlamaContext = await Promise.race([
            initPromise,
            new Promise<never>((_, reject) =>
                setTimeout(
                    () =>
                        reject(
                            new Error(
                                `Model initialization timed out after 45 seconds. Your device may be low on available RAM to run ${spec?.name || modelId}. Try using Fast AI.`
                            )
                        ),
                    45000
                )
            ),
        ]);
        activeLlamaModelId = modelId;
        return activeLlamaContext;
    } catch (err: any) {
        activeLlamaContext = null;
        activeLlamaModelId = null;
        console.error(`[AiModelService] Failed to load ${spec?.name || modelId}:`, err);
        throw new Error(
            `Failed to load ${spec?.name || modelId} into device memory: ${err?.message || 'Out of memory or unsupported model architecture'}.`
        );
    }
};

/**
 * Explicitly releases active Llama model context from device RAM.
 * Frees 1.2 GB - 2.8 GB back to the Android OS.
 */
export const unloadActiveAiModel = async (): Promise<void> => {
    if (activeLlamaContext) {
        try {
            await activeLlamaContext.release();
        } catch (e) {
            console.warn('[AiModelService] Error releasing Llama context:', e);
        }
        activeLlamaContext = null;
        activeLlamaModelId = null;
        console.log('[AiModelService] Released active AI model context from device memory.');
    }
};

let modelUnloadTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Schedules unloading the AI model after a grace delay (e.g. after exiting AI Chat).
 */
export const scheduleAiModelUnload = (delayMs: number = 30000) => {
    cancelAiModelUnload();
    modelUnloadTimer = setTimeout(() => {
        unloadActiveAiModel().catch(() => {});
        modelUnloadTimer = null;
    }, delayMs);
};

/**
 * Cancels any scheduled AI model unload (e.g. when user re-enters AI Chat).
 */
export const cancelAiModelUnload = () => {
    if (modelUnloadTimer) {
        clearTimeout(modelUnloadTimer);
        modelUnloadTimer = null;
    }
};

export const cleanAiOutput = (text: string): string => {
    if (!text) return '';
    let cleaned = text;

    // 1. Strip complete thought & reasoning blocks
    cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '');
    cleaned = cleaned.replace(/<thought>[\s\S]*?<\/thought>/gi, '');
    cleaned = cleaned.replace(/<\|channel\>thought[\s\S]*?<channel\|>/gi, '');

    // 2. Strip unclosed / truncated thought blocks (e.g. if generation hit max tokens)
    cleaned = cleaned.replace(/<think>[\s\S]*$/gi, '');
    cleaned = cleaned.replace(/<thought>[\s\S]*$/gi, '');
    cleaned = cleaned.replace(/<\|channel\>thought[\s\S]*$/gi, '');

    // 3. Strip stray "Thinking Process:" headers or monologue traces
    cleaned = cleaned.replace(/(?:^|\n)(?:Thinking Process:?|Reasoning Process:?)[\s\S]*?(?=\n\n[A-Z0-9#*-]|\n\n\d\.|$)/gi, '');

    // 4. Strip turn boundaries and special tokens
    cleaned = cleaned
        .replace(/<\/?(?:start|end)_of_(?:turn|text)>/gi, '')
        .replace(/<\/?(?:eos|bos|im_end|im_start|endoftext|channel|thought|think)>/gi, '')
        .replace(/<\|(?:channel|thought|think|im_end|im_start|endoftext)[^>]*>/gi, '')
        .replace(/\[\/?s\]/gi, '')
        .replace(/<\|[^>]+>/g, '')
        .trim();

    // 5. Strip trailing "Note:" / "**Note:**" / "*(Note:...)*" / "Note that..." / disclaimers
    cleaned = cleaned
        .replace(/(?:\r?\n)+\s*[*_(\[]*\s*(?:Note:?|Notes:?|Note that|Please note:?|Important note:?|Disclaimer:?)[\s\S]*$/i, '')
        .trim();

    // 6. Strip standalone note lines or bullets (e.g. "• Note: ...", "- Note: ...")
    cleaned = cleaned.replace(/(?:\r?\n)\s*[-*•]\s*[*_(\[]*\s*(?:Note|Notes)\s*:\s*[^\r\n]*/gi, '');

    // 7. Strip inline note suffixes in transaction lines (e.g. ", Note: foo", " - Note: foo", "(Note: foo)")
    cleaned = cleaned.replace(/[,;-]?\s*\(?[*_]*\b(?:Note|Notes)\b\s*:\s*[^)\r\n]+\)?/gi, '');

    return cleaned.trim();
};

// ─────────────────────────────────────────────────────────────────────────────
// RAW ON-DEVICE INFERENCE ENGINE
// Connects directly to the loaded model without RAG, tool calling, or parsing
// ─────────────────────────────────────────────────────────────────────────────
export const runRawAiInference = async (
    prompt: string,
    onToken?: (token: string) => void
): Promise<string> => {
    const activeId = activeModelId;
    const spec = MODEL_SPECS_BASE[activeId];

    if (modelStates[activeId].status !== 'ready') {
        throw new Error(
            `${spec.name} is not downloaded or ready. Please download the model first from the model switcher.`
        );
    }

    if (!activeLlamaContext || activeLlamaModelId !== activeId) {
        await loadOnDeviceGemmaModel(activeId);
    }

    if (!activeLlamaContext) {
        throw new Error('On-device AI engine could not be initialized.');
    }

    const currentModelId = (activeLlamaModelId || activeModelId || '').toLowerCase();
    const isQwen = currentModelId.includes('qwen');

    const stopTokens = [
        '<end_of_turn>',
        '</end_of_turn>',
        '<start_of_turn>',
        '</start_of_turn>',
        '<end_of_text>',
        '</end_of_text>',
        '<eos>',
        '</eos>',
        '<|im_end|>',
        '<|im_start|>',
        '<|endoftext|>',
        'User:',
        'user\n',
        'Model:',
        'model\n',
        'Assistant:',
        'assistant\n',
    ];

    let formattedPrompt: string;
    if (isQwen) {
        // Fast Mode: suppresses CoT reasoning monologue so model replies instantly
        formattedPrompt = `<|im_start|>system\nYou are a helpful on-device AI assistant.<|im_end|>\n<|im_start|>user\n/no_think\n${prompt}<|im_end|>\n<|im_start|>assistant\n<think>\n</think>\n`;
    } else {
        formattedPrompt = `<start_of_turn>system\nYou are a helpful on-device AI assistant.<end_of_turn>\n<start_of_turn>user\n${prompt}<end_of_turn>\n<start_of_turn>model\n`;
    }

    // Clear KV cache before inference
    try {
        await activeLlamaContext.clearCache(true);
    } catch {}

    let generatedText = '';
    let isInsideThought = false;
    let streamBuffer = '';

    try {
        const result = await activeLlamaContext.completion(
            {
                prompt: formattedPrompt,
                n_predict: 512,
                temperature: 0.7,
                top_k: 64,
                top_p: 0.95,
                stop: stopTokens,
            },
            (data) => {
                if (data.token) {
                    generatedText += data.token;
                    streamBuffer += data.token;

                    // Filter thought blocks if model attempts internal thinking
                    if (/<(?:think|thought)|<\|channel>thought/i.test(streamBuffer)) {
                        isInsideThought = true;
                    }
                    if (isInsideThought && /<\/(?:think|thought)>|<channel\|>/i.test(streamBuffer)) {
                        isInsideThought = false;
                        streamBuffer = '';
                        return;
                    }

                    if (!isInsideThought) {
                        const sanitized = data.token
                            .replace(/<\/?(?:start|end)_of_(?:turn|text)>/gi, '')
                            .replace(/<\|im_(?:end|start)\|>/gi, '')
                            .replace(/<\/?(?:channel|thought|think)>/gi, '')
                            .replace(/<\|[^>]*>/g, '');
                        if (sanitized && onToken) {
                            onToken(sanitized);
                        }
                    }
                }
            }
        );

        const raw = result?.text || generatedText || '';
        return cleanAiOutput(raw) || 'I processed your request but could not produce a response.';
    } catch (err: any) {
        console.error('[AiModelService] Error during inference:', err);
        if (err?.message && /context|overflow|full|out of memory/i.test(err.message)) {
            try {
                await activeLlamaContext?.release();
            } catch {}
            activeLlamaContext = null;
            activeLlamaModelId = null;
        }
        throw err;
    } finally {
        try {
            await activeLlamaContext?.clearCache(true);
        } catch {}
    }
};

export const runGemmaInference = runRawAiInference;

// ─────────────────────────────────────────────────────────────────────────────
// 2-TURN SQL TOOL CALLING ENGINE
// Turn 1: On-device model translates natural question to SQL tool call
// Execution: SQLite executes read-only query + TypeScript computes math totals
// Turn 2: Model synthesizes verified results into clean final answer
// ─────────────────────────────────────────────────────────────────────────────

export interface TwoTurnQueryResult {
    answer: string;
    sqlQuery?: string;
    queryResults?: any[];
    rowCount?: number;
    computedTotal?: number;
    sqlError?: string;
}

export interface SqlExecutionResult {
    rows: any[];
    normalizedSql: string;
}

/**
 * Injects timezone offset into SQLite datetime functions and ensures calculations occur in user local time.
 */
export const normalizeSqlTimezone = (sql: string, offset: string): string => {
    // 1. datetime('now' ...), date('now' ...), time('now' ...)
    let s = sql.replace(/\b(datetime|date|time)\s*\(\s*(['"])now\2(\s*\)|\s*,\s*([^)]*)\))/gi, (match, fn, q, fullRest, argsAfter) => {
        if (!argsAfter) {
            return `${fn}('now', '${offset}')`;
        }
        const trimmedArgs = argsAfter.trim();
        if (/^['"][+-]\d{2}:\d{2}['"]/i.test(trimmedArgs) || /^['"]localtime['"]/i.test(trimmedArgs)) {
            return match;
        }
        return `${fn}('now', '${offset}', ${trimmedArgs})`;
    });

    // 2. strftime(format, 'now' ...)
    s = s.replace(/\bstrftime\s*\(\s*(['"][^'"]+['"])\s*,\s*(['"])now\2(\s*\)|\s*,\s*([^)]*)\))/gi, (match, fmt, q, fullRest, argsAfter) => {
        if (!argsAfter) {
            return `strftime(${fmt}, 'now', '${offset}')`;
        }
        const trimmedArgs = argsAfter.trim();
        if (/^['"][+-]\d{2}:\d{2}['"]/i.test(trimmedArgs) || /^['"]localtime['"]/i.test(trimmedArgs)) {
            return match;
        }
        return `strftime(${fmt}, 'now', '${offset}', ${trimmedArgs})`;
    });

    // 3. date(transactions.date), datetime(date), time(date), etc.
    s = s.replace(/\b(datetime|date|time)\s*\(\s*([a-zA-Z0-9_]+\.)?date(\s*\)|\s*,\s*([^)]*)\))/gi, (match, fn, prefix, fullRest, argsAfter) => {
        const col = (prefix || '') + 'date';
        if (!argsAfter) {
            return `${fn}(${col}, '${offset}')`;
        }
        const trimmedArgs = argsAfter.trim();
        if (/^['"][+-]\d{2}:\d{2}['"]/i.test(trimmedArgs) || /^['"]localtime['"]/i.test(trimmedArgs)) {
            return match;
        }
        return `${fn}(${col}, '${offset}', ${trimmedArgs})`;
    });

    // 4. strftime(format, transactions.date ...)
    s = s.replace(/\bstrftime\s*\(\s*(['"][^'"]+['"])\s*,\s*([a-zA-Z0-9_]+\.)?date(\s*\)|\s*,\s*([^)]*)\))/gi, (match, fmt, prefix, fullRest, argsAfter) => {
        const col = (prefix || '') + 'date';
        if (!argsAfter) {
            return `strftime(${fmt}, ${col}, '${offset}')`;
        }
        const trimmedArgs = argsAfter.trim();
        if (/^['"][+-]\d{2}:\d{2}['"]/i.test(trimmedArgs) || /^['"]localtime['"]/i.test(trimmedArgs)) {
            return match;
        }
        return `strftime(${fmt}, ${col}, '${offset}', ${trimmedArgs})`;
    });

    return s;
};

export const repairSqlSyntax = (sql: string): string => {
    if (!sql) return sql;
    let s = sql.trim().replace(/;+$/, '');

    // 1. Fix misplaced JOIN clauses appearing after WHERE clause
    const whereMatch = s.match(/\bWHERE\b/i);
    if (whereMatch && whereMatch.index !== undefined) {
        const whereIdx = whereMatch.index;
        const afterWhere = s.slice(whereIdx);

        // Match any [LEFT|RIGHT|INNER|CROSS] JOIN <table> [alias] ON <condition>
        const joinRegex = /\b((?:LEFT\s+|RIGHT\s+|INNER\s+|CROSS\s+)?JOIN\s+[a-zA-Z0-9_]+(?:\s+[a-zA-Z0-9_]+)?\s+ON\s+[\s\S]+?)(?=\s+(?:WHERE|GROUP\s+BY|ORDER\s+BY|LIMIT\b|HAVING\b|$)|;|$)/gi;

        const foundJoins: string[] = [];
        let match: RegExpExecArray | null;
        while ((match = joinRegex.exec(afterWhere)) !== null) {
            foundJoins.push(match[1].trim());
        }

        if (foundJoins.length > 0) {
            let cleanedAfterWhere = afterWhere.replace(joinRegex, '').trim();
            // Remove any dangling AND/OR left behind
            cleanedAfterWhere = cleanedAfterWhere.replace(/\b(?:AND|OR)\s*$/i, '').trim();
            const beforeWhere = s.slice(0, whereIdx).trim();
            s = `${beforeWhere} ${foundJoins.join(' ')} ${cleanedAfterWhere}`.trim();
        }
    }

    // 2. Wrap unparenthesized OR chains in WHERE when preceded by AND
    s = s.replace(
        /\bAND\s+(?![\s(])((?:(?:LOWER\([^)]+\)|[a-zA-Z0-9_.]+)\s+LIKE\s+['"][^'"]+['"]\s+OR\s+)+(?:(?:LOWER\([^)]+\)|[a-zA-Z0-9_.]+)\s+LIKE\s+['"][^'"]+['"]))/gi,
        'AND ($1)'
    );

    return s;
};

export const executeReadOnlySql = async (
    sql: string,
    tzOffset: string = '+00:00',
    userTz?: string
): Promise<SqlExecutionResult> => {
    let trimmed = sql.trim().replace(/;+$/, '');
    trimmed = trimmed.replace(/^```(?:sql)?/i, '').replace(/```$/, '').trim();

    // Repair syntax quirks (e.g. model outputting JOIN after WHERE)
    trimmed = repairSqlSyntax(trimmed);

    const firstWord = trimmed.split(/\s+/)[0]?.toUpperCase();
    if (firstWord !== 'SELECT' && firstWord !== 'WITH') {
        throw new Error('Only read-only SELECT queries are permitted.');
    }

    const forbiddenPatterns = [
        /\bINSERT\b/i,
        /\bUPDATE\b/i,
        /\bDELETE\b/i,
        /\bDROP\b/i,
        /\bALTER\b/i,
        /\bCREATE\b/i,
        /\bREPLACE\b/i,
        /\bTRUNCATE\b/i,
        /\bATTACH\b/i,
        /\bDETACH\b/i,
        /\bPRAGMA\b/i,
    ];
    for (const pattern of forbiddenPatterns) {
        if (pattern.test(trimmed)) {
            throw new Error('Query contains forbidden modification keywords.');
        }
    }

    // Automatically ensure SQLite queries compute and return user local timezone
    const normalizedSql = normalizeSqlTimezone(trimmed, tzOffset);

    let finalSql = normalizedSql;
    const isAggregate = /\b(?:SUM|COUNT|AVG|MIN|MAX)\s*\(/i.test(finalSql);
    if (!isAggregate && !/\bLIMIT\b/i.test(finalSql)) {
        finalSql += ' LIMIT 50';
    }

    const db = await openDatabase();
    const rawRows = await db.getAllAsync(finalSql);

    // Normalize any UTC ISO date strings in returned rows to user local timezone format
    const rows = rawRows.map((row: any) => {
        if (!row || typeof row !== 'object') return row;
        const normalizedRow: any = { ...row };
        for (const [key, val] of Object.entries(normalizedRow)) {
            if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/i.test(val)) {
                normalizedRow[key] = convertUtcIsoToLocal(val, userTz);
            }
        }
        return normalizedRow;
    });

    return { rows, normalizedSql };
};

export const extractSqlQuery = (rawText: string): string | null => {
    if (!rawText) return null;

    // 1. Tool call tag: <tool_call> ... </tool_call>
    const toolCallMatch = rawText.match(/<tool_call>([\s\S]*?)(?:<\/tool_call>|$)/i);
    if (toolCallMatch) {
        const inner = toolCallMatch[1].trim();
        if (inner.startsWith('{') && inner.endsWith('}')) {
            try {
                const parsed = JSON.parse(inner);
                if (parsed.sql) return cleanSql(parsed.sql);
                if (parsed.arguments?.sql) return cleanSql(parsed.arguments.sql);
            } catch {}
        }
        if (isPotentialSql(inner)) {
            return cleanSql(inner);
        }
    }

    // 2. Code block ```sql ... ```
    const codeBlockMatch = rawText.match(/```(?:sql)?\s*([\s\S]*?)```/i);
    if (codeBlockMatch && isPotentialSql(codeBlockMatch[1])) {
        return cleanSql(codeBlockMatch[1]);
    }

    // 3. JSON format
    const jsonMatch = rawText.match(/\{[\s\S]*?"sql"\s*:\s*"([\s\S]*?)"[\s\S]*?\}/);
    if (jsonMatch) {
        try {
            const parsed = JSON.parse(jsonMatch[0]);
            if (parsed.sql) return cleanSql(parsed.sql);
            if (parsed.arguments?.sql) return cleanSql(parsed.arguments.sql);
        } catch {}
    }

    // 4. Raw SQL starting with SELECT or WITH
    const trimmed = rawText.trim();
    if (isPotentialSql(trimmed)) {
        return cleanSql(trimmed);
    }

    return null;
};

const isPotentialSql = (text: string): boolean => {
    const clean = text.trim();
    return /^SELECT\b/i.test(clean) || /^WITH\b/i.test(clean);
};

const cleanSql = (sql: string): string => {
    return sql
        .replace(/^```(?:sql)?/i, '')
        .replace(/```$/, '')
        .trim()
        .replace(/;+$/, '');
};

const buildTurn1SystemPrompt = (
    categories: string[],
    accounts: string[],
    currencySymbol: string,
    tzDetails: LocalTimeDetails,
    recentTitles: string[] = []
): string => {
    const titlesSnippet = recentTitles.length > 0
        ? `\nRecent Recorded Titles: [${recentTitles.map((t) => `'${t}'`).join(', ')}]`
        : '';

    return `You are CleverAI, an expert SQLite financial assistant for CleverCash.
Convert user questions into a single read-only SQLite SELECT query.

USER LOCAL TIME:
- Timezone: ${tzDetails.tzDisplay} (offset: '${tzDetails.offset}')
- Today: ${tzDetails.localDate} (${tzDetails.dayOfWeek})
- This Month: >= '${tzDetails.startOfMonthDate}'
- This Week: >= '${tzDetails.startOfWeekDate}'
- This Year: >= '${tzDetails.startOfYearDate}'
- Currency: ${currencySymbol}

SCHEMA:
- accounts (id, name, type IN ('CASH','BANK','CREDIT','IOU'), balance, currency)
- transactions (id, amount, type IN ('INCOME','EXPENSE','TRANSFER'), account_id, to_account_id, category_id, title, notes, date)
- categories (id, name)

AVAILABLE ACCOUNTS: [${accounts.join(', ')}]
AVAILABLE CATEGORIES: [${categories.join(', ')}]${titlesSnippet}

RULES:
1. Wrap query in:
<tool_call>
SELECT ...
</tool_call>
2. FOR ACCOUNT BALANCES & AVAILABLE MONEY (e.g. 'how much money in wallet', 'my balance', 'how much cash do I have', 'total money', 'how much money do I have'):
   Query the 'accounts' table directly. Account balances are in the 'balance' column:
   - For a specific account: SELECT name, balance, type, currency FROM accounts WHERE LOWER(name) LIKE '%wallet%'
   - For all accounts or total money: SELECT name, balance, type, currency FROM accounts
   - Never query 'transactions' when asked for current balances or how much money the user has.
3. FOR SPENDING, EXPENSES, INCOME & TRANSACTIONS:
   Query the 'transactions' table:
   - Clause order: SELECT ... FROM transactions [LEFT JOIN categories c ON transactions.category_id = c.id] [LEFT JOIN accounts a ON transactions.account_id = a.id] WHERE ... [GROUP BY ...] [ORDER BY ...] [LIMIT ...].
   - For expenses use type = 'EXPENSE', for income use type = 'INCOME'.
   - Date filter: date(transactions.date, '${tzDetails.offset}').
   - Keyword search: (LOWER(transactions.title) LIKE '%keyword%' OR LOWER(transactions.notes) LIKE '%keyword%' OR LOWER(c.name) LIKE '%keyword%').
4. For non-financial questions/greetings, respond directly without <tool_call>.`;
};

export const runTwoTurnAiQuery = async (
    userPrompt: string,
    options?: {
        currencySymbol?: string;
        timezone?: string;
        onStatus?: (status: string) => void;
        onToken?: (token: string) => void;
    }
): Promise<TwoTurnQueryResult> => {
    const activeId = activeModelId;
    const spec = MODEL_SPECS_BASE[activeId];

    if (modelStates[activeId].status !== 'ready') {
        throw new Error(
            `${spec.name} is not downloaded or ready. Please download the model first from the model switcher.`
        );
    }

    if (!activeLlamaContext || activeLlamaModelId !== activeId) {
        await loadOnDeviceGemmaModel(activeId);
    }

    if (!activeLlamaContext) {
        throw new Error('On-device AI engine could not be initialized.');
    }

    const currentModelId = (activeLlamaModelId || activeModelId || '').toLowerCase();
    const isQwen = currentModelId.includes('qwen');
    const currency = options?.currencySymbol || '₹';

    // Retrieve active user timezone & computed localized time anchors
    const userTz = options?.timezone || (await loadStoredTimezone());
    const tzDetails = getUserLocalTimeDetails(userTz);

    options?.onStatus?.('Preparing schema & context...');

    // Fetch live categories, accounts, and sample recent transaction titles from SQLite
    let categoryNames: string[] = [];
    let accountNames: string[] = [];
    let liveAccounts: Account[] = [];
    let recentTitles: string[] = [];
    try {
        const categories = await getCategories();
        categoryNames = categories.map((c) => c.name);
    } catch {}
    try {
        const accounts = await getAccounts();
        liveAccounts = accounts;
        accountNames = accounts.map((a) => `${a.name} (${a.type})`);
    } catch {}
    try {
        const db = await openDatabase();
        const titleRows = await db.getAllAsync<{ title: string }>(
            "SELECT DISTINCT title FROM transactions WHERE title IS NOT NULL AND length(trim(title)) > 0 ORDER BY id DESC LIMIT 10"
        );
        recentTitles = titleRows.map((r) => r.title);
    } catch {}

    const turn1SystemPrompt = buildTurn1SystemPrompt(categoryNames, accountNames, currency, tzDetails, recentTitles);

    let turn1FormattedPrompt: string;
    if (isQwen) {
        turn1FormattedPrompt = `<|im_start|>system\n${turn1SystemPrompt}<|im_end|>\n<|im_start|>user\n/no_think\n${userPrompt}<|im_end|>\n<|im_start|>assistant\n<think>\n</think>\n`;
    } else {
        turn1FormattedPrompt = `<start_of_turn>system\n${turn1SystemPrompt}<end_of_turn>\n<start_of_turn>user\n${userPrompt}<end_of_turn>\n<start_of_turn>model\n`;
    }

    const turn1StopTokens = [
        '</tool_call>',
        '<end_of_turn>',
        '</end_of_turn>',
        '<|im_end|>',
        '<|im_start|>',
        '<eos>',
        '<|endoftext|>',
    ];

    // Wipe KV cache before Turn 1
    try {
        await activeLlamaContext.clearCache(true);
    } catch {}

    options?.onStatus?.('Analyzing question...');

    let turn1Raw = '';
    try {
        const turn1Result = await activeLlamaContext.completion(
            {
                prompt: turn1FormattedPrompt,
                n_predict: 256,
                temperature: 0.1, // Deterministic SQL generation
                top_k: 40,
                top_p: 0.9,
                stop: turn1StopTokens,
            },
            (data) => {
                if (data.token) {
                    turn1Raw += data.token;
                }
            }
        );

        const turn1Text = turn1Result?.text || turn1Raw || '';
        const detectedSql = extractSqlQuery(turn1Text);

        // Case A: Model decided no database query is needed (e.g. greeting, general chit-chat)
        if (!detectedSql) {
            const directAnswer = cleanAiOutput(turn1Text);
            if (options?.onToken) {
                options.onToken(directAnswer);
            }
            return {
                answer: directAnswer || 'Hello! How can I help you with your finances today?',
            };
        }

        // Case B: Model issued an SQL tool call!
        options?.onStatus?.(`Executing database query...`);

        let queryRows: any[] = [];
        let executedSql = detectedSql;
        let queryError: string | null = null;
        try {
            const execResult = await executeReadOnlySql(detectedSql, tzDetails.offset, userTz);
            queryRows = execResult.rows;
            executedSql = execResult.normalizedSql;
        } catch (dbErr: any) {
            queryError = dbErr?.message || 'Database execution error';
        }

        // Smart Recovery Fallback for Account Balances & Available Money
        // Triggers if user is asking for money/balance/wallet and either:
        // 1. The query returned 0 rows or errored, OR
        // 2. The model queried 'transactions' instead of 'accounts'
        const isBalanceQuery = /\b(?:balance|how much (?:money|cash|balance|funds|do i have|have i got)|how much (?:is|in)|available (?:money|cash|balance|funds)|net worth|in my (?:wallet|account|bank|cash|savings)|in (?:wallet|account|bank|cash|savings))\b/i.test(userPrompt);

        if (isBalanceQuery && (queryRows.length === 0 || !/\baccounts\b/i.test(executedSql))) {
            try {
                // Check if user explicitly mentioned one of the accounts by name
                const matchedAccount = liveAccounts.find((a) =>
                    new RegExp(`\\b${a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(userPrompt)
                );

                let fallbackSql: string;
                if (matchedAccount) {
                    fallbackSql = `SELECT name, balance, type, currency FROM accounts WHERE id = ${matchedAccount.id}`;
                } else {
                    fallbackSql = `SELECT name, balance, type, currency FROM accounts`;
                }

                const fallbackResult = await executeReadOnlySql(fallbackSql, tzDetails.offset, userTz);
                queryRows = fallbackResult.rows;
                executedSql = fallbackResult.normalizedSql;
                queryError = null;
            } catch {
                // Keep existing error if fallback also fails
            }
        }

        // TypeScript Math Layer: Compute verification aggregates from queryRows
        let computedSum = 0;
        let hasAmountField = false;
        if (queryRows.length > 0) {
            for (const row of queryRows) {
                for (const key of Object.keys(row)) {
                    if (/amount|total|sum|balance/i.test(key) && typeof row[key] === 'number') {
                        computedSum += row[key];
                        hasAmountField = true;
                        break;
                    }
                }
            }
        }

        // Turn 2: Synthesize final user-facing response with live streaming
        options?.onStatus?.('Formulating response...');

        const turn2SystemPrompt = `You are CleverAI, an expert financial assistant for CleverCash.
User Timezone: ${tzDetails.tzDisplay} (${tzDetails.tzShortCode}, ${tzDetails.offset}). Current Date: ${tzDetails.localDate} (${tzDetails.dayOfWeek}). Currency: ${currency}.

INSTRUCTIONS:
1. Answer concisely and accurately based strictly on the verified SQLite results below.
2. Express times and dates in user timezone (${tzDetails.tzShortCode}).
3. Highlight exact monetary totals with ${currency} (e.g. "${currency}1,250.00").
4. For account balances: clearly state each account name, type, and current balance (e.g. "Wallet (CASH): ${currency}500.00"). If multiple accounts are shown, mention the total available balance.
5. If listing transactions, use concise bullets: Title, Amount, Date & Time. No internal IDs or notes.
6. If no records are found (0 rows or 0 total):
   - If asking about accounts or balance: state clearly that no matching account was found or the balance is ${currency}0.00.
   - If asking about transactions or spending: state clearly that no matching transactions were recorded.
7. Do NOT display disclaimers, caveats, or "Note:" sections.`;

        // Clean and compact data rows to prevent context window saturation
        const userWantsNotes = /\b(?:notes?|remarks?|description)\b/i.test(userPrompt);
        const maxDisplayRecords = 8;
        const compactRows = queryRows.slice(0, maxDisplayRecords).map((row: any) => {
            if (!row || typeof row !== 'object') return row;
            // Omit internal IDs and database keys irrelevant to user answers
            const { id, account_id, category_id, to_account_id, image_uri, is_ai_generated, ...useful } = row;
            if (!userWantsNotes) {
                delete useful.notes;
                delete useful.note;
            }
            return useful;
        });

        let resultsDescription = '';
        if (queryError) {
            resultsDescription = `SQL Error encountered: ${queryError}`;
        } else {
            const rowOverflowNote = queryRows.length > maxDisplayRecords
                ? ` (top ${maxDisplayRecords} of ${queryRows.length} records)`
                : '';
            resultsDescription = `Executed Query: ${executedSql}\nMatching Rows: ${queryRows.length}${rowOverflowNote}\nData: ${JSON.stringify(compactRows)}`;
            if (hasAmountField) {
                const isBalance = /balance/i.test(executedSql) || /\baccounts\b/i.test(executedSql);
                const label = isBalance ? 'Verified Total Balance' : 'Verified Sum';
                resultsDescription += `\n${label}: ${currency}${computedSum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
            }
        }

        let turn2FormattedPrompt: string;
        if (isQwen) {
            turn2FormattedPrompt = `<|im_start|>system\n${turn2SystemPrompt}<|im_end|>\n<|im_start|>user\n/no_think\nUser Question: ${userPrompt}\n\nVerified Database Results:\n${resultsDescription}<|im_end|>\n<|im_start|>assistant\n<think>\n</think>\n`;
        } else {
            turn2FormattedPrompt = `<start_of_turn>system\n${turn2SystemPrompt}<end_of_turn>\n<start_of_turn>user\nUser Question: ${userPrompt}\n\nVerified Database Results:\n${resultsDescription}<end_of_turn>\n<start_of_turn>model\n`;
        }

        const turn2StopTokens = [
            '<end_of_turn>',
            '</end_of_turn>',
            '<start_of_turn>',
            '<|im_end|>',
            '<|im_start|>',
            '<eos>',
            '<|endoftext|>',
            'User:',
            'user\n',
            '\nNote:',
            '\n**Note:',
            '\n*Note:',
            '\nNotes:',
            '\n**Notes:',
            '\nNote that',
            '\n**Note that',
            '\nPlease note',
            '\n**Please note',
        ];

        // Wipe cache before Turn 2
        try {
            await activeLlamaContext.clearCache(true);
        } catch {}

        let turn2GeneratedText = '';
        let isInsideThought = false;
        let streamBuffer = '';

        const turn2Result = await activeLlamaContext.completion(
            {
                prompt: turn2FormattedPrompt,
                n_predict: 384,
                temperature: 0.4,
                top_k: 40,
                top_p: 0.9,
                stop: turn2StopTokens,
            },
            (data) => {
                if (data.token) {
                    turn2GeneratedText += data.token;
                    streamBuffer += data.token;

                    // Thought suppression
                    if (/<(?:think|thought)|<\|channel>thought/i.test(streamBuffer)) {
                        isInsideThought = true;
                    }
                    if (isInsideThought && /<\/(?:think|thought)>|<channel\|>/i.test(streamBuffer)) {
                        isInsideThought = false;
                        streamBuffer = '';
                        return;
                    }

                    // Note suppression in live stream
                    if (/(?:\r?\n)+\s*[*_(\[]*\s*(?:Note:?|Notes:?|Note that|Please note|Important note|Disclaimer)/i.test(turn2GeneratedText)) {
                        return;
                    }

                    if (!isInsideThought) {
                        const sanitized = data.token
                            .replace(/<\/?(?:start|end)_of_(?:turn|text)>/gi, '')
                            .replace(/<\|im_(?:end|start)\|>/gi, '')
                            .replace(/<\/?(?:channel|thought|think)>/gi, '')
                            .replace(/<\|[^>]*>/g, '');
                        if (sanitized && options?.onToken) {
                            options.onToken(sanitized);
                        }
                    }
                }
            }
        );

        const finalAnswer = cleanAiOutput(turn2Result?.text || turn2GeneratedText || '');

        return {
            answer: finalAnswer,
            sqlQuery: executedSql,
            queryResults: queryRows,
            rowCount: queryRows.length,
            computedTotal: hasAmountField ? computedSum : undefined,
            sqlError: queryError || undefined,
        };
    } catch (err: any) {
        console.error('[AiModelService] Error in runTwoTurnAiQuery:', err);
        if (err?.message && /context|overflow|full|out of memory/i.test(err.message)) {
            try {
                await activeLlamaContext?.release();
            } catch {}
            activeLlamaContext = null;
            activeLlamaModelId = null;
        }
        throw err;
    } finally {
        // Wipe KV cache after completion to prevent memory bloat and context contamination
        try {
            await activeLlamaContext?.clearCache(true);
        } catch {}
    }
};

export const getAllModelSpecs = (): AiModelSpec[] => {
    return (Object.keys(MODEL_SPECS_BASE) as ModelId[]).map((id) => {
        const base = MODEL_SPECS_BASE[id];
        const state = modelStates[id];
        return {
            ...base,
            status: state.status,
            progressPercent: state.progressPercent,
            downloadedBytes: state.downloadedBytes,
            downloadSpeed: state.downloadSpeed,
            filePath: state.filePath || getModelFilePath(id),
            verifiedOnDisk: state.verifiedOnDisk,
            isActive: id === activeModelId && state.status === 'ready',
        };
    });
};

export const getActiveModelSpec = (): AiModelSpec => {
    const all = getAllModelSpecs();
    const readyActive = all.find((m) => m.id === activeModelId && m.status === 'ready');
    if (readyActive) return readyActive;
    const anyReady = all.find((m) => m.status === 'ready');
    if (anyReady) return anyReady;
    return all.find((m) => m.id === activeModelId) || all[0];
};

const notifyListeners = () => {
    const all = getAllModelSpecs();
    const active = getActiveModelSpec();
    listeners.forEach((listener) => {
        try {
            listener(all, active);
        } catch (e) {
            console.warn('[AiModelService] Listener error:', e);
        }
    });
};

export const subscribeAiModels = (listener: ModelRegistryListener): (() => void) => {
    listeners.add(listener);
    listener(getAllModelSpecs(), getActiveModelSpec());
    return () => {
        listeners.delete(listener);
    };
};

// ─────────────────────────────────────────────────────────────────────────────
// BACKGROUND DOWNLOAD NOTIFICATION & LIFECYCLE MANAGEMENT
// ─────────────────────────────────────────────────────────────────────────────
const DOWNLOAD_NOTIF_CHANNEL_ID = 'ai-model-downloads';
const DOWNLOAD_NOTIF_IDENTIFIER = 'clevercash_model_download_notif';

export const setupModelDownloadNotificationChannel = async () => {
    if (Platform.OS === 'android') {
        try {
            await Notifications.setNotificationChannelAsync(DOWNLOAD_NOTIF_CHANNEL_ID, {
                name: 'AI Model Downloads',
                description: 'Displays background download progress for offline AI models',
                importance: Notifications.AndroidImportance.LOW,
                vibrationPattern: null,
                enableVibrate: false,
                sound: null,
            });
        } catch (e) {
            console.warn('[AiModelService] Error setting up notification channel:', e);
        }
    }
};

export const updateDownloadProgressNotification = async (
    modelName: string,
    percent: number,
    writtenBytes: number,
    totalBytes: number,
    speed?: string,
    isBackground: boolean = false
) => {
    if (Platform.OS === 'web') return;
    try {
        const writtenMB = (writtenBytes / (1024 * 1024)).toFixed(0);
        const totalMB = (totalBytes / (1024 * 1024)).toFixed(0);
        const writtenGB = (writtenBytes / (1024 * 1024 * 1024)).toFixed(2);
        const totalGB = (totalBytes / (1024 * 1024 * 1024)).toFixed(2);

        // Visual Unicode Progress Bar Loader: 10 blocks (e.g. [████████░░] 80%)
        const totalBlocks = 10;
        const filledBlocks = Math.min(totalBlocks, Math.max(0, Math.round((percent / 100) * totalBlocks)));
        const emptyBlocks = totalBlocks - filledBlocks;
        const progressBar = '█'.repeat(filledBlocks) + '░'.repeat(emptyBlocks);

        const speedText = speed ? ` • ${speed}` : '';
        const bgTag = isBackground ? ' • Background Active ⚡' : '';

        await Notifications.scheduleNotificationAsync({
            identifier: DOWNLOAD_NOTIF_IDENTIFIER,
            content: {
                title: `⬇️ ${modelName}: [${progressBar}] ${percent}%`,
                body: `${writtenGB} GB of ${totalGB} GB (${writtenMB} MB / ${totalMB} MB)${speedText}${bgTag}\nOffline AI model downloading safely in background.`,
                sound: false,
                priority: Notifications.AndroidNotificationPriority.LOW,
                data: { type: 'AI_MODEL_DOWNLOAD' },
            },
            trigger: null,
        });
    } catch { /* ignore notification errors */ }
};

export const notifyDownloadComplete = async (modelName: string) => {
    if (Platform.OS === 'web') return;
    try {
        await Notifications.scheduleNotificationAsync({
            identifier: DOWNLOAD_NOTIF_IDENTIFIER,
            content: {
                title: `${modelName} Download Complete! ✨`,
                body: 'Your on-device AI model is verified and ready for 100% private financial reasoning.',
                sound: true,
                data: { type: 'AI_MODEL_DOWNLOAD_COMPLETE' },
            },
            trigger: null,
        });
    } catch { /* ignore */ }
};

export const dismissDownloadNotification = async () => {
    if (Platform.OS === 'web') return;
    try {
        await Notifications.dismissNotificationAsync(DOWNLOAD_NOTIF_IDENTIFIER);
    } catch { /* ignore */ }
};

let currentAppState: AppStateStatus = AppState.currentState;

if (Platform.OS !== 'web') {
    AppState.addEventListener('change', async (nextState: AppStateStatus) => {
        const wasActive = currentAppState === 'active';
        const isNowBackground = nextState === 'background' || nextState === 'inactive';
        const isNowActive = nextState === 'active';
        currentAppState = nextState;

        if (wasActive && isNowBackground) {
            // Reclaim device RAM immediately when app goes to background to prevent Android LMK kills
            unloadActiveAiModel().catch(() => {});
        }

        if (activeDownloadingId) {
            const state = modelStates[activeDownloadingId];
            const spec = MODEL_SPECS_BASE[activeDownloadingId];

            if (wasActive && isNowBackground && activeDownloadResumable) {
                // Background transition: immediately save current resume snapshot
                try {
                    const savable = activeDownloadResumable.savable();
                    if (savable && savable.resumeData) {
                        await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_RESUME}${activeDownloadingId}`, savable.resumeData);
                    }
                } catch (e) {
                    console.warn('[AiModelService] Error saving resume snapshot on background:', e);
                }

                // Show/update background progress notification
                updateDownloadProgressNotification(
                    spec.name,
                    state.progressPercent,
                    state.downloadedBytes,
                    spec.sizeBytes,
                    state.downloadSpeed,
                    true
                ).catch(() => {});
            } else if (isNowActive) {
                // Foreground transition: verify file state on disk
                const filePath = getModelFilePath(activeDownloadingId);
                try {
                    const info = await FileSystem.getInfoAsync(filePath);
                    if (info.exists && typeof info.size === 'number') {
                        if (info.size >= spec.sizeBytes * 0.95) {
                            // Completed during background session!
                            state.status = 'ready';
                            state.progressPercent = 100;
                            state.downloadedBytes = info.size;
                            state.verifiedOnDisk = true;
                            state.downloadSpeed = undefined;
                            activeModelId = activeDownloadingId;

                            await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_STATUS}${activeDownloadingId}`, 'ready').catch(() => {});
                            await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_PROGRESS}${activeDownloadingId}`, '100').catch(() => {});
                            await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_MODEL, activeDownloadingId).catch(() => {});
                            await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_RESUME}${activeDownloadingId}`).catch(() => {});

                            activeDownloadResumable = null;
                            activeDownloadingId = null;

                            await dismissDownloadNotification();
                            await notifyDownloadComplete(spec.name);
                            notifyListeners();
                        } else {
                            state.downloadedBytes = info.size;
                            state.progressPercent = Math.min(Math.round((info.size / spec.sizeBytes) * 100), 99);
                            notifyListeners();

                            // Auto-resume if interrupted by OS background switch
                            if (state.status === 'downloading' && !activeDownloadResumable && !isUserInitiatedPause) {
                                console.log('[AiModelService] Auto-resuming interrupted download on foreground return...');
                                startModelDownload(activeDownloadingId).catch(() => {});
                            }
                        }
                    }
                } catch (e) {
                    console.warn('[AiModelService] Foreground sync error:', e);
                }
            }
        }
    });
}

/**
 * Loads persisted model download states and performs real filesystem verification.
 */
export const initAiModelService = async () => {
    try {
        await ensureModelsDirectory();
        await setupModelDownloadNotificationChannel();

        let anyModelReady = false;

        for (const id of Object.keys(MODEL_SPECS_BASE) as ModelId[]) {
            const spec = MODEL_SPECS_BASE[id];
            const resolved = await resolveModelFileOnDisk(id);
            const statusKey = `${STORAGE_KEY_PREFIX_STATUS}${id}`;
            const progressKey = `${STORAGE_KEY_PREFIX_PROGRESS}${id}`;
            const resumeKey = `${STORAGE_KEY_PREFIX_RESUME}${id}`;
            const standardPath = getModelFilePath(id);

            // Physical storage verification: Must be at least 70% of expected size to be considered ready
            if (resolved && resolved.exists && typeof resolved.size === 'number' && resolved.size >= spec.sizeBytes * 0.70) {
                modelStates[id] = {
                    status: 'ready',
                    progressPercent: 100,
                    downloadedBytes: resolved.size,
                    filePath: resolved.path,
                    verifiedOnDisk: true,
                };
                anyModelReady = true;
                await AsyncStorage.setItem(statusKey, 'ready').catch(() => {});
                await AsyncStorage.setItem(progressKey, '100').catch(() => {});
                await AsyncStorage.removeItem(resumeKey).catch(() => {});
            } else if (resolved && resolved.exists && typeof resolved.size === 'number' && resolved.size > 0) {
                // Partial file exists on disk
                const partialPercent = Math.min(Math.round((resolved.size / spec.sizeBytes) * 100), 99);
                modelStates[id] = {
                    status: 'paused',
                    progressPercent: partialPercent,
                    downloadedBytes: resolved.size,
                    filePath: resolved.path,
                    verifiedOnDisk: false,
                    downloadSpeed: 'Paused',
                };
                await AsyncStorage.setItem(statusKey, 'paused').catch(() => {});
                await AsyncStorage.setItem(progressKey, partialPercent.toString()).catch(() => {});
            } else {
                modelStates[id] = {
                    status: 'not_downloaded',
                    progressPercent: 0,
                    downloadedBytes: 0,
                    filePath: standardPath,
                    verifiedOnDisk: false,
                };
                await AsyncStorage.removeItem(statusKey).catch(() => {});
                await AsyncStorage.removeItem(progressKey).catch(() => {});
                await AsyncStorage.removeItem(resumeKey).catch(() => {});
            }
        }

        // Active model resolution:
        const savedActive = (await AsyncStorage.getItem(STORAGE_KEY_ACTIVE_MODEL)) as ModelId | null;
        if (savedActive && MODEL_SPECS_BASE[savedActive] && modelStates[savedActive]?.status === 'ready') {
            activeModelId = savedActive;
        } else if (anyModelReady) {
            // If the saved active model was deleted or is not ready, automatically select one that IS ready
            const firstReady = (Object.keys(MODEL_SPECS_BASE) as ModelId[]).find(
                (mId) => modelStates[mId]?.status === 'ready'
            );
            if (firstReady) {
                activeModelId = firstReady;
                await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_MODEL, firstReady).catch(() => {});
            }
        }
    } catch (e) {
        console.warn('[AiModelService] Error initializing model service:', e);
    }

    notifyListeners();
};

/**
 * Sets a ready model as currently active for on-device inference.
 */
export const setActiveModel = async (id: ModelId) => {
    activeModelId = id;
    await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_MODEL, id).catch(() => {});
    notifyListeners();
};

/**
 * Starts or resumes downloading a specific AI model using real network streaming
 * directly to device storage via expo-file-system with full background session support.
 */
export const startModelDownload = async (
    id: ModelId,
    onProgress?: (percent: number) => void
): Promise<boolean> => {
    const spec = MODEL_SPECS_BASE[id];
    const filePath = getModelFilePath(id);

    // 1. Check if already ready and physically on disk
    if (Platform.OS !== 'web') {
        try {
            const resolved = await resolveModelFileOnDisk(id);
            if (resolved && resolved.exists && typeof resolved.size === 'number' && resolved.size >= spec.sizeBytes * 0.70) {
                modelStates[id] = {
                    status: 'ready',
                    progressPercent: 100,
                    downloadedBytes: resolved.size,
                    filePath: resolved.path,
                    verifiedOnDisk: true,
                };
                activeModelId = id;
                await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_STATUS}${id}`, 'ready').catch(() => {});
                await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_MODEL, id).catch(() => {});
                notifyListeners();
                onProgress?.(100);
                return true;
            }
        } catch { /* proceed with download */ }
    }

    await ensureModelsDirectory();
    await setupModelDownloadNotificationChannel();

    // 2. Pause any currently active download task
    if (activeDownloadResumable && activeDownloadingId && activeDownloadingId !== id) {
        try {
            await activeDownloadResumable.pauseAsync();
        } catch { /* ignore */ }
    }

    isUserInitiatedPause = false;
    activeDownloadingId = id;
    const state = modelStates[id];
    state.status = 'downloading';
    state.filePath = filePath;
    state.verifiedOnDisk = false;
    notifyListeners();

    await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_STATUS}${id}`, 'downloading').catch(() => {});

    // Check if there is saved resume data or an existing partial file on disk
    let resumeDataString: string | undefined = undefined;
    try {
        const savedResume = await AsyncStorage.getItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`);
        if (savedResume && savedResume !== '0') {
            resumeDataString = savedResume;
        } else {
            const partialInfo = await FileSystem.getInfoAsync(filePath);
            if (partialInfo.exists && typeof partialInfo.size === 'number' && partialInfo.size > 0) {
                resumeDataString = partialInfo.size.toString();
            }
        }
    } catch { /* ignore */ }

    let lastBytes = state.downloadedBytes || 0;
    let lastTime = Date.now();
    let lastSnapshotTime = Date.now();
    let lastNotifTime = Date.now();

    const progressCallback = (data: FileSystem.DownloadProgressData) => {
        if (activeDownloadingId !== id) return;

        const totalExpected = data.totalBytesExpectedToWrite > 0 ? data.totalBytesExpectedToWrite : spec.sizeBytes;
        const written = data.totalBytesWritten;
        const percent = totalExpected > 0 ? Math.min(Math.round((written / totalExpected) * 100), 99) : 0;

        // Compute real-time download speed
        const now = Date.now();
        const elapsedSec = (now - lastTime) / 1000;
        if (elapsedSec >= 0.6) {
            const diffBytes = Math.max(0, written - lastBytes);
            const speedBytesPerSec = diffBytes / elapsedSec;
            if (speedBytesPerSec > 1024 * 1024) {
                state.downloadSpeed = `${(speedBytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
            } else if (speedBytesPerSec > 1024) {
                state.downloadSpeed = `${(speedBytesPerSec / 1024).toFixed(0)} KB/s`;
            }
            lastBytes = written;
            lastTime = now;
        }

        state.progressPercent = percent;
        state.downloadedBytes = written;
        onProgress?.(percent);
        notifyListeners();

        // Save resume snapshot periodically (every 3 seconds) to survive OS kills / pause
        if (now - lastSnapshotTime >= 3000 && written > 0) {
            lastSnapshotTime = now;
            try {
                let snap = written.toString();
                if (activeDownloadResumable) {
                    const savable = activeDownloadResumable.savable();
                    if (savable?.resumeData) snap = savable.resumeData;
                }
                AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`, snap).catch(() => {});
                AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_PROGRESS}${id}`, percent.toString()).catch(() => {});
            } catch { /* ignore */ }
        }

        // Update progress notification (throttled every 3 seconds)
        if (now - lastNotifTime >= 3000) {
            lastNotifTime = now;
            updateDownloadProgressNotification(
                spec.name,
                percent,
                written,
                totalExpected,
                state.downloadSpeed,
                currentAppState !== 'active'
            ).catch(() => {});
        }
    };

    let maxRetries = 10;
    let retryAttempt = 0;
    let isComplete = false;

    while (!isComplete && retryAttempt < maxRetries) {
        if (isUserInitiatedPause || activeDownloadingId !== id) break;

        try {
            activeDownloadResumable = FileSystem.createDownloadResumable(
                spec.downloadUrl,
                filePath,
                {
                    headers: {
                        'User-Agent': 'CleverCash-Gemma4-Edge/2.0',
                        'Accept': '*/*',
                    },
                    sessionType: FileSystem.FileSystemSessionType.BACKGROUND,
                },
                progressCallback,
                resumeDataString
            );

            // Initial/resumed progress notification
            updateDownloadProgressNotification(
                spec.name,
                state.progressPercent,
                state.downloadedBytes,
                spec.sizeBytes,
                state.downloadSpeed,
                currentAppState !== 'active'
            ).catch(() => {});

            let result: FileSystem.FileSystemDownloadResult | undefined;
            if (resumeDataString) {
                try {
                    result = await activeDownloadResumable.resumeAsync();
                } catch (resumeErr) {
                    console.warn(`[AiModelService] resumeAsync failed for ${id}, falling back to fresh download:`, resumeErr);
                    try {
                        await FileSystem.deleteAsync(filePath, { idempotent: true });
                        await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`).catch(() => {});
                    } catch {}
                    resumeDataString = undefined;
                    activeDownloadResumable = FileSystem.createDownloadResumable(
                        spec.downloadUrl,
                        filePath,
                        {
                            headers: {
                                'User-Agent': 'CleverCash-Gemma4-Edge/2.0',
                                'Accept': '*/*',
                            },
                            sessionType: FileSystem.FileSystemSessionType.BACKGROUND,
                        },
                        progressCallback
                    );
                    result = await activeDownloadResumable.downloadAsync();
                }
            } else {
                result = await activeDownloadResumable.downloadAsync();
            }

            // 3. Verify real downloaded file on storage
            let fileInfo: FileSystem.FileInfo | null = null;
            if (Platform.OS !== 'web') {
                fileInfo = await FileSystem.getInfoAsync(filePath);
            }

            if (fileInfo && fileInfo.exists && typeof fileInfo.size === 'number' && fileInfo.size >= spec.sizeBytes * 0.95) {
                state.status = 'ready';
                state.progressPercent = 100;
                state.downloadedBytes = fileInfo.size;
                state.downloadSpeed = undefined;
                state.verifiedOnDisk = true;
                activeModelId = id; // Automatically activate newly ready model

                await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_STATUS}${id}`, 'ready').catch(() => {});
                await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_PROGRESS}${id}`, '100').catch(() => {});
                await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_MODEL, id).catch(() => {});
                await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`).catch(() => {});

                activeDownloadResumable = null;
                activeDownloadingId = null;

                await dismissDownloadNotification();
                await notifyDownloadComplete(spec.name);

                notifyListeners();
                onProgress?.(100);
                isComplete = true;
                return true;
            } else {
                throw new Error(`Downloaded file verification failed on device storage (status: ${result?.status || 'unknown'}).`);
            }
        } catch (e: any) {
            if (isUserInitiatedPause || activeDownloadingId !== id) {
                console.log(`[AiModelService] Download gracefully paused or stopped for ${id}.`);
                return false;
            }

            retryAttempt++;
            console.warn(`[AiModelService] Download interrupted for ${id} (attempt ${retryAttempt}/${maxRetries}):`, e?.message || e);

            // Immediately extract and persist resumeData
            try {
                const savable = activeDownloadResumable?.savable();
                if (savable && savable.resumeData) {
                    resumeDataString = savable.resumeData;
                    await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`, resumeDataString);
                }
            } catch { /* ignore */ }

            // Inspect file bytes on disk to preserve accurate progress
            try {
                const partialInfo = await FileSystem.getInfoAsync(filePath);
                if (partialInfo.exists && typeof partialInfo.size === 'number') {
                    if (partialInfo.size >= spec.sizeBytes * 0.95) {
                        // Completed!
                        state.status = 'ready';
                        state.progressPercent = 100;
                        state.downloadedBytes = partialInfo.size;
                        state.verifiedOnDisk = true;
                        activeModelId = id;

                        await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_STATUS}${id}`, 'ready').catch(() => {});
                        await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_PROGRESS}${id}`, '100').catch(() => {});
                        await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_MODEL, id).catch(() => {});
                        await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`).catch(() => {});

                        activeDownloadResumable = null;
                        activeDownloadingId = null;

                        await dismissDownloadNotification();
                        await notifyDownloadComplete(spec.name);
                        notifyListeners();
                        onProgress?.(100);
                        return true;
                    }
                    state.downloadedBytes = partialInfo.size;
                    state.progressPercent = Math.min(Math.round((partialInfo.size / spec.sizeBytes) * 100), 99);
                }
            } catch { /* ignore */ }

            state.downloadSpeed = 'Auto-resuming...';
            notifyListeners();

            // Keep notification alive with auto-resuming status
            await updateDownloadProgressNotification(
                spec.name,
                state.progressPercent,
                state.downloadedBytes,
                spec.sizeBytes,
                'Reconnecting...',
                currentAppState !== 'active'
            ).catch(() => {});

            // Exponential backoff before auto-retrying
            const delayMs = Math.min(10000, 2000 * retryAttempt);
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
    }

    if (!isComplete && !isUserInitiatedPause) {
        // Paused cleanly rather than hard error so user can resume anytime
        state.status = 'paused';
        state.downloadSpeed = 'Paused (Network interruption)';
        await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_STATUS}${id}`, 'paused').catch(() => {});
        await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_PROGRESS}${id}`, state.progressPercent.toString()).catch(() => {});
        notifyListeners();
        activeDownloadResumable = null;
        activeDownloadingId = null;
        await dismissDownloadNotification();
    }
    return isComplete;
};

/**
 * Pauses active download and saves resume state for seamless continuation.
 */
export const pauseModelDownload = async (id: ModelId) => {
    isUserInitiatedPause = true;
    let savedResume: string | undefined = undefined;

    if (activeDownloadingId === id && activeDownloadResumable) {
        try {
            const pauseState = await activeDownloadResumable.pauseAsync();
            if (pauseState && pauseState.resumeData) {
                savedResume = pauseState.resumeData;
            }
        } catch (e) {
            console.warn('[AiModelService] Error pausing download with pauseAsync:', e);
        }

        // If pauseAsync did not supply resumeData, inspect physical file bytes
        if (!savedResume) {
            try {
                const filePath = getModelFilePath(id);
                const info = await FileSystem.getInfoAsync(filePath);
                if (info.exists && typeof info.size === 'number' && info.size > 0) {
                    savedResume = info.size.toString();
                }
            } catch {}
        }

        if (savedResume) {
            await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`, savedResume).catch(() => {});
        }

        activeDownloadResumable = null;
        activeDownloadingId = null;
    }

    const state = modelStates[id];
    state.status = 'paused';
    state.downloadSpeed = 'Paused';
    await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_STATUS}${id}`, 'paused').catch(() => {});
    await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_PROGRESS}${id}`, state.progressPercent.toString()).catch(() => {});
    notifyListeners();
    await dismissDownloadNotification();
};

/**
 * Deletes model weights from device storage to reclaim disk space.
 */
export const deleteModel = async (id: ModelId) => {
    isUserInitiatedPause = true;

    // 1. Release active Llama context if loaded
    if (activeLlamaContext && (activeLlamaModelId === id || !activeLlamaModelId)) {
        try {
            await activeLlamaContext.release();
        } catch {}
        activeLlamaContext = null;
        activeLlamaModelId = null;
    }

    // 2. Cancel download if currently in progress
    if (activeDownloadingId === id && activeDownloadResumable) {
        try {
            await activeDownloadResumable.cancelAsync();
        } catch { /* ignore */ }
        activeDownloadResumable = null;
        activeDownloadingId = null;
    }

    // 3. Physically remove ALL variants of this model from disk
    const pathsToDelete = new Set<string>();
    pathsToDelete.add(getModelFilePath(id));
    const state = modelStates[id];
    if (state.filePath) pathsToDelete.add(state.filePath);

    try {
        const resolved = await resolveModelFileOnDisk(id);
        if (resolved?.path) pathsToDelete.add(resolved.path);
    } catch {}

    try {
        const breakdown = await getAiStorageBreakdown();
        for (const file of breakdown.files) {
            if (matchModelIdFromFileName(file.fileName) === id) {
                pathsToDelete.add(file.filePath);
            }
        }
    } catch {}

    if (Platform.OS !== 'web') {
        for (const p of pathsToDelete) {
            try {
                await FileSystem.deleteAsync(p, { idempotent: true });
            } catch (e) {
                console.warn(`[AiModelService] Error deleting model file at ${p}:`, e);
            }
        }
    }

    // 4. Reset state & storage
    state.status = 'not_downloaded';
    state.progressPercent = 0;
    state.downloadedBytes = 0;
    state.downloadSpeed = undefined;
    state.verifiedOnDisk = false;
    state.filePath = getModelFilePath(id);

    await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_STATUS}${id}`).catch(() => {});
    await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_PROGRESS}${id}`).catch(() => {});
    await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`).catch(() => {});
    await dismissDownloadNotification();

    // 5. If deleted model was active, switch to any other ready model
    const otherReady = (Object.keys(MODEL_SPECS_BASE) as ModelId[]).find(
        (mId) => mId !== id && modelStates[mId].status === 'ready'
    );
    if (otherReady) {
        activeModelId = otherReady;
        await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_MODEL, otherReady).catch(() => {});
    }

    await initAiModelService();
    notifyListeners();
};

export const cancelModelDownload = async (id: ModelId) => {
    await deleteModel(id);
};

export const hasAnyReadyModel = (): boolean => {
    return Object.values(modelStates).some((s) => s.status === 'ready');
};

// ─────────────────────────────────────────────────────────────────────────────
// DEVICE AI STORAGE MANAGEMENT & ORPHANED MODEL CLEANUP
// ─────────────────────────────────────────────────────────────────────────────

export const formatBytes = (bytes: number): string => {
    if (bytes <= 0) return '0 B';
    if (bytes >= 1024 * 1024 * 1024) {
        return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    }
    if (bytes >= 1024 * 1024) {
        return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    }
    return `${(bytes / 1024).toFixed(0)} KB`;
};

export interface StoredModelFileInfo {
    fileName: string;
    filePath: string;
    sizeBytes: number;
    sizeFormatted: string;
    isOrphan: boolean;
    modelId?: ModelId;
    modelName?: string;
}

export interface AiStorageBreakdown {
    totalBytes: number;
    totalFormatted: string;
    files: StoredModelFileInfo[];
    hasOrphans: boolean;
}

export const getAiStorageBreakdown = async (): Promise<AiStorageBreakdown> => {
    if (Platform.OS === 'web') {
        return { totalBytes: 0, totalFormatted: '0 B', files: [], hasOrphans: false };
    }

    const baseDoc = FileSystem.documentDirectory || '';
    const searchDirs = [
        `${baseDoc}ai_models/`,
        `${baseDoc}models/`,
    ];

    const foundFiles: StoredModelFileInfo[] = [];
    const visitedPaths = new Set<string>();
    let totalBytes = 0;

    for (const dir of searchDirs) {
        try {
            const dirInfo = await FileSystem.getInfoAsync(dir);
            if (!dirInfo.exists) continue;

            const fileNames = await FileSystem.readDirectoryAsync(dir);
            for (const name of fileNames) {
                if (!name.endsWith('.gguf') && !name.includes('.download') && !name.includes('.tmp')) {
                    continue;
                }
                const fileUri = `${dir}${name}`;
                if (visitedPaths.has(fileUri)) continue;
                visitedPaths.add(fileUri);

                const fileInfo = await FileSystem.getInfoAsync(fileUri);
                if (fileInfo.exists && typeof fileInfo.size === 'number' && fileInfo.size > 0) {
                    const matchedId = matchModelIdFromFileName(name);
                    const matchedSpec = matchedId ? MODEL_SPECS_BASE[matchedId] : undefined;

                    foundFiles.push({
                        fileName: name,
                        filePath: fileUri,
                        sizeBytes: fileInfo.size,
                        sizeFormatted: formatBytes(fileInfo.size),
                        isOrphan: !matchedId,
                        modelId: matchedId || undefined,
                        modelName: matchedSpec?.name,
                    });
                    totalBytes += fileInfo.size;
                }
            }
        } catch {}
    }

    // Also check root documentDirectory for any stray .gguf files
    try {
        if (baseDoc) {
            const rootFiles = await FileSystem.readDirectoryAsync(baseDoc);
            for (const name of rootFiles) {
                if (name.endsWith('.gguf')) {
                    const fileUri = `${baseDoc}${name}`;
                    if (visitedPaths.has(fileUri)) continue;
                    visitedPaths.add(fileUri);

                    const fileInfo = await FileSystem.getInfoAsync(fileUri);
                    if (fileInfo.exists && typeof fileInfo.size === 'number' && fileInfo.size > 0) {
                        const matchedId = matchModelIdFromFileName(name);
                        const matchedSpec = matchedId ? MODEL_SPECS_BASE[matchedId] : undefined;

                        foundFiles.push({
                            fileName: name,
                            filePath: fileUri,
                            sizeBytes: fileInfo.size,
                            sizeFormatted: formatBytes(fileInfo.size),
                            isOrphan: !matchedId,
                            modelId: matchedId || undefined,
                            modelName: matchedSpec?.name,
                        });
                        totalBytes += fileInfo.size;
                    }
                }
            }
        }
    } catch {}

    return {
        totalBytes,
        totalFormatted: formatBytes(totalBytes),
        files: foundFiles,
        hasOrphans: foundFiles.some((f) => f.isOrphan),
    };
};

export const deleteStoredModelFile = async (filePath: string): Promise<boolean> => {
    isUserInitiatedPause = true;
    try {
        if (activeLlamaContext) {
            try {
                await activeLlamaContext.release();
            } catch {}
            activeLlamaContext = null;
            activeLlamaModelId = null;
        }

        if (activeDownloadResumable) {
            try {
                await activeDownloadResumable.cancelAsync();
            } catch {}
            activeDownloadResumable = null;
            activeDownloadingId = null;
        }

        if (Platform.OS !== 'web') {
            await FileSystem.deleteAsync(filePath, { idempotent: true });
        }

        const fileName = filePath.split('/').pop() || '';
        const matchedId = matchModelIdFromFileName(fileName);

        for (const id of Object.keys(MODEL_SPECS_BASE) as ModelId[]) {
            if (id === matchedId || filePath.includes(id)) {
                const state = modelStates[id];
                state.status = 'not_downloaded';
                state.progressPercent = 0;
                state.downloadedBytes = 0;
                state.verifiedOnDisk = false;
                state.downloadSpeed = undefined;
                state.filePath = getModelFilePath(id);

                await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_STATUS}${id}`).catch(() => {});
                await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_PROGRESS}${id}`).catch(() => {});
                await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`).catch(() => {});
            }
        }

        await dismissDownloadNotification();
        await initAiModelService();
        notifyListeners();
        return true;
    } catch (e) {
        console.warn('[AiModelService] Error deleting stored model file:', e);
        return false;
    }
};

export const deleteAllAiModels = async (): Promise<boolean> => {
    isUserInitiatedPause = true;
    try {
        if (activeLlamaContext) {
            try {
                await activeLlamaContext.release();
            } catch {}
            activeLlamaContext = null;
            activeLlamaModelId = null;
        }

        if (activeDownloadResumable) {
            try {
                await activeDownloadResumable.cancelAsync();
            } catch {}
            activeDownloadResumable = null;
            activeDownloadingId = null;
        }

        const breakdown = await getAiStorageBreakdown();
        for (const file of breakdown.files) {
            try {
                await FileSystem.deleteAsync(file.filePath, { idempotent: true });
            } catch {}
        }

        for (const id of Object.keys(MODEL_SPECS_BASE) as ModelId[]) {
            modelStates[id] = {
                status: 'not_downloaded',
                progressPercent: 0,
                downloadedBytes: 0,
                verifiedOnDisk: false,
                filePath: getModelFilePath(id),
            };
            await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_STATUS}${id}`).catch(() => {});
            await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_PROGRESS}${id}`).catch(() => {});
            await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`).catch(() => {});
        }

        await AsyncStorage.removeItem(STORAGE_KEY_ACTIVE_MODEL).catch(() => {});
        activeModelId = 'qwen-3.5-2b';

        await dismissDownloadNotification();
        notifyListeners();
        return true;
    } catch (e) {
        console.warn('[AiModelService] Error deleting all AI models:', e);
        return false;
    }
};

// Backward compatibility re-exports for existing Gemma references
export const getGemmaModelInfo = () => {
    const spec = getAllModelSpecs().find((m) => m.id === 'gemma-4-e2b') || getAllModelSpecs()[0];
    return {
        id: spec.id,
        name: spec.name,
        variant: spec.provider,
        version: 'v4.0',
        sizeBytes: spec.sizeBytes,
        sizeFormatted: spec.sizeFormatted,
        description: spec.description,
        acceleration: 'Android NNAPI / Qualcomm Hexagon / Arm NEON',
        quantization: spec.precision,
        status: spec.status,
        progressPercent: spec.progressPercent,
        downloadedBytes: spec.downloadedBytes,
    };
};
export const startGemmaDownload = (onProgress?: (p: number) => void) => startModelDownload(activeModelId, onProgress);
export const pauseGemmaDownload = () => pauseModelDownload(activeModelId);
export const deleteGemmaModel = () => deleteModel(activeModelId);
export const isGemmaReady = () => Object.values(modelStates).some((m) => m.status === 'ready');
export const loadOnDeviceAiModel = loadOnDeviceGemmaModel;
export const subscribeGemmaModel = (cb: any) => {
    return subscribeAiModels((models, active) => {
        cb(getGemmaModelInfo());
    });
};

// Automatically verify physical on-disk models upon app start
initAiModelService().catch(() => {});
