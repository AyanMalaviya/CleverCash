// src/components/CategoryIcon.tsx
import React from 'react';
import { Image, ImageStyle, StyleProp, ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { isCustomIcon, getCategoryIconUri } from '../utils/categoryIcon';

interface CategoryIconProps {
    icon?: string | null;
    size?: number;
    color?: string;
    fallback?: string;
    style?: StyleProp<ImageStyle | ViewStyle>;
}

export default function CategoryIcon({
    icon,
    size = 20,
    color = '#fff',
    fallback = 'folder',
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

    return (
        <MaterialCommunityIcons
            name={((icon && !isCustomIcon(icon) ? icon : fallback) || 'folder') as any}
            size={size}
            color={color}
            style={style as StyleProp<ViewStyle>}
        />
    );
}

export { CategoryIcon };
