// src/services/SecurityLockService.ts
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';

const PIN_KEY = 'CLEVERCASH_APP_LOCK_PIN';

// Saves the 6-digit PIN securely
export const enableAppLock = async (pin: string): Promise<void> => {
    await SecureStore.setItemAsync(PIN_KEY, pin);
};

// Removes the PIN to disable the lock
export const disableAppLock = async (): Promise<void> => {
    await SecureStore.deleteItemAsync(PIN_KEY);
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

// Triggers native Face ID / Fingerprint scanner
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