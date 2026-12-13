export interface IdleDeadlineLike {
    readonly didTimeout: boolean;
    timeRemaining(): number;
}

export interface IdleRequestOptionsLike {
    timeout?: number;
}

export type IdleTaskHandle =
    | { kind: 'idle'; id: number }
    | { kind: 'timeout'; id: ReturnType<typeof setTimeout> };

type RequestIdleCallbackFn = (
    callback: (deadline: IdleDeadlineLike) => void,
    options?: IdleRequestOptionsLike
) => number;

type CancelIdleCallbackFn = (handle: number) => void;

const getIdleApis = (): {
    requestIdleCallback?: RequestIdleCallbackFn;
    cancelIdleCallback?: CancelIdleCallbackFn;
} => {
    const g = globalThis as typeof globalThis & {
        requestIdleCallback?: RequestIdleCallbackFn;
        cancelIdleCallback?: CancelIdleCallbackFn;
    };
    return {
        requestIdleCallback:
            typeof g.requestIdleCallback === 'function' ? g.requestIdleCallback : undefined,
        cancelIdleCallback:
            typeof g.cancelIdleCallback === 'function' ? g.cancelIdleCallback : undefined,
    };
};

const createFallbackDeadline = (startMs: number, didTimeout = false): IdleDeadlineLike => ({
    didTimeout,
    timeRemaining: () => Math.max(0, 12 - (Date.now() - startMs)),
});

/**
 * Schedules work to run during the runtime's next idle window via `requestIdleCallback`,
 * falling back cleanly to `setTimeout` only in runtimes (e.g. Jest/Node) that do not expose it.
 */
export const scheduleIdleTask = (
    callback: (deadline: IdleDeadlineLike) => void,
    options?: IdleRequestOptionsLike
): IdleTaskHandle => {
    const { requestIdleCallback } = getIdleApis();
    if (requestIdleCallback) {
        const id = requestIdleCallback(callback, options);
        return { kind: 'idle', id };
    }

    const delay = options?.timeout !== undefined ? Math.min(Math.max(0, options.timeout), 50) : 0;
    const id = setTimeout(() => {
        callback(createFallbackDeadline(Date.now(), false));
    }, delay);
    return { kind: 'timeout', id };
};

/**
 * Cancels a previously scheduled idle task handle safely.
 */
export const cancelIdleTask = (handle: IdleTaskHandle | null | undefined): void => {
    if (!handle) return;
    if (handle.kind === 'idle') {
        const { cancelIdleCallback } = getIdleApis();
        if (cancelIdleCallback) {
            cancelIdleCallback(handle.id);
        }
        return;
    }
    clearTimeout(handle.id);
};

/**
 * Resolves with an `IdleDeadlineLike` when the runtime yields an idle slice.
 */
export const waitForIdle = (
    options?: IdleRequestOptionsLike & { signal?: AbortSignal }
): Promise<IdleDeadlineLike> => {
    if (options?.signal?.aborted) {
        return Promise.resolve(createFallbackDeadline(Date.now(), false));
    }

    return new Promise((resolve) => {
        let settled = false;
        let handle: IdleTaskHandle | null = null;

        const onAbort = () => {
            if (settled) return;
            settled = true;
            cancelIdleTask(handle);
            options?.signal?.removeEventListener('abort', onAbort);
            resolve(createFallbackDeadline(Date.now(), false));
        };

        options?.signal?.addEventListener('abort', onAbort, { once: true });

        handle = scheduleIdleTask(
            (deadline) => {
                if (settled) return;
                settled = true;
                options?.signal?.removeEventListener('abort', onAbort);
                resolve(deadline);
            },
            options?.timeout !== undefined ? { timeout: options.timeout } : undefined
        );
    });
};

export interface ChunkedIdleOptions {
    /** Minimum remaining frame budget (ms) required to continue within the same idle slice. */
    minRemainingMs?: number;
    /** Hard cap on items processed in a single idle slice so large loops stay responsive. */
    maxItemsPerSlice?: number;
    /** Maximum wait before React Native / browser forces the idle slice to execute. */
    timeout?: number;
    /** Optional AbortSignal to stop remaining chunks cleanly. */
    signal?: AbortSignal;
}

/**
 * Breaks a long batch loop into smaller idle-scheduled chunks using `requestIdleCallback`.
 * Each slice processes items until either `maxItemsPerSlice` is reached or `deadline.timeRemaining()`
 * drops below `minRemainingMs`, yielding between chunks to keep animations and input smooth.
 */
export const runChunkedIdleWork = async <T>(
    items: readonly T[],
    processItem: (item: T, index: number) => unknown,
    options: ChunkedIdleOptions = {}
): Promise<{ processed: number; cancelled: boolean }> => {
    if (items.length === 0) {
        return { processed: 0, cancelled: false };
    }

    const {
        minRemainingMs = 2,
        maxItemsPerSlice = 10,
        timeout = 1000,
        signal,
    } = options;

    let index = 0;

    while (index < items.length) {
        if (signal?.aborted) {
            return { processed: index, cancelled: true };
        }

        const deadline = await waitForIdle({ timeout, signal });
        if (signal?.aborted) {
            return { processed: index, cancelled: true };
        }

        let sliceCount = 0;
        while (index < items.length) {
            if (signal?.aborted) {
                return { processed: index, cancelled: true };
            }

            await processItem(items[index], index);
            index += 1;
            sliceCount += 1;

            if (sliceCount >= maxItemsPerSlice) {
                break;
            }
            if (!deadline.didTimeout && deadline.timeRemaining() <= minRemainingMs) {
                break;
            }
        }
    }

    return { processed: index, cancelled: false };
};

/**
 * Runs independent background tasks sequentially across separate `requestIdleCallback` frames
 * to prevent a cold-start spike of concurrent work. Returns a cancellation function.
 */
export const runIdleQueue = (
    tasks: readonly (() => unknown)[],
    options?: IdleRequestOptionsLike
): (() => void) => {
    let cancelled = false;
    let activeHandle: IdleTaskHandle | null = null;
    let cursor = 0;

    const scheduleNext = () => {
        if (cancelled || cursor >= tasks.length) return;
        activeHandle = scheduleIdleTask(async () => {
            if (cancelled) return;
            const task = tasks[cursor++];
            try {
                await task();
            } catch (err) {
                console.warn('[IdleQueue] Task error:', err);
            }
            scheduleNext();
        }, options);
    };

    scheduleNext();

    return () => {
        cancelled = true;
        cancelIdleTask(activeHandle);
        activeHandle = null;
    };
};
