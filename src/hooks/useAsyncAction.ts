// src/hooks/useAsyncAction.ts
import { useCallback, useEffect, useRef, useState } from 'react';
import { showActionFeedback } from '../services/FeedbackToastService';

export interface AsyncActionOptions {
    /** Message shown as a gentle toast if the user double-taps while already running. */
    busyMessage?: string;
}

export type AsyncActionDefault = string | AsyncActionOptions;

const resolveBusyMessage = (
    input: AsyncActionDefault | undefined,
    fallback: string
): string => {
    if (typeof input === 'string') {
        return input.trim() || fallback;
    }
    return input?.busyMessage?.trim() || fallback;
};

/**
 * Prevents concurrent duplicate execution of an async UI handler using an immediate
 * synchronous ref lock alongside reactive `isRunning` state for spinners/disabling.
 */
export function useAsyncAction(defaultConfig?: AsyncActionDefault) {
    const defaultBusyMessage = resolveBusyMessage(
        defaultConfig,
        'Already in progress, please wait...'
    );
    const [isRunning, setIsRunning] = useState(false);
    const inFlightRef = useRef(false);
    const isMountedRef = useRef(true);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    const run = useCallback(
        async <T,>(
            fn: () => Promise<T>,
            options?: AsyncActionOptions
        ): Promise<{ executed: boolean; result?: T }> => {
            if (inFlightRef.current) {
                showActionFeedback(options?.busyMessage || defaultBusyMessage);
                return { executed: false };
            }
            inFlightRef.current = true;
            if (isMountedRef.current) setIsRunning(true);
            try {
                const result = await fn();
                return { executed: true, result };
            } finally {
                inFlightRef.current = false;
                if (isMountedRef.current) setIsRunning(false);
            }
        },
        [defaultBusyMessage]
    );

    const notifyBusy = useCallback(
        (message?: string) => {
            showActionFeedback(message || defaultBusyMessage);
        },
        [defaultBusyMessage]
    );

    return { isRunning, run, notifyBusy };
}

/**
 * Tracks independent per-item async locks cleanly using a Set<TKey> so concurrent actions
 * on separate list rows do not overwrite one another's busy state.
 */
export function useKeyedAsyncAction<TKey = string | number>(
    defaultConfig?: AsyncActionDefault
) {
    const defaultBusyMessage = resolveBusyMessage(
        defaultConfig,
        'Action already in progress...'
    );
    const [busyKeys, setBusyKeys] = useState<Set<TKey>>(() => new Set());
    const inFlightRef = useRef<Set<TKey>>(new Set());
    const isMountedRef = useRef(true);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    const isKeyBusy = useCallback((key: TKey) => busyKeys.has(key), [busyKeys]);

    const runForKey = useCallback(
        async <T,>(
            key: TKey,
            fn: () => Promise<T>,
            options?: AsyncActionOptions
        ): Promise<{ executed: boolean; result?: T }> => {
            if (inFlightRef.current.has(key)) {
                showActionFeedback(options?.busyMessage || defaultBusyMessage);
                return { executed: false };
            }
            inFlightRef.current.add(key);
            if (isMountedRef.current) {
                setBusyKeys((prev) => {
                    const next = new Set(prev);
                    next.add(key);
                    return next;
                });
            }
            try {
                const result = await fn();
                return { executed: true, result };
            } finally {
                inFlightRef.current.delete(key);
                if (isMountedRef.current) {
                    setBusyKeys((prev) => {
                        if (!prev.has(key)) return prev;
                        const next = new Set(prev);
                        next.delete(key);
                        return next;
                    });
                }
            }
        },
        [defaultBusyMessage]
    );

    return { busyKeys, isKeyBusy, runForKey, anyBusy: busyKeys.size > 0 };
}
