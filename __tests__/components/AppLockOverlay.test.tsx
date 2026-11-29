import React from 'react';
import { AppState } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { PaperProvider } from 'react-native-paper';
import AppLockOverlay from '../../src/components/AppLockOverlay';
import {
    verifyPinDetailed,
    getPinLockoutStatus,
    hasBiometricsEnrolled,
    getSupportedBiometricTypes,
    triggerBiometricAuth,
} from '../../src/services/SecurityLockService';

jest.mock('../../src/services/SecurityLockService', () => ({
    verifyPinDetailed: jest.fn(),
    getPinLockoutStatus: jest.fn(),
    hasBiometricsEnrolled: jest.fn(),
    getSupportedBiometricTypes: jest.fn(),
    triggerBiometricAuth: jest.fn(),
}));

jest.mock('../../src/context/ThemeContext', () => ({
    useAppTheme: () => ({
        isDark: false,
        colors: {
            background: '#ffffff',
            surface: '#ffffff',
            surfaceElevated: '#ffffff',
            surfaceVariant: '#f1f5f9',
            text: '#0f172a',
            textSecondary: '#64748b',
            textMuted: '#94a3b8',
            primary: '#4f46e5',
            error: '#ef4444',
            border: '#e2e8f0',
        },
    }),
}));

jest.mock('../../src/context/LanguageContext', () => ({
    useLanguage: () => ({
        t: (key: string) => {
            const map: Record<string, string> = {
                'security.lockedTitle': 'CleverCash Locked',
                'security.enterPin': 'Enter your 6-digit PIN',
                'security.incorrectPin': 'Incorrect PIN. Please try again.',
                'security.useBiometrics': 'Use Biometrics',
                'security.tapToEnterPin': 'Tap to enter PIN',
            };
            return map[key] || key;
        },
    }),
}));

const renderOverlay = async (onUnlock = jest.fn()) => {
    await render(
        <PaperProvider>
            <AppLockOverlay onUnlock={onUnlock} />
        </PaperProvider>
    );
    return onUnlock;
};

describe('<AppLockOverlay /> RNTL behavioral tests', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        (getPinLockoutStatus as jest.Mock).mockResolvedValue({
            locked: false,
            remainingSeconds: 0,
            failedAttempts: 0,
            attemptsRemainingBeforeLock: 5,
        });
        (hasBiometricsEnrolled as jest.Mock).mockResolvedValue(true);
        (getSupportedBiometricTypes as jest.Mock).mockResolvedValue([]);
    });

    it('unlocks immediately when 6 valid PIN digits are entered', async () => {
        (verifyPinDetailed as jest.Mock).mockResolvedValueOnce({
            valid: true,
            locked: false,
            remainingSeconds: 0,
            attemptsRemainingBeforeLock: 5,
        });

        const onUnlock = await renderOverlay();
        const input = screen.getByTestId('pin-input');

        await fireEvent.changeText(input, '123456');

        await waitFor(() => {
            expect(verifyPinDetailed).toHaveBeenCalledWith('123456');
            expect(onUnlock).toHaveBeenCalledTimes(1);
        });
    });

    it('shows incorrect PIN message on wrong 6-digit input', async () => {
        (verifyPinDetailed as jest.Mock).mockResolvedValueOnce({
            valid: false,
            locked: false,
            remainingSeconds: 0,
            attemptsRemainingBeforeLock: 4,
        });

        const onUnlock = await renderOverlay();
        const input = screen.getByTestId('pin-input');

        await fireEvent.changeText(input, '000000');

        expect(await screen.findByText('Incorrect PIN. Please try again.')).toBeOnTheScreen();
        expect(onUnlock).not.toHaveBeenCalled();
    });

    it('displays persistent lockout countdown and blocks further PIN checks while locked', async () => {
        (getPinLockoutStatus as jest.Mock).mockResolvedValueOnce({
            locked: true,
            remainingSeconds: 25,
            failedAttempts: 5,
            attemptsRemainingBeforeLock: 0,
        });

        await renderOverlay();

        expect(await screen.findByText('Too many attempts. Try again in 25s.')).toBeOnTheScreen();

        await fireEvent.changeText(screen.getByTestId('pin-input'), '123456');
        expect(verifyPinDetailed).not.toHaveBeenCalled();
    });

    it('unlocks when user taps Use Biometrics and authentication succeeds', async () => {
        const originalState = AppState.currentState;
        Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true, writable: true });
        (triggerBiometricAuth as jest.Mock).mockResolvedValueOnce(true);

        try {
            const onUnlock = await renderOverlay();
            await waitFor(() => {
                expect(hasBiometricsEnrolled).toHaveBeenCalled();
            });
            const bioBtn = await screen.findByTestId('biometric-button');

            await fireEvent.press(bioBtn);

            await waitFor(() => {
                expect(triggerBiometricAuth).toHaveBeenCalled();
                expect(onUnlock).toHaveBeenCalled();
            });
        } finally {
            Object.defineProperty(AppState, 'currentState', { value: originalState, configurable: true, writable: true });
        }
    });
});
