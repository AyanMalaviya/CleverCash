// src/services/SecurityLockService.ts
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import Aes from 'react-native-aes-crypto';
import { constantTimeEqual } from '../database/security';
import { logActivity } from './ActivityLogService';

const PIN_KEY = 'CLEVERCASH_APP_LOCK_PIN';
const PIN_ATTEMPT_STATE_KEY = 'CLEVERCASH_PIN_ATTEMPT_STATE';

const PIN_HASH_VERSION = 2;
const PIN_KDF = 'pbkdf2-sha256';
const PIN_PBKDF2_COST = 50_000;
const PIN_KEY_BITS = 256;
const MAX_ATTEMPTS_BEFORE_LOCKOUT = 5;

const LOCKOUT_DURATIONS_MS = [
    30_000,   // 5th failed attempt -> 30s
    60_000,   // 6th failed attempt -> 1m
    120_000,  // 7th failed attempt -> 2m
    300_000,  // 8th+ failed attempt -> 5m
];

interface StoredPinRecordV2 {
    v: number;
    kdf: string;
    cost: number;
    salt: string;
    hash: string;
}

interface PinAttemptState {
    failedAttempts: number;
    lockedUntil: number;
}

export interface PinLockoutStatus {
    locked: boolean;
    remainingSeconds: number;
    failedAttempts: number;
    attemptsRemainingBeforeLock: number;
}

export interface PinVerificationResult {
    valid: boolean;
    locked: boolean;
    remainingSeconds: number;
    attemptsRemainingBeforeLock: number;
}

const hashPinWithSalt = async (pin: string, salt: string, cost: number): Promise<string> => {
    const saltedInput = `clevercash:pin:v2:${pin}`;
    return Aes.pbkdf2(saltedInput, salt, cost, PIN_KEY_BITS, 'sha256');
};

const createHashedPinPayload = async (pin: string): Promise<string> => {
    const salt = await Aes.randomKey(16);
    const hash = await hashPinWithSalt(pin, salt, PIN_PBKDF2_COST);
    const record: StoredPinRecordV2 = {
        v: PIN_HASH_VERSION,
        kdf: PIN_KDF,
        cost: PIN_PBKDF2_COST,
        salt,
        hash,
    };
    return JSON.stringify(record);
};

const parseStoredPin = (raw: string | null): { type: 'v2'; record: StoredPinRecordV2 } | { type: 'legacy'; pin: string } | null => {
    if (!raw || raw.trim().length === 0) return null;
    if (raw.startsWith('{')) {
        try {
            const parsed = JSON.parse(raw) as Partial<StoredPinRecordV2>;
            if (
                parsed.v === PIN_HASH_VERSION &&
                parsed.kdf === PIN_KDF &&
                typeof parsed.cost === 'number' &&
                Number.isInteger(parsed.cost) &&
                parsed.cost >= 1000 &&
                parsed.cost <= 1_000_000 &&
                typeof parsed.salt === 'string' &&
                parsed.salt.length >= 16 &&
                typeof parsed.hash === 'string' &&
                parsed.hash.length === 64
            ) {
                return { type: 'v2', record: parsed as StoredPinRecordV2 };
            }
        } catch {
            return null;
        }
        return null;
    }
    return { type: 'legacy', pin: raw };
};

const readAttemptState = async (): Promise<PinAttemptState> => {
    try {
        const raw = await SecureStore.getItemAsync(PIN_ATTEMPT_STATE_KEY);
        if (!raw) return { failedAttempts: 0, lockedUntil: 0 };
        const parsed = JSON.parse(raw) as Partial<PinAttemptState>;
        return {
            failedAttempts: typeof parsed.failedAttempts === 'number' && parsed.failedAttempts >= 0 ? parsed.failedAttempts : 0,
            lockedUntil: typeof parsed.lockedUntil === 'number' && parsed.lockedUntil >= 0 ? parsed.lockedUntil : 0,
        };
    } catch {
        return { failedAttempts: 0, lockedUntil: 0 };
    }
};

const clearAttemptState = async (): Promise<void> => {
    try {
        await SecureStore.deleteItemAsync(PIN_ATTEMPT_STATE_KEY);
    } catch {
        // Ignore cleanup error
    }
};

