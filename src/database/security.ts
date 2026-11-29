// src/database/security.ts
import Aes from 'react-native-aes-crypto';

// Legacy v2 static derivation parameters (read-only fallback for older backups)
const LEGACY_V2_SALT = 'FinanceApp_Secure_Salt_2026';
const LEGACY_V2_COST = 5000;

// Modern v3 authenticated encryption parameters
const BACKUP_VERSION = 3;
const BACKUP_KDF = 'pbkdf2-sha256';
const PBKDF2_COST_V3 = 100_000;
const KEY_BITS = 256;
const SALT_BYTES = 16;
const IV_BYTES = 16;

interface BackupEnvelopeV2 {
    iv: string;
    cipher: string;
}

interface BackupEnvelopeV3 {
    v: 3;
    kdf: typeof BACKUP_KDF;
    cost: number;
    salt: string;
    iv: string;
    cipher: string;
    mac: string;
}

/**
 * Compares two strings in constant time with respect to character differences
 * to avoid timing side-channels on MAC/digest verification.
 */
export const constantTimeEqual = (a: string, b: string): boolean => {
    const normA = a.toLowerCase();
    const normB = b.toLowerCase();
    const maxLen = Math.max(normA.length, normB.length);
    let diff = normA.length ^ normB.length;
    for (let i = 0; i < maxLen; i++) {
        const ca = i < normA.length ? normA.charCodeAt(i) : 0;
        const cb = i < normB.length ? normB.charCodeAt(i) : 0;
        diff |= ca ^ cb;
    }
    return diff === 0;
};

/**
 * Derives independent 256-bit encryption and HMAC subkeys from a single PBKDF2 pass
 * using domain-separated HMAC-SHA256 expansion.
 */
const deriveBackupSubkeys = async (
    password: string,
    salt: string,
    cost: number
): Promise<{ encKey: string; macKey: string }> => {
    const masterKey = await Aes.pbkdf2(password, salt, cost, KEY_BITS, 'sha256');
    const [encKey, macKey] = await Promise.all([
        Aes.hmac256('clevercash:backup:enc:v3', masterKey),
        Aes.hmac256('clevercash:backup:mac:v3', masterKey),
    ]);
    return { encKey, macKey };
};

const computeBackupMacV3 = async (
    macKey: string,
    cost: number,
    salt: string,
    iv: string,
    cipher: string
): Promise<string> => {
    const canonical = `v3:${cost}:${salt}:${iv}:${cipher}`;
    return Aes.hmac256(canonical, macKey);
};

const decryptLegacyV2 = async (envelope: BackupEnvelopeV2, password: string): Promise<string> => {
    const key = await Aes.pbkdf2(password, LEGACY_V2_SALT, LEGACY_V2_COST, KEY_BITS, 'sha256');
    const decryptedData = await Aes.decrypt(envelope.cipher, key, envelope.iv, 'aes-256-cbc');
    if (!decryptedData) {
        throw new Error('Decryption failed. Incorrect password or corrupted file.');
    }
    return decryptedData;
};

/**
 * Encrypts raw Base64 data using AES-256-CBC with per-backup random salt + IV
 * and an Encrypt-then-MAC HMAC-SHA256 integrity tag (v3 format).
 */
export const encryptBackup = async (base64Data: string, password: string): Promise<string> => {
    try {
        const [salt, iv] = await Promise.all([
            Aes.randomKey(SALT_BYTES),
            Aes.randomKey(IV_BYTES),
        ]);
        const { encKey, macKey } = await deriveBackupSubkeys(password, salt, PBKDF2_COST_V3);
        const cipher = await Aes.encrypt(base64Data, encKey, iv, 'aes-256-cbc');
        if (!cipher) {
            throw new Error('Encryption failed');
        }
        const mac = await computeBackupMacV3(macKey, PBKDF2_COST_V3, salt, iv, cipher);

        const envelope: BackupEnvelopeV3 = {
            v: BACKUP_VERSION,
            kdf: BACKUP_KDF,
            cost: PBKDF2_COST_V3,
            salt,
            iv,
            cipher,
            mac,
        };
        return JSON.stringify(envelope);
    } catch (e) {
        console.error("Encryption failed:", e);
        throw new Error('Encryption failed');
    }
};

/**
 * Verifies MAC (when v3) and decrypts a backup envelope back into raw Base64 data.
 * Seamlessly supports legacy v2 `{ iv, cipher }` backups.
 */
export const decryptBackup = async (encryptedJsonString: string, password: string): Promise<string> => {
    let parsed: Partial<BackupEnvelopeV3 & BackupEnvelopeV2>;
    try {
        parsed = JSON.parse(encryptedJsonString);
    } catch (e) {
        console.error("Decryption failed:", e);
        throw new Error('Decryption failed. Incorrect password or corrupted file.');
    }

    if (!parsed || typeof parsed !== 'object' || !parsed.iv || !parsed.cipher) {
        throw new Error('Decryption failed. Incorrect password or corrupted file.');
    }

    // Backwards compatibility for legacy v2 encrypted backups
    if (parsed.v === undefined) {
        try {
            return await decryptLegacyV2({ iv: parsed.iv, cipher: parsed.cipher }, password);
        } catch (e) {
            console.error("Legacy v2 decryption failed:", e);
            throw new Error('Decryption failed. Incorrect password or corrupted file.');
        }
    }

    if (
        parsed.v !== 3 ||
        parsed.kdf !== BACKUP_KDF ||
        typeof parsed.cost !== 'number' ||
        !Number.isInteger(parsed.cost) ||
        parsed.cost < 1000 ||
        parsed.cost > 2_000_000 ||
        typeof parsed.salt !== 'string' ||
        parsed.salt.length < 16 ||
        typeof parsed.mac !== 'string' ||
        parsed.mac.length !== 64
    ) {
        throw new Error('Decryption failed. Unsupported or corrupted backup format.');
    }

    try {
        const { encKey, macKey } = await deriveBackupSubkeys(password, parsed.salt, parsed.cost);
        const expectedMac = await computeBackupMacV3(macKey, parsed.cost, parsed.salt, parsed.iv, parsed.cipher);

        if (!constantTimeEqual(expectedMac, parsed.mac)) {
            throw new Error('Backup integrity check failed. Incorrect password or tampered file.');
        }

        const decryptedData = await Aes.decrypt(parsed.cipher, encKey, parsed.iv, 'aes-256-cbc');
        if (!decryptedData) {
            throw new Error('Decryption failed. Incorrect password or corrupted file.');
        }
        return decryptedData;
    } catch (e) {
        console.error("Decryption failed:", e);
        if (e instanceof Error && e.message.includes('integrity check')) {
            throw e;
        }
        throw new Error('Decryption failed. Incorrect password or corrupted file.');
    }
};