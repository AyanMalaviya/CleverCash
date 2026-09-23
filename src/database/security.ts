// src/database/security.ts
import Aes from 'react-native-aes-crypto';

const SALT = 'FinanceApp_Secure_Salt_2026'; // Static salt for PBKDF2 key derivation
const COST = 5000;
const LENGTH = 256;

/**
 * Derives a secure 256-bit encryption key from a user-provided password
 */
const generateKey = async (password: string): Promise<string> => {
    return await Aes.pbkdf2(password, SALT, COST, LENGTH, 'sha256');
};

/**
 * Encrypts raw Base64 data using AES-256-CBC
 */
export const encryptBackup = async (base64Data: string, password: string): Promise<string> => {
    try {
        const key = await generateKey(password);
        const iv = await Aes.randomKey(16); // Generate a random 16-byte IV
        
        // Encrypt the data
        const cipher = await Aes.encrypt(base64Data, key, iv, 'aes-256-cbc');
        
        // Return the combined IV + Ciphertext so it can be decrypted later
        return JSON.stringify({ iv, cipher });
    } catch (e) {
        console.error("Encryption failed:", e);
        throw new Error('Encryption failed');
    }
};

/**
 * Decrypts an encrypted backup string back into raw Base64 data
 */
export const decryptBackup = async (encryptedJsonString: string, password: string): Promise<string> => {
    try {
        const { iv, cipher } = JSON.parse(encryptedJsonString);
        const key = await generateKey(password);
        
        // Decrypt the data using the extracted IV
        const decryptedData = await Aes.decrypt(cipher, key, iv, 'aes-256-cbc');
        return decryptedData;
    } catch (e) {
        console.error("Decryption failed:", e);
        throw new Error('Decryption failed. Incorrect password or corrupted file.');
    }
};