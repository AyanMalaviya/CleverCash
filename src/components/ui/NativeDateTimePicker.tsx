import React from 'react';
import ExpoDateTimePicker, { type DateTimePickerProps } from '@expo/ui/community/datetime-picker';
import { useAppTheme } from '../../context/ThemeContext';

/**
 * Theme-aware native Material 3 Date/Time picker powered by @expo/ui (Jetpack Compose on Android).
 * Ensures onDismiss always fires when a user cancels an Android picker dialog.
 */
export function NativeDateTimePicker({
    accentColor,
    onValueChange,
    onChange,
    onDismiss,
    ...rest
}: DateTimePickerProps) {
    const { colors } = useAppTheme();

    const handleDismiss = () => {
        onDismiss?.();
        if (!onDismiss && onChange) {
            onChange(
                {
                    type: 'dismissed',
                    nativeEvent: {
                        timestamp: rest.value.getTime(),
                        utcOffset: -rest.value.getTimezoneOffset(),
                    },
                },
                undefined
            );
        }
    };

    return (
        <ExpoDateTimePicker
            {...rest}
            accentColor={accentColor ?? colors.primary}
            onValueChange={onValueChange}
            onChange={onChange}
            onDismiss={handleDismiss}
        />
    );
}
