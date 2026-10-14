// src/services/ReceiptImageService.ts
import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';
// Safely load expo-image-manipulator with graceful fallback if running on an older native binary
let ImageManipulator: typeof import('expo-image-manipulator') | null = null;
try {
    ImageManipulator = require('expo-image-manipulator');
} catch {
    console.warn('[ReceiptImageService] expo-image-manipulator native module not linked.');
}

/**
 * Compresses an image down to a compact base64 footprint (< 150 KB)
 * suitable for embedding directly inside Firestore documents.
 * Firestore limit is 1 MB; keeping images under 150 KB uses < 15% of the limit.
 */
export async function compressImageForFirestore(uri: string): Promise<string> {
    if (!ImageManipulator || !ImageManipulator.manipulateAsync) {
        Alert.alert(
            'New Build Required ⚠️',
            'Attaching and compressing receipts requires the newly installed native module (expo-image-manipulator).\n\nPlease install the new development or preview APK build (v1.1.1).'
        );
        throw new Error('Native module expo-image-manipulator not linked in currently running build. Rebuild required.');
    }

    try {
        const manipResult = await ImageManipulator.manipulateAsync(
            uri,
            [{ resize: { width: 800 } }],
            { compress: 0.5, format: ImageManipulator.SaveFormat.JPEG, base64: true }
        );

        let base64String = manipResult.base64 || '';
        if (!base64String) {
            throw new Error('Base64 encoding not returned by manipulator');
        }

        // If base64 string is still over 200 KB, run a second compression pass
        if (base64String.length > 200_000) {
            const secondPass = await ImageManipulator.manipulateAsync(
                manipResult.uri,
                [{ resize: { width: 600 } }],
                { compress: 0.35, format: ImageManipulator.SaveFormat.JPEG, base64: true }
            );
            if (secondPass.base64) {
                base64String = secondPass.base64;
            }
        }

        return `data:image/jpeg;base64,${base64String}`;
    } catch (e: any) {
        console.warn('Image compression error:', e);
        throw new Error(e.message || 'Failed to compress image');
    }
}

/**
 * Prompts the user to pick an image from Camera or Gallery,
 * resizes & compresses it, and returns a compressed data URI.
 */
export async function pickAndCompressReceipt(source: 'camera' | 'gallery'): Promise<string | null> {
    try {
        if (source === 'camera') {
            const { status } = await ImagePicker.requestCameraPermissionsAsync();
            if (status !== 'granted') {
                Alert.alert('Permission Denied', 'Camera permission is required to capture receipts and payment proofs.');
                return null;
            }
            const result = await ImagePicker.launchCameraAsync({
                allowsEditing: false,
                quality: 0.8,
            });
            if (result.canceled || !result.assets || result.assets.length === 0) return null;
            return await compressImageForFirestore(result.assets[0].uri);
        } else {
            const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (status !== 'granted') {
                Alert.alert('Permission Denied', 'Photos permission is required to select screenshots and receipts.');
                return null;
            }
            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ['images'],
                allowsEditing: false,
                quality: 0.8,
            });
            if (result.canceled || !result.assets || result.assets.length === 0) return null;
            return await compressImageForFirestore(result.assets[0].uri);
        }
    } catch (err: any) {
        Alert.alert('Image Error', err.message || 'Failed to process receipt image.');
        return null;
    }
}

