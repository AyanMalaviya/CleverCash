import React from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import {
    Host,
    SegmentedButton,
    SingleChoiceSegmentedButtonRow,
    Text as ComposeText,
} from '@expo/ui/jetpack-compose';
import { fillMaxWidth, testID as testIDModifier } from '@expo/ui/jetpack-compose/modifiers';
import { useAppTheme } from '../../context/ThemeContext';

export interface NativeSegmentedOption<T extends string> {
    value: T;
    label: string;
    disabled?: boolean;
    activeContainerColor?: string;
    activeContentColor?: string;
    testID?: string;
}

export interface NativeSegmentedControlProps<T extends string> {
    value: T;
    onValueChange: (value: T) => void;
    options: NativeSegmentedOption<T>[];
    style?: StyleProp<ViewStyle>;
}

/**
 * Native Material 3 SingleChoiceSegmentedButtonRow backed by @expo/ui/jetpack-compose.
 */
export function NativeSegmentedControl<T extends string>({
    value,
    onValueChange,
    options,
    style,
}: NativeSegmentedControlProps<T>) {
    const { colors, isDark } = useAppTheme();

    return (
        <Host
            matchContents={{ vertical: true }}
            colorScheme={isDark ? 'dark' : 'light'}
            seedColor={colors.primary}
            style={[{ width: '100%' }, style]}
        >
            <SingleChoiceSegmentedButtonRow modifiers={[fillMaxWidth()]}>
                {options.map((opt) => {
                    const isSelected = value === opt.value;
                    return (
                        <SegmentedButton
                            key={opt.value}
                            selected={isSelected}
                            enabled={!opt.disabled}
                            onClick={() => onValueChange(opt.value)}
                            colors={{
                                activeContainerColor:
                                    opt.activeContainerColor ??
                                    (isDark ? 'rgba(99, 102, 241, 0.25)' : colors.primaryLight),
                                activeContentColor: opt.activeContentColor ?? colors.primary,
                                activeBorderColor: opt.activeContainerColor ?? colors.primary,
                                inactiveContainerColor: colors.surfaceVariant,
                                inactiveContentColor: colors.text,
                                inactiveBorderColor: colors.border,
                            }}
                            modifiers={opt.testID ? [testIDModifier(opt.testID)] : undefined}
                        >
                            <SegmentedButton.Label>
                                <ComposeText
                                    style={{
                                        fontSize: 12,
                                        fontWeight: isSelected ? '700' : '500',
                                    }}
                                    maxLines={1}
                                >
                                    {opt.label}
                                </ComposeText>
                            </SegmentedButton.Label>
                        </SegmentedButton>
                    );
                })}
            </SingleChoiceSegmentedButtonRow>
        </Host>
    );
}
