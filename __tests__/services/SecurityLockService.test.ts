import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import {
    disableAppLock,
    enableAppLock,
    getPinLockoutStatus,
    isAppLockEnabled,
    triggerBiometricAuth,
    verifyPin,
    verifyPinDetailed,
} from '../../src/services/SecurityLockService';

const mockSecureStore = SecureStore as unknown as {
    __clearMockStore: () => void;
    getItemAsync: jest.Mock;
    setItemAsync: jest.Mock;
};

describe('SecurityLockService PIN hashing & brute-force lockout', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockSecureStore.__clearMockStore();
        jest.restoreAllMocks();
    });

    it('hashes PIN with per-user salt instead of storing plaintext', async () => {
        await enableAppLock('482910');
        expect(await isAppLockEnabled()).toBe(true);

        const storedRaw = await SecureStore.getItemAsync('CLEVERCASH_APP_LOCK_PIN');
        expect(storedRaw).toBeTruthy();
        expect(storedRaw).not.toContain('482910');

        const parsed = JSON.parse(storedRaw!);
        expect(parsed.v).toBe(2);
        expect(parsed.kdf).toBe('pbkdf2-sha256');
        expect(parsed.cost).toBe(50_000);
        expect(parsed.hash).toHaveLength(64);

        expect(await verifyPin('482910')).toBe(true);
        expect(await verifyPin('000000')).toBe(false);

        await disableAppLock();
        expect(await isAppLockEnabled()).toBe(false);
    });

    it('seamlessly migrates legacy plaintext PINs to hashed v2 on first valid unlock', async () => {
        await SecureStore.setItemAsync('CLEVERCASH_APP_LOCK_PIN', '135790');
        expect(await isAppLockEnabled()).toBe(true);

        const badAttempt = await verifyPinDetailed('111111');
        expect(badAttempt.valid).toBe(false);

        const goodAttempt = await verifyPinDetailed('135790');
        expect(goodAttempt.valid).toBe(true);

        const upgraded = await SecureStore.getItemAsync('CLEVERCASH_APP_LOCK_PIN');
        expect(upgraded?.startsWith('{')).toBe(true);
        expect(JSON.parse(upgraded!).v).toBe(2);
    });

    it('enforces progressive cooldown after 5 wrong attempts and clears on valid unlock or biometrics', async () => {
        let fakeNow = 1_700_000_000_000;
        jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);

        await enableAppLock('987654');

        for (let i = 1; i <= 4; i++) {
            const res = await verifyPinDetailed('000000');
            expect(res.valid).toBe(false);
            expect(res.locked).toBe(false);
            expect(res.attemptsRemainingBeforeLock).toBe(5 - i);
        }

        // 5th failure locks out for 30s
        const fifth = await verifyPinDetailed('000000');
        expect(fifth.locked).toBe(true);
        expect(fifth.remainingSeconds).toBe(30);

        // Even the correct PIN is rejected while locked
        const duringLock = await verifyPinDetailed('987654');
        expect(duringLock.valid).toBe(false);
        expect(duringLock.locked).toBe(true);

        // Advance time 31 seconds -> lock expires, valid PIN succeeds and clears counter
        fakeNow += 31_000;
        const unlocked = await verifyPinDetailed('987654');
        expect(unlocked.valid).toBe(true);
        expect(unlocked.locked).toBe(false);

        const status = await getPinLockoutStatus();
        expect(status.failedAttempts).toBe(0);
        expect(status.locked).toBe(false);

        // Biometric unlock also clears lockout state
        for (let i = 0; i < 5; i++) {
            await verifyPinDetailed('000000');
        }
        expect((await getPinLockoutStatus()).locked).toBe(true);

        (LocalAuthentication.hasHardwareAsync as jest.Mock).mockResolvedValueOnce(true);
        (LocalAuthentication.isEnrolledAsync as jest.Mock).mockResolvedValueOnce(true);
        (LocalAuthentication.authenticateAsync as jest.Mock).mockResolvedValueOnce({ success: true });

        expect(await triggerBiometricAuth()).toBe(true);
        expect((await getPinLockoutStatus()).locked).toBe(false);
    });
});