const recordFailedAttempt = async (prev: PinAttemptState): Promise<PinLockoutStatus> => {
    const failedAttempts = prev.failedAttempts + 1;
    let lockedUntil = 0;
    if (failedAttempts >= MAX_ATTEMPTS_BEFORE_LOCKOUT) {
        const tierIndex = Math.min(
            failedAttempts - MAX_ATTEMPTS_BEFORE_LOCKOUT,
            LOCKOUT_DURATIONS_MS.length - 1
        );
        lockedUntil = Date.now() + LOCKOUT_DURATIONS_MS[tierIndex];
    }

    const nextState: PinAttemptState = { failedAttempts, lockedUntil };
    try {
        await SecureStore.setItemAsync(PIN_ATTEMPT_STATE_KEY, JSON.stringify(nextState));
    } catch {
        // Ignore storage write error
    }

    const remainingMs = Math.max(0, lockedUntil - Date.now());
    return {
        locked: remainingMs > 0,
        remainingSeconds: Math.ceil(remainingMs / 1000),
        failedAttempts,
        attemptsRemainingBeforeLock: Math.max(0, MAX_ATTEMPTS_BEFORE_LOCKOUT - failedAttempts),
    };
};

// --- PRIVACY SCREEN MODE ---
// Hides the screen in Android Recent Apps & prevents screenshots when App Lock is enabled
export const enablePrivacyMode = async (): Promise<void> => {
    try {
        await ScreenCapture.preventScreenCaptureAsync();
    } catch (e) {
        console.warn("Failed to enable privacy mode:", e);
    }
};

export const disablePrivacyMode = async (): Promise<void> => {
    try {
        await ScreenCapture.allowScreenCaptureAsync();
    } catch (e) {
        console.warn("Failed to disable privacy mode:", e);
    }
};

// Initializes privacy mode on app startup based on lock status and returns whether lock is active
export const initializeSecuritySettings = async (): Promise<boolean> => {
    const isLocked = await isAppLockEnabled();
    if (isLocked) {
        await enablePrivacyMode();
    } else {
        await disablePrivacyMode();
    }
    return isLocked;
};

// Saves a salted PBKDF2-SHA256 digest of the 6-digit PIN and enables privacy mode (blocks screenshots)
export const enableAppLock = async (pin: string): Promise<void> => {
    const wasEnabled = await isAppLockEnabled();
    const hashedPayload = await createHashedPinPayload(pin);
    await SecureStore.setItemAsync(PIN_KEY, hashedPayload);
    await clearAttemptState();
    await enablePrivacyMode();
    await logActivity({
        category: 'SECURITY',
        action: wasEnabled ? 'APP_LOCK_PIN_CHANGED' : 'APP_LOCK_ON',
        title: wasEnabled ? 'Security PIN updated' : 'App Lock turned ON',
        details: wasEnabled
            ? 'Updated App Lock PIN and privacy protection.'
            : 'Enabled PIN & biometric lock with screen-capture protection.',
        previousValue: wasEnabled ? 'ON' : 'OFF',
        newValue: 'ON',
        source: 'Security Settings',
    });
};

// Removes the PIN & attempt state and disables privacy mode (allows screenshots)
export const disableAppLock = async (): Promise<void> => {
    const wasEnabled = await isAppLockEnabled();
    try {
        await SecureStore.deleteItemAsync(PIN_KEY);
    } catch (e) {
        console.warn("Failed to delete PIN from SecureStore:", e);
    }
    await clearAttemptState();
    await disablePrivacyMode();
    if (wasEnabled) {
        await logActivity({
            category: 'SECURITY',
            action: 'APP_LOCK_OFF',
            title: 'App Lock turned OFF',
            details: 'Removed App Lock PIN and biometric lock.',
            previousValue: 'ON',
            newValue: 'OFF',
            source: 'Security Settings',
        });
    }
};

// Checks if the user has enabled the lock
export const isAppLockEnabled = async (): Promise<boolean> => {
    try {
        const raw = await SecureStore.getItemAsync(PIN_KEY);
        return parseStoredPin(raw) !== null;
    } catch (e) {
        console.warn("Error checking app lock status:", e);
        return false;
    }
};

