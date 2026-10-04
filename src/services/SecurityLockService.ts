// src/services/SecurityLockService.ts
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';

const PIN_KEY = 'CLEVERCASH_APP_LOCK_PIN';

// --- NEW: PRIVACY SCREEN MODE ---
// Hides the screen in Android Recent Apps & prevents screenshots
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

// Initializes privacy mode on app startup if lock is enabled
export const initializeSecuritySettings = async (): Promise<void> => {
    const isLocked = await isAppLockEnabled();
    if (isLocked) {
        await enablePrivacyMode();
    }
};

// --- EXISTING LOCK LOGIC (Upgraded with Privacy Mode) ---

// Saves the 6-digit PIN securely and blacks out recent apps screen
export const enableAppLock = async (pin: string): Promise<void> => {
    await SecureStore.setItemAsync(PIN_KEY, pin);
    await enablePrivacyMode();
};

// Removes the PIN and makes the app visible in recent apps again
export const disableAppLock = async (): Promise<void> => {
    await SecureStore.deleteItemAsync(PIN_KEY);
    await disablePrivacyMode();
};

// Checks if the user has enabled the lock
export const isAppLockEnabled = async (): Promise<boolean> => {
    const pin = await SecureStore.getItemAsync(PIN_KEY);
    return pin !== null;
};

// Validates the entered PIN against the Secure Store
export const verifyPin = async (enteredPin: string): Promise<boolean> => {
    const savedPin = await SecureStore.getItemAsync(PIN_KEY);
    return savedPin === enteredPin;
};

export const triggerBiometricAuth = async (): Promise<boolean> => {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();

    if (!hasHardware || !isEnrolled) return false;

    const result = await LocalAuthentication.authenticateAsync({
        promptMessage: 'Unlock CleverCash',
        fallbackLabel: 'Use PIN',
        disableDeviceFallback: true,
    });

    return result.success;
};