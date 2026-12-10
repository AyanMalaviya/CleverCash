import React from 'react';
import { Host, RadioButton } from '@expo/ui/jetpack-compose';
import { testID as testIDModifier } from '@expo/ui/jetpack-compose/modifiers';
import { useAppTheme } from '../../context/ThemeContext';

export interface NativeRadioProps {
    selected: boolean;
    onPress: () => void;
    color?: string;
    enabled?: boolean;
    testID?: string;
}

/**
 * Native Material 3 RadioButton backed by @expo/ui/jetpack-compose.
 */
export function NativeRadio({
    selected,
    onPress,
    color,
    enabled = true,
    testID,
}: NativeRadioProps) {
    const { colors, isDark } = useAppTheme();
    const activeColor = color || colors.primary;

    return (
        <Host
            matchContents
            colorScheme={isDark ? 'dark' : 'light'}
            seedColor={activeColor}
        >
            <RadioButton
                selected={selected}
                onClick={onPress}
                enabled={enabled}
                colors={{
                    selectedColor: activeColor,
                    unselectedColor: colors.textSecondary,
                }}
                modifiers={testID ? [testIDModifier(testID)] : undefined}
            />
        </Host>
    );
}