export const getPinLockoutStatus = async (): Promise<PinLockoutStatus> => {
    const state = await readAttemptState();
    const remainingMs = Math.max(0, state.lockedUntil - Date.now());
    return {
        locked: remainingMs > 0,
        remainingSeconds: Math.ceil(remainingMs / 1000),
        failedAttempts: state.failedAttempts,
        attemptsRemainingBeforeLock: Math.max(0, MAX_ATTEMPTS_BEFORE_LOCKOUT - state.failedAttempts),
    };
};

// Validates entered PIN against salted PBKDF2 hash with persistent brute-force cooldown.
// Legacy plaintext PINs are seamlessly upgraded to hashed storage on match.
export const verifyPinDetailed = async (enteredPin: string): Promise<PinVerificationResult> => {
    try {
        const attemptState = await readAttemptState();
        const remainingMs = attemptState.lockedUntil - Date.now();
        if (remainingMs > 0) {
            return {
                valid: false,
                locked: true,
                remainingSeconds: Math.ceil(remainingMs / 1000),
                attemptsRemainingBeforeLock: 0,
            };
        }

        const raw = await SecureStore.getItemAsync(PIN_KEY);
        const parsed = parseStoredPin(raw);
        if (!parsed) {
            return {
                valid: false,
                locked: false,
                remainingSeconds: 0,
                attemptsRemainingBeforeLock: MAX_ATTEMPTS_BEFORE_LOCKOUT,
            };
        }

        let isValid = false;
        if (parsed.type === 'v2') {
            const candidateHash = await hashPinWithSalt(enteredPin, parsed.record.salt, parsed.record.cost);
            isValid = constantTimeEqual(candidateHash, parsed.record.hash);
        } else {
            isValid = constantTimeEqual(parsed.pin, enteredPin);
            if (isValid) {
                try {
                    const upgradedPayload = await createHashedPinPayload(enteredPin);
                    await SecureStore.setItemAsync(PIN_KEY, upgradedPayload);
                } catch {
                    // Non-fatal if upgrade write fails transiently
                }
            }
        }

        if (isValid) {
            await clearAttemptState();
            return {
                valid: true,
                locked: false,
                remainingSeconds: 0,
                attemptsRemainingBeforeLock: MAX_ATTEMPTS_BEFORE_LOCKOUT,
            };
        }

        const lockout = await recordFailedAttempt(attemptState);
        return {
            valid: false,
            locked: lockout.locked,
            remainingSeconds: lockout.remainingSeconds,
            attemptsRemainingBeforeLock: lockout.attemptsRemainingBeforeLock,
        };
    } catch (e) {
        console.warn("Error verifying PIN:", e);
        return {
            valid: false,
            locked: false,
            remainingSeconds: 0,
            attemptsRemainingBeforeLock: MAX_ATTEMPTS_BEFORE_LOCKOUT,
        };
    }
};

// Validates the entered PIN against SecureStore (backwards-compatible wrapper)
export const verifyPin = async (enteredPin: string): Promise<boolean> => {
    const result = await verifyPinDetailed(enteredPin);
    return result.valid;
};

export const hasBiometricsEnrolled = async (): Promise<boolean> => {
    try {
        const hasHardware = await LocalAuthentication.hasHardwareAsync();
        const isEnrolled = await LocalAuthentication.isEnrolledAsync();
        return hasHardware && isEnrolled;
    } catch {
        return false;
    }
};

export const getSupportedBiometricTypes = async (): Promise<LocalAuthentication.AuthenticationType[]> => {
    try {
        return await LocalAuthentication.supportedAuthenticationTypesAsync();
    } catch {
        return [];
    }
};

export const triggerBiometricAuth = async (): Promise<boolean> => {
    try {
        const enrolled = await hasBiometricsEnrolled();
        if (!enrolled) return false;

        const result = await LocalAuthentication.authenticateAsync({
            promptMessage: 'Unlock CleverCash',
            cancelLabel: 'Use PIN',
            fallbackLabel: 'Use PIN',
            disableDeviceFallback: true,
        });

        if (result.success) {
            await clearAttemptState();
        }
        return result.success;
    } catch (e) {
        console.warn("Biometric authentication error:", e);
        return false;
    }
};