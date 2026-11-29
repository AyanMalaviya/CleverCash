import Aes from 'react-native-aes-crypto';
import { constantTimeEqual, decryptBackup, encryptBackup } from '../../src/database/security';

describe('backup encryption & MAC integrity (v3 + legacy v2 fallback)', () => {
    it('compares strings via constantTimeEqual reliably', () => {
        expect(constantTimeEqual('a1b2c3', 'A1B2C3')).toBe(true);
        expect(constantTimeEqual('a1b2c3', 'a1b2c4')).toBe(false);
        expect(constantTimeEqual('abc', 'abcd')).toBe(false);
    });

    it('encrypts v3 backups with unique per-backup salt + IV and authenticates via HMAC', async () => {
        const payload = Buffer.from(JSON.stringify({ accounts: [{ id: 1, balance: 2500 }] })).toString('base64');
        const password = 'StrongFintechPassword!2026';

        const enc1 = await encryptBackup(payload, password);
        const enc2 = await encryptBackup(payload, password);

        const env1 = JSON.parse(enc1);
        const env2 = JSON.parse(enc2);

        expect(env1.v).toBe(3);
        expect(env1.kdf).toBe('pbkdf2-sha256');
        expect(env1.cost).toBe(100_000);
        expect(env1.salt).not.toBe(env2.salt);
        expect(env1.iv).not.toBe(env2.iv);
        expect(env1.cipher).not.toBe(env2.cipher);
        expect(env1.mac).toHaveLength(64);

        const decrypted = await decryptBackup(enc1, password);
        expect(decrypted).toBe(payload);
    });

    it('rejects wrong password or tampered ciphertext / metadata before decrypting', async () => {
        const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        try {
            const payload = 'SGVsbG8gQ2xldmVyQ2FzaA==';
            const encrypted = await encryptBackup(payload, 'correct-password');

            await expect(decryptBackup(encrypted, 'wrong-password')).rejects.toThrow(/integrity check failed/i);

            const tampered = JSON.parse(encrypted);
            const flippedChar = tampered.cipher[0] === 'A' ? 'B' : 'A';
            tampered.cipher = flippedChar + tampered.cipher.slice(1);
            await expect(decryptBackup(JSON.stringify(tampered), 'correct-password')).rejects.toThrow(
                /integrity check failed/i
            );
        } finally {
            errSpy.mockRestore();
        }
    });

    it('continues decrypting legacy v2 { iv, cipher } backups cleanly', async () => {
        const payload = 'bGVnYWN5LWJhY2t1cC1kYXRh';
        const password = 'LegacyPassword123';
        const legacyKey = await Aes.pbkdf2(password, 'FinanceApp_Secure_Salt_2026', 5000, 256, 'sha256');
        const iv = await Aes.randomKey(16);
        const cipher = await Aes.encrypt(payload, legacyKey, iv, 'aes-256-cbc');
        const legacyJson = JSON.stringify({ iv, cipher });

        const restored = await decryptBackup(legacyJson, password);
        expect(restored).toBe(payload);
    });
});
