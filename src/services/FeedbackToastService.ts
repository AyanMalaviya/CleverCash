// src/services/FeedbackToastService.ts
import { Platform, ToastAndroid } from 'react-native';

export interface FeedbackToastPayload {
    id: number;
    message: string;
}

type ToastListener = (payload: FeedbackToastPayload | null) => void;

const listeners = new Set<ToastListener>();
let lastMessage = '';
let lastShownAt = 0;
let seq = 0;

/**
 * Displays lightweight, non-blocking user feedback (used for impatient double-taps
 * and brief status confirmations). Throttles identical messages to avoid toast spam.
 */
export const showActionFeedback = (message: string, throttleMs = 1200): void => {
    const trimmed = message.trim();
    if (!trimmed) return;

    const now = Date.now();
    if (trimmed === lastMessage && now - lastShownAt < throttleMs) {
        return;
    }
    lastMessage = trimmed;
    lastShownAt = now;

    if (Platform.OS === 'android') {
        try {
            ToastAndroid.show(trimmed, ToastAndroid.SHORT);
        } catch {
            // Safe no-op in non-native test environments
        }
        return;
    }

    const payload: FeedbackToastPayload = { id: ++seq, message: trimmed };
    listeners.forEach((listener) => listener(payload));
};

export const subscribeToFeedbackToasts = (listener: ToastListener): (() => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};
