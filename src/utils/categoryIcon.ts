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

