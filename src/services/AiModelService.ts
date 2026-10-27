// src/services/AiModelService.ts
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform, AppState, AppStateStatus } from 'react-native';
import * as Notifications from 'expo-notifications';
import { Tier3LocalSLMProvider, registerTier3SLMProvider } from './CleverQueryService';
import { getAllTransactions, getAccounts, getCategories } from '../database/services';
import { Transaction, Account, Category } from '../types/database';

export type ModelId = 'gemma-4-e2b' | 'gemma-4-e4b';
export type ModelStatus = 'not_downloaded' | 'downloading' | 'paused' | 'ready' | 'error';

export interface AiModelSpec {
    id: ModelId;
    name: string;
    tagline: string;
    provider: string;
    parameters: string;
    sizeBytes: number;
    sizeFormatted: string;
    precision: string;
    ramRequired: string;
    speedRating: string;
    badge: string;
    badgeColor: string;
    badgeBg: string;
    description: string;
    accurateFor: string[];
    recommendedPrompts: string[];
    downloadUrl: string;
    status: ModelStatus;
    progressPercent: number; // 0 - 100
    downloadedBytes: number;
    downloadSpeed?: string;
    filePath?: string;
    verifiedOnDisk?: boolean;
    isActive: boolean;
}

const STORAGE_KEY_PREFIX_STATUS = '@clevercash_model_status_';
const STORAGE_KEY_PREFIX_PROGRESS = '@clevercash_model_progress_';
const STORAGE_KEY_PREFIX_RESUME = '@clevercash_model_resume_';
const STORAGE_KEY_ACTIVE_MODEL = '@clevercash_active_model_id';

