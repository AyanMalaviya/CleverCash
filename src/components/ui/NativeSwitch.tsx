import React from 'react';
import { Host, Switch } from '@expo/ui';
import { useAppTheme } from '../../context/ThemeContext';

export interface NativeSwitchProps {
    value: boolean;
    onValueChange: (value: boolean) => void;
    disabled?: boolean;
    color?: string;
    testID?: string;
    label?: string;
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
}: NativeSwitchProps) {
    const { colors, isDark } = useAppTheme();

    return (
        <Host
            matchContents
            colorScheme={isDark ? 'dark' : 'light'}
            seedColor={color || colors.primary}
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
