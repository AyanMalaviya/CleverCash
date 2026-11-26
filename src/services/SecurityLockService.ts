// src/services/SecurityLockService.ts
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import * as ScreenCapture from 'expo-screen-capture';
import { logActivity } from './ActivityLogService';

const PIN_KEY = 'CLEVERCASH_APP_LOCK_PIN';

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

// Initializes privacy mode on app startup based on lock status
export const initializeSecuritySettings = async (): Promise<void> => {
    const isLocked = await isAppLockEnabled();
    if (isLocked) {
        await enablePrivacyMode();
    } else {
        await disablePrivacyMode();
    }
};

// Saves the 6-digit PIN securely and enables privacy mode (blocks screenshots)
export const enableAppLock = async (pin: string): Promise<void> => {
    const wasEnabled = await isAppLockEnabled();
    await SecureStore.setItemAsync(PIN_KEY, pin);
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

// Removes the PIN and disables privacy mode (allows screenshots)
export const disableAppLock = async (): Promise<void> => {
    const wasEnabled = await isAppLockEnabled();
    try {
        await SecureStore.deleteItemAsync(PIN_KEY);
    } catch (e) {
        console.warn("Failed to delete PIN from SecureStore:", e);
    }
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
        const pin = await SecureStore.getItemAsync(PIN_KEY);
        return pin !== null && pin.trim().length > 0;
    } catch (e) {
        console.warn("Error checking app lock status:", e);
        return false;
    }
};

// Validates the entered PIN against the Secure Store
export const verifyPin = async (enteredPin: string): Promise<boolean> => {
    try {
        const savedPin = await SecureStore.getItemAsync(PIN_KEY);
        return savedPin === enteredPin;
    } catch (e) {
        console.warn("Error verifying PIN:", e);
        return false;
    }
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

        return result.success;
    } catch (e) {
        console.warn("Biometric authentication error:", e);
        return false;
    }
};