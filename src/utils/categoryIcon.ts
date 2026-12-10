// src/utils/categoryIcon.ts
import { documentDirectory, makeDirectoryAsync, copyAsync, getInfoAsync } from 'expo-file-system/legacy';

/**
 * Checks if the icon string represents a custom image (1:1 ratio asset)
 * rather than a built-in MaterialCommunityIcons glyph name.
 */
export const isCustomIcon = (icon?: string | null): boolean => {
    if (!icon || typeof icon !== 'string') return false;
    return (
        icon.startsWith('custom:') ||
        icon.startsWith('file://') ||
        icon.startsWith('content://') ||
        icon.startsWith('data:') ||
        icon.startsWith('http://') ||
        icon.startsWith('https://') ||
        icon.includes('category_icons/') ||
        icon.endsWith('.png') ||
        icon.endsWith('.jpg') ||
        icon.endsWith('.jpeg') ||
        icon.endsWith('.webp')
    );
};

/**
 * Resolves the absolute file/web URI for a custom category icon.
 * Ensures compatibility across app updates and restored devices where the documentDirectory
 * UUID path might change.
 */
export const getCategoryIconUri = (icon?: string | null): string | null => {
    if (!icon || !isCustomIcon(icon)) return null;

    if (icon.startsWith('custom:')) {
        const fileName = icon.replace('custom:', '');
        return `${documentDirectory}category_icons/${fileName}`;
    }

    if (icon.includes('category_icons/')) {
        const parts = icon.split('category_icons/');
        const fileName = parts[parts.length - 1];
        return `${documentDirectory}category_icons/${fileName}`;
    }

    return icon;
};

/**
 * Copies a newly selected 1:1 image from the image picker into the app's persistent
 * category_icons directory, returning the relative identifier `custom:<filename>`.
 */
export const saveCustomCategoryIcon = async (sourceUri: string): Promise<string> => {
    const iconsDir = `${documentDirectory}category_icons/`;
    try {
        const dirInfo = await getInfoAsync(iconsDir);
        if (!dirInfo.exists) {
            await makeDirectoryAsync(iconsDir, { intermediates: true });
        }
    } catch {
        // proceed
    }

    const extMatch = sourceUri.match(/\.(png|jpg|jpeg|webp)$/i);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'png';
    const fileName = `cat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`;
    const destinationUri = `${iconsDir}${fileName}`;

    await copyAsync({
        from: sourceUri,
        to: destinationUri,
    });

    return `custom:${fileName}`;
};

/**
 * Strict size limit for custom category icons saved to Firestore documents.
 * 40 KB limit ensures compact documents well below Firestore's 1 MB quota.
 */
export const MAX_FIRESTORE_CUSTOM_ICON_BYTES = 40 * 1024;

/**
 * Resizes and compresses a custom category icon down to a compact base64 JPEG
 * strictly for storage in Firestore.
 */
export const compressCategoryIconForFirestore = async (uri: string): Promise<string> => {
    if (!uri) return '';

    // If it's already a compressed data URI under the limit, return as is
    if (uri.startsWith('data:') && uri.length <= MAX_FIRESTORE_CUSTOM_ICON_BYTES) {
        return uri;
    }

    // Resolve local custom:<file> path if needed
    const resolvedUri = getCategoryIconUri(uri) || uri;

    let ImageManipulator: typeof import('expo-image-manipulator') | null = null;
    try {
        ImageManipulator = await import('expo-image-manipulator');
    } catch {
        console.warn('[categoryIcon] expo-image-manipulator not linked.');
    }

    if (!ImageManipulator || !ImageManipulator.manipulateAsync) {
        return resolvedUri;
    }

    try {
        // Pass 1: Resize to 128x128 square icon, 0.7 JPEG
        const result = await ImageManipulator.manipulateAsync(
            resolvedUri,
            [{ resize: { width: 128, height: 128 } }],
            { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG, base64: true }
        );

        let base64 = result.base64 || '';

        // Pass 2: If base64 length exceeds MAX_FIRESTORE_CUSTOM_ICON_BYTES (40 KB), compress to 80x80 @ 0.5
        if (base64.length > MAX_FIRESTORE_CUSTOM_ICON_BYTES) {
            const secondPass = await ImageManipulator.manipulateAsync(
                result.uri,
                [{ resize: { width: 80, height: 80 } }],
                { compress: 0.5, format: ImageManipulator.SaveFormat.JPEG, base64: true }
            );
            if (secondPass.base64) {
                base64 = secondPass.base64;
            }
        }

        if (!base64) return resolvedUri;
        return `data:image/jpeg;base64,${base64}`;
    } catch (e) {
        console.warn('Failed to compress category icon for Firestore:', e);
        return resolvedUri;
    }
};