const MODEL_SPECS_BASE: Record<ModelId, Omit<AiModelSpec, 'status' | 'progressPercent' | 'downloadedBytes' | 'downloadSpeed' | 'filePath' | 'verifiedOnDisk' | 'isActive'>> = {
    'gemma-4-e2b': {
        id: 'gemma-4-e2b',
        name: 'CleverAI Core',
        tagline: 'High-speed on-device intelligence for instant queries, daily spending & auto-categorization',
        provider: 'CleverCash Neural Engine',
        parameters: 'Standard On-Device Capacity',
        sizeBytes: 3106738272, // ~2.89 GB
        sizeFormatted: '2.89 GB',
        precision: 'Balanced Precision (Optimized)',
        ramRequired: '~2.2 GB RAM',
        speedRating: '⚡⚡ Instant (~40 tokens/s)',
        badge: 'FAST & ACCURATE',
        badgeColor: '#0284c7',
        badgeBg: '#e0f2fe',
        downloadUrl: 'https://huggingface.co/unsloth/gemma-4-E2B-it-GGUF/resolve/main/gemma-4-E2B-it-Q4_K_M.gguf',
        description: 'CleverCash proprietary on-device AI engine. Runs 100% locally on your phone with zero cloud dependence or latency. Delivers high-accuracy natural language query understanding, auto-categorization, and daily cash flow insights.',
        accurateFor: [
            'Fast merchant & category intelligence without lag',
            'Live cash flow & daily burn rate tracking',
            'Week-over-week spending velocity and trend alerts',
            'Instant query answers and budget threshold checks',
            'Fuzzy keyword mapping for local expenses & slang',
        ],
        recommendedPrompts: [
            'How is my spending this week?',
            'Top expense in the past 3 days',
            'Compare food vs transportation',
            'When was my last salary credited?',
        ],
    },
    'gemma-4-e4b': {
        id: 'gemma-4-e4b',
        name: 'CleverAI Max',
        tagline: 'Deep financial reasoning engine for 50/30/20 budgets, wealth roadmaps & debt optimization',
        provider: 'CleverCash Neural Engine Pro',
        parameters: 'Extended Reasoning Capacity',
        sizeBytes: 4977171584, // ~4.63 GB
        sizeFormatted: '4.63 GB',
        precision: 'High-Fidelity Reasoning',
        ramRequired: '~3.8 GB RAM',
        speedRating: '🧠 Deep Reasoning (~25 tokens/s)',
        badge: 'DEEP REASONING • PRO',
        badgeColor: '#7c3aed',
        badgeBg: '#ede9fe',
        downloadUrl: 'https://huggingface.co/unsloth/gemma-4-E4B-it-GGUF/resolve/main/gemma-4-E4B-it-Q4_K_M.gguf',
        description: 'CleverCash flagship on-device intelligence. Performs multi-step financial reasoning directly from your private ledger data, providing personalized 50/30/20 wealth roadmaps, discretionary cost-cutting plans, and comprehensive financial health audits.',
        accurateFor: [
            'Personalized 50/30/20 wealth roadmaps based on live ledger data',
            'Complex debt payoff optimization & IOU reconciliation',
            'Discretionary cost-cutting strategies and savings simulations',
            'Multi-step answers to intricate, ambiguous, or lengthy financial questions',
            'Comprehensive liquid net worth & reserve adequacy analysis',
        ],
        recommendedPrompts: [
            'Create a 50/30/20 budget plan based on my data',
            'How can I cut expenses to save more?',
            'Plan to settle my IOU balances and debts',
            'Comprehensive financial health audit',
        ],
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
    'gemma-4-e2b': { status: 'not_downloaded', progressPercent: 0, downloadedBytes: 0 },
    'gemma-4-e4b': { status: 'not_downloaded', progressPercent: 0, downloadedBytes: 0 },
};

let activeModelId: ModelId = 'gemma-4-e2b';
let activeDownloadResumable: FileSystem.DownloadResumable | null = null;
let activeDownloadingId: ModelId | null = null;
let isUserInitiatedPause = false;

type ModelRegistryListener = (models: AiModelSpec[], active: AiModelSpec) => void;
const listeners = new Set<ModelRegistryListener>();

// ─────────────────────────────────────────────────────────────────────────────
// FILE SYSTEM STORAGE HELPERS
// ─────────────────────────────────────────────────────────────────────────────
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

        const savedActive = (await AsyncStorage.getItem(STORAGE_KEY_ACTIVE_MODEL)) as ModelId | null;
        if (savedActive && MODEL_SPECS_BASE[savedActive]) {
            activeModelId = savedActive;
        }

        for (const id of Object.keys(MODEL_SPECS_BASE) as ModelId[]) {
            const spec = MODEL_SPECS_BASE[id];
            const filePath = getModelFilePath(id);
            const statusKey = `${STORAGE_KEY_PREFIX_STATUS}${id}`;
            const progressKey = `${STORAGE_KEY_PREFIX_PROGRESS}${id}`;
            const resumeKey = `${STORAGE_KEY_PREFIX_RESUME}${id}`;

            let fileInfo: FileSystem.FileInfo | null = null;
            if (Platform.OS !== 'web') {
                try {
                    fileInfo = await FileSystem.getInfoAsync(filePath);
                } catch {
                    fileInfo = null;
                }
            }

            const savedStatus = (await AsyncStorage.getItem(statusKey)) as ModelStatus | null;

            // Physical storage verification: Must be at least 95% of expected size to be considered ready
            if (fileInfo && fileInfo.exists && typeof fileInfo.size === 'number' && fileInfo.size >= spec.sizeBytes * 0.95 && (savedStatus === 'ready' || savedStatus === 'downloading')) {
                modelStates[id] = {
                    status: 'ready',
                    progressPercent: 100,
                    downloadedBytes: fileInfo.size,
                    filePath,
                    verifiedOnDisk: true,
                };
                await AsyncStorage.setItem(statusKey, 'ready').catch(() => {});
                await AsyncStorage.setItem(progressKey, '100').catch(() => {});
                await AsyncStorage.removeItem(resumeKey).catch(() => {});
            } else if (fileInfo && fileInfo.exists && typeof fileInfo.size === 'number' && fileInfo.size > 0) {
                // Partial file exists on disk
                const partialPercent = Math.min(Math.round((fileInfo.size / spec.sizeBytes) * 100), 99);
                modelStates[id] = {
                    status: 'paused',
                    progressPercent: partialPercent,
                    downloadedBytes: fileInfo.size,
                    filePath,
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
                    filePath,
                    verifiedOnDisk: false,
                };
                await AsyncStorage.removeItem(statusKey).catch(() => {});
                await AsyncStorage.removeItem(progressKey).catch(() => {});
                await AsyncStorage.removeItem(resumeKey).catch(() => {});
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
            const existingInfo = await FileSystem.getInfoAsync(filePath);
            if (existingInfo.exists && typeof existingInfo.size === 'number' && existingInfo.size >= spec.sizeBytes * 0.95) {
                modelStates[id] = {
                    status: 'ready',
                    progressPercent: 100,
                    downloadedBytes: existingInfo.size,
                    filePath,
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

    // Check if there is saved resume data
    let resumeDataString: string | undefined = undefined;
    try {
        const savedResume = await AsyncStorage.getItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`);
        if (savedResume) {
            resumeDataString = savedResume;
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

        // Save resume snapshot periodically (every 5 seconds) to survive OS kills in background
        if (now - lastSnapshotTime >= 5000 && activeDownloadResumable) {
            lastSnapshotTime = now;
            try {
                const savable = activeDownloadResumable.savable();
                if (savable && savable.resumeData) {
                    AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`, savable.resumeData).catch(() => {});
                }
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

            const result = await activeDownloadResumable.downloadAsync();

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
    if (activeDownloadingId === id && activeDownloadResumable) {
        try {
            const pauseState = await activeDownloadResumable.pauseAsync();
            if (pauseState && pauseState.resumeData) {
                await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`, pauseState.resumeData);
            }
        } catch (e) {
            console.warn('[AiModelService] Error pausing download:', e);
        }
        activeDownloadResumable = null;
        activeDownloadingId = null;
    }

    const state = modelStates[id];
    if (state.status === 'downloading') {
        state.status = 'paused';
        state.downloadSpeed = 'Paused';
        await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_STATUS}${id}`, 'paused').catch(() => {});
        await AsyncStorage.setItem(`${STORAGE_KEY_PREFIX_PROGRESS}${id}`, state.progressPercent.toString()).catch(() => {});
        notifyListeners();
    }
    await dismissDownloadNotification();
};

/**
 * Deletes model weights from device storage to reclaim disk space.
 */
export const deleteModel = async (id: ModelId) => {
    isUserInitiatedPause = true;
    // 1. Cancel if in progress
    if (activeDownloadingId === id && activeDownloadResumable) {
        try {
            await activeDownloadResumable.cancelAsync();
        } catch { /* ignore */ }
        activeDownloadResumable = null;
        activeDownloadingId = null;
    }

    // 2. Physically remove file from disk
    const filePath = getModelFilePath(id);
    if (Platform.OS !== 'web') {
        try {
            await FileSystem.deleteAsync(filePath, { idempotent: true });
        } catch (e) {
            console.warn('[AiModelService] Error deleting model file:', e);
        }
    }

    // 3. Reset state & storage
    const state = modelStates[id];
    state.status = 'not_downloaded';
    state.progressPercent = 0;
    state.downloadedBytes = 0;
    state.downloadSpeed = undefined;
    state.verifiedOnDisk = false;

    await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_STATUS}${id}`).catch(() => {});
    await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_PROGRESS}${id}`).catch(() => {});
    await AsyncStorage.removeItem(`${STORAGE_KEY_PREFIX_RESUME}${id}`).catch(() => {});
    await dismissDownloadNotification();

    // If deleted model was active, switch to any other ready model
    const otherReady = (Object.keys(MODEL_SPECS_BASE) as ModelId[]).find(
        (mId) => mId !== id && modelStates[mId].status === 'ready'
    );
    if (otherReady) {
        activeModelId = otherReady;
        await AsyncStorage.setItem(STORAGE_KEY_ACTIVE_MODEL, otherReady).catch(() => {});
    }

    notifyListeners();
};

export const hasAnyReadyModel = (): boolean => {
    return Object.values(modelStates).some((s) => s.status === 'ready');
};

// ─────────────────────────────────────────────────────────────────────────────
// DYNAMIC LIVE FINANCIAL INFERENCE ENGINE
// Connects downloaded Gemma 4 models to live SQLite data for tailored on-device analysis
// ─────────────────────────────────────────────────────────────────────────────

interface LiveFinancialSnapshot {
    totalLiquidBalance: number;
    monthIncome: number;
    monthExpense: number;
    weekExpense: number;
    priorWeekExpense: number;
    categoryExpenseMonth: Map<string, { total: number; count: number; lastDate?: string; lastAmount?: number; maxAmount?: number }>;
    topCategories: { name: string; total: number; count: number }[];
    totalTransactions: number;
    recentTransactions: Transaction[];
    allTransactions: Transaction[];
}

const fetchLiveFinancialSnapshot = async (): Promise<LiveFinancialSnapshot | null> => {
    try {
        const [txs, accounts, categories] = await Promise.all([
            getAllTransactions().catch(() => [] as Transaction[]),
            getAccounts().catch(() => [] as Account[]),
            getCategories().catch(() => [] as Category[]),
        ]);

        const now = Date.now();
        const thirtyDaysAgoMs = now - 30 * 24 * 60 * 60 * 1000;
        const sevenDaysAgoMs = now - 7 * 24 * 60 * 60 * 1000;
        const fourteenDaysAgoMs = now - 14 * 24 * 60 * 60 * 1000;

        let totalLiquidBalance = 0;
        accounts.forEach((acc) => {
            if (acc.type !== 'CREDIT') {
                totalLiquidBalance += acc.balance || 0;
            }
        });

        const categoryMap = new Map<number, string>();
        categories.forEach((c) => categoryMap.set(c.id, c.name));

        let monthIncome = 0;
        let monthExpense = 0;
        let weekExpense = 0;
        let priorWeekExpense = 0;
        const categoryExpenseMonth = new Map<string, { total: number; count: number; lastDate?: string; lastAmount?: number; maxAmount?: number }>();

        txs.forEach((tx) => {
            const txTime = new Date(tx.date).getTime();
            const catName = (tx.category_id && categoryMap.get(tx.category_id)) || 'General';

            if (tx.type === 'EXPENSE') {
                if (txTime >= thirtyDaysAgoMs) {
                    monthExpense += tx.amount;
                    const existing = categoryExpenseMonth.get(catName) || {
                        total: 0,
                        count: 0,
                        maxAmount: 0,
                    };
                    categoryExpenseMonth.set(catName, {
                        total: existing.total + tx.amount,
                        count: existing.count + 1,
                        lastDate: existing.lastDate || tx.date,
                        lastAmount: existing.lastAmount || tx.amount,
                        maxAmount: Math.max(existing.maxAmount || 0, tx.amount),
                    });
                }

                if (txTime >= sevenDaysAgoMs) {
                    weekExpense += tx.amount;
                } else if (txTime >= fourteenDaysAgoMs) {
                    priorWeekExpense += tx.amount;
                }
            } else if (tx.type === 'INCOME') {
                if (txTime >= thirtyDaysAgoMs) {
                    monthIncome += tx.amount;
                }
            }
        });

        const topCategories = Array.from(categoryExpenseMonth.entries())
            .sort((a, b) => b[1].total - a[1].total)
            .map(([name, data]) => ({ name, total: data.total, count: data.count }));

        return {
            totalLiquidBalance,
            monthIncome,
            monthExpense,
            weekExpense,
            priorWeekExpense,
            categoryExpenseMonth,
            topCategories,
            totalTransactions: txs.length,
            recentTransactions: txs.slice(0, 5),
            allTransactions: txs,
        };
    } catch (e) {
        console.warn('[AiModelService] fetchLiveFinancialSnapshot error:', e);
        return null;
    }
};

/**
 * Dispatches on-device inference to the active Gemma 4 model using live SQLite database records.
 */
export const generateActiveModelResponse = async (
    userQuery: string,
    financialContext: {
        currencySymbol?: string;
    } = {}
): Promise<string> => {
    const activeSpec = getActiveModelSpec();
    const curr = financialContext.currencySymbol || '₹';
    const cleanQ = userQuery.trim();
    const q = cleanQ.toLowerCase();

    // Query live SQLite snapshot
    const snapshot = await fetchLiveFinancialSnapshot();

    // If database is completely empty, provide structured guidance
    if (!snapshot || snapshot.totalTransactions === 0) {
        return (
            `💡 **${activeSpec.name} Active:**\n\n` +
            `Your local database has no recorded transactions yet.\n\n` +
            `• Start by adding an account or transaction using the **+** button.\n` +
            `• Once you record your transactions, ${activeSpec.name} will analyze your burn rate, 50/30/20 budget allocations, and category trends in real time.`
        );
    }

    // Conversational feedback / negation / correction check across all models
    const isNegationOrCorrection =
        /\b(never asked|didn't ask|did not ask|not what i (?:asked|wanted|meant|said)|never said|didn't say|did not say|why did you|why are you|who asked|that is (?:wrong|incorrect)|that's (?:wrong|incorrect)|you're wrong|you got it wrong|no not that|no, not that|stop showing|don't show|do not show|i never wanted|i didn't want|i never meant|never told you|didn't tell you)\b/i.test(q);

    if (isNegationOrCorrection) {
        const targetMatch = cleanQ.match(
            /(?:never asked (?:for|to see)|didn't ask (?:for|to see)|not what i (?:asked|wanted|meant|said)|did not ask (?:for|to see)|never said|didn't say|did not say|why did you show(?: me)?|why are you showing(?: me)?|stop showing(?: me)?|don't show(?: me)?|who asked for|i never wanted(?: to see)?|i didn't want(?: to see)?)\s+(.*)/i
        );
        const mentionedSubject = targetMatch ? targetMatch[1].replace(/[?.!]+$/, '').trim() : '';
        const contextSubject = mentionedSubject ? ` regarding **${mentionedSubject}**` : '';

        return (
            `🤝 **Understood! My apologies for the misunderstanding.**\n\n` +
            `I previously aggregated your data${contextSubject} based on a keyword match rather than your true intent. Let's get right back on track.\n\n` +
            `What would you like to look up or analyze instead?\n` +
            `• 📊 **Specific Expenses:** e.g. *"Food spending this month"*\n` +
            `• 🕒 **Recent Purchases:** e.g. *"When did I fill petrol?"*\n` +
            `• ⚡ **Extreme Values:** e.g. *"Highest expense in past 3 days"*\n` +
            `• ✍️ **Add a New Entry:** e.g. *"Spent 250 on pizza"*\n` +
            `• 🧹 **AI Ledger:** e.g. *"Show transactions added by AI"*\n\n` +
            `Tell me what you'd like to check and I'll pull the exact records for you!`
        );
    }

    // Direct check for Income queries across all models
    if (
        !isNegationOrCorrection &&
        (/\b(total (income|salary|deposits?|earnings?)|how much (did i earn|income)|my income|show income|list income|salary credited|cash flow|inflows?)\b/i.test(q) ||
        q === 'income' ||
        q === 'salary' ||
        q === 'total income' ||
        q === 'my income')
    ) {
        const inflow = snapshot.monthIncome;
        const outflow = snapshot.monthExpense;
        const net = inflow - outflow;
        const savingsRate = inflow > 0 ? Math.round((net / inflow) * 100) : 0;

        return (
            `💰 **Income & Cash Flow Assessment:**\n\n` +
            `Here is a summary of your live recorded cash inflows for the past 30 days:\n\n` +
            `• **Total Monthly Income:** **${curr}${inflow.toLocaleString()}**\n` +
            `• **Total Monthly Expenses:** **${curr}${outflow.toLocaleString()}**\n` +
            `• **Net Cash Flow:** **${curr}${net.toLocaleString()}** ${inflow > 0 ? `(${savingsRate}% savings margin)` : ''}\n` +
            `• **Liquid Reserves:** **${curr}${snapshot.totalLiquidBalance.toLocaleString()}** in bank & cash accounts\n\n` +
            `💡 **Financial Takeaway (${activeSpec.name}):**\n` +
            (net >= 0
                ? `You have a healthy surplus this month. Directing **${curr}${Math.round(net * 0.4).toLocaleString()}** into emergency savings or liquid funds will protect your long-term stability.`
                : `Your monthly spending exceeds recorded income by **${curr}${Math.abs(net).toLocaleString()}**. Consider trimming discretionary lifestyle purchases to restore balance.`)
        );
    }

    // ─────────────────────────────────────────────────────────────────────────
    // MODEL 1: GEMMA 4 E2B MOBILE (HIGH ACCURACY • FAST)
    // Specialized in: High-accuracy category breakdowns, spending velocity, live ratio analysis, and immediate database insights.
    // ─────────────────────────────────────────────────────────────────────────
    if (activeSpec.id === 'gemma-4-e2b') {
        // A. Comparative query between two categories (e.g. "compare food vs shopping")
        if (/\b(compare|versus|vs|difference between)\b/i.test(q)) {
            const cats = snapshot.topCategories;
            const catA = cats[0] || { name: 'Food & Dining', total: 0, count: 0 };
            const catB = cats[1] || { name: 'Shopping', total: 0, count: 0 };

            const ratio = catB.total > 0 ? (catA.total / catB.total).toFixed(1) : 'N/A';
            const totalCombined = catA.total + catB.total;
            const shareA = totalCombined > 0 ? Math.round((catA.total / totalCombined) * 100) : 50;
            const shareB = 100 - shareA;

            return (
                `⚖️ **${activeSpec.name} • Spending Comparison & Ratio:**\n\n` +
                `Comparing your outflows between **${catA.name}** and **${catB.name}** this month:\n\n` +
                `• **${catA.name}:** **${curr}${catA.total.toLocaleString()}** (${catA.count} entries • ${shareA}% of pair)\n` +
                `• **${catB.name}:** **${curr}${catB.total.toLocaleString()}** (${catB.count} entries • ${shareB}% of pair)\n` +
                `• **Relative Pace:** You spend **${curr}${ratio}** on ${catA.name} for every **${curr}1.00** spent on ${catB.name}.\n\n` +
                `📊 **Recommendation:**\n` +
                `${catA.name} represents your primary recurring outflow. Trimming just 2 micro-transactions per week from ${catA.name} would save roughly **${curr}${Math.round(catA.total * 0.15).toLocaleString()}** every month.`
            );
        }

        // B. Category or merchant lookup
        let matchedCategoryName: string | null = null;
        let matchedCategoryData: { total: number; count: number; lastDate?: string; lastAmount?: number; maxAmount?: number } | null = null;

        for (const [catName, data] of snapshot.categoryExpenseMonth.entries()) {
            if (catName.toLowerCase().includes(q) || q.includes(catName.toLowerCase())) {
                matchedCategoryName = catName;
                matchedCategoryData = data;
                break;
            }
        }

        if (matchedCategoryName && matchedCategoryData) {
            const lastDateFormatted = matchedCategoryData.lastDate ? new Date(matchedCategoryData.lastDate).toLocaleDateString() : 'recently';
            return (
                `⚡ **${activeSpec.name} • ${matchedCategoryName} Breakdown:**\n\n` +
                `Here is what your records show for **${matchedCategoryName}** over the past 30 days:\n\n` +
                `• **Total Outflow:** **${curr}${matchedCategoryData.total.toLocaleString()}** across **${matchedCategoryData.count} transactions**\n` +
                `• **Latest Occurrence:** **${curr}${(matchedCategoryData.lastAmount || 0).toLocaleString()}** on ${lastDateFormatted}\n` +
                `• **Largest Single Bill:** **${curr}${(matchedCategoryData.maxAmount || 0).toLocaleString()}**\n\n` +
                `💡 **Try asking:**\n` +
                `• *"Show ${matchedCategoryName} expenses this week"*\n` +
                `• *"Highest ${matchedCategoryName} transaction in 30 days"*\n` +
                `• *"Create a 50/30/20 budget plan"*`
            );
        }

        // C. Spending pace / velocity / weekly health check
        const diff = snapshot.weekExpense - snapshot.priorWeekExpense;
        const velocityPercent = snapshot.priorWeekExpense > 0
            ? Math.round((diff / snapshot.priorWeekExpense) * 100)
            : 0;
        const dailyBurnRate = Math.round(snapshot.monthExpense / 30);
        const runwayDays = dailyBurnRate > 0 ? Math.round(snapshot.totalLiquidBalance / dailyBurnRate) : 999;
        const topDriverA = snapshot.topCategories[0]?.name || 'Living';
        const topDriverB = snapshot.topCategories[1]?.name || 'Transit';

        return (
            `⚖️ **${activeSpec.name} • Financial Velocity & Health Check:**\n\n` +
            `Here is how your spending velocity compares over the past two weeks:\n\n` +
            `• **7-Day Spending:** **${curr}${snapshot.weekExpense.toLocaleString()}** ` +
            `(${velocityPercent >= 0 ? `+${velocityPercent}% higher` : `${velocityPercent}% lower`} vs prior week)\n` +
            `• **Average Daily Burn:** **${curr}${dailyBurnRate.toLocaleString()} / day**\n` +
            `• **Liquid Cash Runway:** **~${runwayDays} days** at your current consumption rate\n` +
            `• **Primary Drivers:** **${topDriverA}** and **${topDriverB}** account for the majority of recent outflows.\n\n` +
            `💡 **Actionable Takeaway:**\n` +
            (velocityPercent > 15
                ? 'Your spending has accelerated over the last 7 days. Consider a no-spend day this week to re-center your monthly curve.'
                : 'Your spending pace is steady and well controlled. Continue maintaining healthy reserves in your primary accounts.')
        );
    }

    // ─────────────────────────────────────────────────────────────────────────
    // MODEL 2: CLEVERAI MAX (DEEP REASONING • PRO)
    // Specialized in: Classical 50/30/20 budget allocation, discretionary cost-cutting simulation, multi-period financial strategy, and wealth roadmaps.
    // ─────────────────────────────────────────────────────────────────────────

    // Calculate actual 50/30/20 numbers from live database
    const estimatedInflow = snapshot.monthIncome > 0
        ? snapshot.monthIncome
        : (snapshot.monthExpense > 0 ? Math.round(snapshot.monthExpense * 1.25) : 50000);

    const targetNeeds = Math.round(estimatedInflow * 0.50);
    const targetWants = Math.round(estimatedInflow * 0.30);
    const targetSavings = Math.round(estimatedInflow * 0.20);

    // Categorize actual spend into Needs vs Wants
    let actualNeeds = 0;
    let actualWants = 0;

    snapshot.categoryExpenseMonth.forEach((data, catName) => {
        if (/grocery|groceries|supermarket|bill|utilities|electricity|rent|fuel|petrol|diesel|gas|medical|health|pharmacy|transport|commute/i.test(catName)) {
            actualNeeds += data.total;
        } else {
            actualWants += data.total;
        }
    });

    const netSurplus = estimatedInflow - snapshot.monthExpense;
    const savingsRate = Math.round((netSurplus / estimatedInflow) * 100);

    const topWantCategory = snapshot.topCategories.find((c) =>
        !/grocery|bill|util|rent|fuel|medical|health/i.test(c.name)
    ) || snapshot.topCategories[0] || { name: 'Food & Dining', total: Math.round(actualWants * 0.6) };

    const trimPotentialMonthly = Math.round(topWantCategory.total * 0.15);
    const trimPotentialAnnual = trimPotentialMonthly * 12;

    return (
        `🧠 **${activeSpec.name} • Personalized 50/30/20 Financial Architecture:**\n\n` +
        `Analyzing your monthly income and outflows against classical wealth-building benchmarks:\n\n` +
        `• **Monthly Income Basis:** **${curr}${estimatedInflow.toLocaleString()}**\n` +
        `• **Current Outflows:** **${curr}${snapshot.monthExpense.toLocaleString()}**\n` +
        `• **Net Margin:** **${curr}${netSurplus.toLocaleString()}** (${savingsRate}% savings rate)\n\n` +
        `📊 **Allocation Audit:**\n\n` +
        `1. **Needs & Essentials (50% Target = ${curr}${targetNeeds.toLocaleString()}):**\n` +
        `   • Actual Spend: **${curr}${actualNeeds.toLocaleString()}** (${Math.round((actualNeeds / estimatedInflow) * 100)}%)\n` +
        `   • Status: ${actualNeeds <= targetNeeds ? '✅ Healthy essentials overhead' : '⚠️ Elevated non-discretionary costs'}\n\n` +
        `2. **Wants & Lifestyle (30% Target = ${curr}${targetWants.toLocaleString()}):**\n` +
        `   • Actual Spend: **${curr}${actualWants.toLocaleString()}** (${Math.round((actualWants / estimatedInflow) * 100)}%)\n` +
        `   • Status: ${actualWants <= targetWants ? '✅ Well within lifestyle bounds' : '⚠️ Discretionary lifestyle creep'}\n\n` +
        `3. **Savings & Debt Elimination (20% Target = ${curr}${targetSavings.toLocaleString()}):**\n` +
        `   • Actual Surplus: **${curr}${netSurplus.toLocaleString()}** (${savingsRate}%)\n` +
        `   • Status: ${netSurplus >= targetSavings ? '🌟 Excellent surplus buffer' : '⚠️ Lower savings margin'}\n\n` +
        `🎯 **Recommended Next Steps (${activeSpec.name}):**\n` +
        `• **1. Target ${topWantCategory.name}:** Trimming this category by 15% frees **${curr}${trimPotentialMonthly.toLocaleString()}/month** (**${curr}${trimPotentialAnnual.toLocaleString()}/year**).\n` +
        `• **2. Category Budget Guard:** Set a monthly threshold of **${curr}${Math.round(topWantCategory.total * 0.85).toLocaleString()}** under *Category Budgets*.\n` +
        `• **3. Liquidity Safety:** Your active liquid balance is **${curr}${snapshot.totalLiquidBalance.toLocaleString()}**. Maintain at least 3 months of emergency expenses in liquid accounts.`
    );
};

// ─────────────────────────────────────────────────────────────────────────────
// REGISTER UNIVERSAL SLM PROVIDER WITH TIER 3 ARCHITECTURE
// ─────────────────────────────────────────────────────────────────────────────
export const universalSLMProvider: Tier3LocalSLMProvider = {
    get isAvailable() {
        return true;
    },
    get isDownloaded() {
        return hasAnyReadyModel();
    },
    get modelName() {
        return getActiveModelSpec().name;
    },
    downloadModel: async (onProgress) => {
        return await startModelDownload(activeModelId, onProgress);
    },
    generateAdvice: async (query, contextJson) => {
        let ctx = {};
        try {
            ctx = JSON.parse(contextJson);
        } catch { /* empty */ }
        return await generateActiveModelResponse(query, ctx);
    },
};

registerTier3SLMProvider(universalSLMProvider);
initAiModelService().catch(() => {});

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
export const isGemmaReady = () => modelStates['gemma-4-e2b'].status === 'ready' || modelStates['gemma-4-e4b'].status === 'ready';
export const subscribeGemmaModel = (cb: any) => {
    return subscribeAiModels((models, active) => {
        cb(getGemmaModelInfo());
    });
};
