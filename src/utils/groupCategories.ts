// src/utils/groupCategories.ts
import { MaterialCommunityIcons } from '@expo/vector-icons';

export interface GroupCategoryDef {
    name: string;
    icon: keyof typeof MaterialCommunityIcons.glyphMap;
    color: string;
}

export const GROUP_CATEGORIES: GroupCategoryDef[] = [
    { name: 'Food & Dining', icon: 'silverware-fork-knife', color: '#ff5722' },
    { name: 'Groceries', icon: 'cart-outline', color: '#ff9800' },
    { name: 'Transport', icon: 'train-car', color: '#2196f3' },
    { name: 'Utilities', icon: 'lightning-bolt', color: '#9c27b0' },
    { name: 'Shopping', icon: 'shopping-outline', color: '#e91e63' },
    { name: 'Entertainment', icon: 'movie-open-outline', color: '#673ab7' },
    { name: 'Home & Rent', icon: 'home-outline', color: '#6366f1' },
    { name: 'Health & Medical', icon: 'medical-bag', color: '#d32f2f' },
    { name: 'Gifts & Donations', icon: 'gift-outline', color: '#8b5cf6' },
    { name: 'Personal Care', icon: 'spa', color: '#ec4899' },
    { name: 'Education', icon: 'school', color: '#0284c7' },
    { name: 'Fitness & Wellness', icon: 'dumbbell', color: '#059669' },
    { name: 'Investments', icon: 'trending-up', color: '#037507' },
    { name: 'Settlement', icon: 'handshake-outline', color: '#10b981' },
    { name: 'Miscellaneous', icon: 'dots-horizontal-circle-outline', color: '#9e9e9e' },
];

export const LEGACY_EMOJI_MAP: Record<string, { name: string; icon: keyof typeof MaterialCommunityIcons.glyphMap; color: string }> = {
    '🍔': { name: 'Food & Dining', icon: 'silverware-fork-knife', color: '#ff5722' },
    '🍕': { name: 'Food & Dining', icon: 'silverware-fork-knife', color: '#ff5722' },
    '🛒': { name: 'Groceries', icon: 'cart-outline', color: '#ff9800' },
    '🚗': { name: 'Transport', icon: 'car', color: '#2196f3' },
    '🚕': { name: 'Transport', icon: 'taxi', color: '#2196f3' },
    '✈️': { name: 'Transport', icon: 'airplane', color: '#0284c7' },
    '⚡': { name: 'Utilities', icon: 'lightning-bolt', color: '#9c27b0' },
    '📱': { name: 'Utilities', icon: 'cellphone', color: '#9c27b0' },
    '🎬': { name: 'Entertainment', icon: 'movie-open-outline', color: '#673ab7' },
    '🏠': { name: 'Home & Rent', icon: 'home-outline', color: '#6366f1' },
    '💊': { name: 'Health & Medical', icon: 'medical-bag', color: '#d32f2f' },
    '🎁': { name: 'Gifts & Donations', icon: 'gift-outline', color: '#8b5cf6' },
    '💰': { name: 'Miscellaneous', icon: 'cash-multiple', color: '#059669' },
};

export const getCategoryMeta = (
    catNameOrEmoji: string,
    customIcon?: string | null,
    customColor?: string | null
): { name: string; icon: string; color: string } => {
    if (customIcon) {
        return {
            name: catNameOrEmoji || 'Custom',
            icon: customIcon,
            color: customColor || '#6366f1',
        };
    }
    if (!catNameOrEmoji) return { name: 'Miscellaneous', icon: 'dots-horizontal-circle-outline', color: '#9e9e9e' };
    const found = GROUP_CATEGORIES.find(c => c.name.toLowerCase() === catNameOrEmoji.toLowerCase());
    if (found) return { ...found, color: customColor || found.color };
    if (LEGACY_EMOJI_MAP[catNameOrEmoji]) {
        const legacy = LEGACY_EMOJI_MAP[catNameOrEmoji];
        return { ...legacy, color: customColor || legacy.color };
    }
    return { name: catNameOrEmoji, icon: customIcon || 'tag-outline', color: customColor || '#6366f1' };
};

