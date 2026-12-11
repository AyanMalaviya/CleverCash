import React from 'react';
import { StyleSheet } from 'react-native';
import { Host, Switch } from '@expo/ui';
import { useAppTheme } from '../../context/ThemeContext';

export interface NativeSwitchProps {
    value: boolean;
    onValueChange: (value: boolean) => void;
    disabled?: boolean;
    color?: string;
    testID?: string;
    label?: string;
    compact?: boolean;
}

/**
 * Native Material 3 Switch backed by @expo/ui (Jetpack Compose on Android).
 */
export function NativeSwitch({
    value,
    onValueChange,
    disabled = false,
    color,
    testID,
    label,
    compact = false,
}: NativeSwitchProps) {
    const { colors, isDark } = useAppTheme();

    return (
        <Host
            matchContents
            colorScheme={isDark ? 'dark' : 'light'}
            seedColor={color || colors.primary}
            style={compact ? styles.compactHost : undefined}
        >
            <Switch
                value={value}
                onValueChange={onValueChange}
                disabled={disabled}
                label={label}
                testID={testID}
            />
        </Host>
    );
}

const styles = StyleSheet.create({
    compactHost: {
        transform: [{ scale: 0.74 }],
        marginVertical: -6,
        marginRight: -6,
    },
});
