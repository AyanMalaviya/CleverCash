// src/components/CategoryIcon.tsx
import React from 'react';
import { Image, ImageStyle, StyleProp, TextStyle, ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { isCustomIcon, getCategoryIconUri } from '../utils/categoryIcon';

interface CategoryIconProps {
    icon?: string | null;
    size?: number;
    color?: string;
    fallback?: string;
    style?: StyleProp<ImageStyle | ViewStyle | TextStyle>;
}

// Maps category names or legacy emoji characters to valid MaterialCommunityIcons glyph names
const CATEGORY_NAME_TO_ICON: Record<string, string> = {
    // Standard expense & income category labels
    'food & dining': 'silverware-fork-knife',
    'dining': 'silverware-fork-knife',
    'food': 'silverware-fork-knife',
    'groceries': 'cart-outline',
    'grocery': 'cart-outline',
    'transport': 'train-car',
    'travel': 'airplane',
    'utilities': 'lightning-bolt',
    'bills': 'lightning-bolt',
    'shopping': 'shopping-outline',
    'entertainment': 'movie-open-outline',
    'movies': 'movie-open-outline',
    'home & rent': 'home-outline',
    'rent': 'home-outline',
    'housing': 'home-outline',
    'health & medical': 'medical-bag',
    'medical': 'medical-bag',
    'health': 'medical-bag',
    'gifts & donations': 'gift-outline',
    'gifts': 'gift-outline',
    'personal care': 'spa',
    'education': 'school',
    'fitness & wellness': 'dumbbell',
    'fitness': 'dumbbell',
    'investments': 'trending-up',
    'investment': 'trending-up',
    'settlement': 'handshake-outline',
    'miscellaneous': 'dots-horizontal-circle-outline',
    'general': 'dots-horizontal-circle-outline',
    'other': 'dots-horizontal-circle-outline',
    'salary': 'cash-multiple',
    'freelance': 'laptop',
    'bonus': 'trophy',
    'refund': 'cash-refund',

    // Legacy emoji characters
    '🍔': 'silverware-fork-knife',
    '🍕': 'silverware-fork-knife',
    '🛒': 'cart-outline',
    '🚗': 'car',
    '🚕': 'taxi',
    '✈️': 'airplane',
    '⚡': 'lightning-bolt',
    '📱': 'cellphone',
    '🎬': 'movie-open-outline',
    '🏠': 'home-outline',
    '💊': 'medical-bag',
    '🎁': 'gift-outline',
    '💰': 'cash-multiple',
    '🤝': 'handshake-outline',
};

export const CategoryIcon = React.memo(function CategoryIcon({
    icon,
    size = 20,
    color = '#fff',
    fallback = 'tag-outline',
    style,
}: CategoryIconProps) {
    if (isCustomIcon(icon)) {
        const uri = getCategoryIconUri(icon);
        if (uri) {
            return (
                <Image
                    source={{ uri }}
                    style={[
                        {
                            width: size,
                            height: size,
                            borderRadius: Math.round(size * 0.25),
                        },
                        style as StyleProp<ImageStyle>,
                    ]}
                    resizeMode="cover"
                />
            );
        }
    }

    let resolvedName = (icon || fallback || 'tag-outline').trim();
    const lowerName = resolvedName.toLowerCase();

    // Check if the string is a category name or emoji
    if (CATEGORY_NAME_TO_ICON[lowerName]) {
        resolvedName = CATEGORY_NAME_TO_ICON[lowerName];
    } else if (CATEGORY_NAME_TO_ICON[resolvedName]) {
        resolvedName = CATEGORY_NAME_TO_ICON[resolvedName];
    }

    // Ensure resolvedName is a valid MaterialCommunityIcons glyph name to avoid vector-icons warnings
    const glyphMap = (MaterialCommunityIcons as { glyphMap?: Record<string, unknown> })?.glyphMap;
    const validFallback = !glyphMap || (fallback && fallback in glyphMap) ? fallback : 'tag-outline';
    if (!resolvedName || (glyphMap && !(resolvedName in glyphMap))) {
        resolvedName = validFallback;
    }

    return (
        <MaterialCommunityIcons
            name={resolvedName as any}
            size={size}
            color={color}
            style={style as StyleProp<TextStyle>}
        />
    );
});

export default CategoryIcon;
