import React from 'react';
import { BottomSheet, RNHostView, type BottomSheetProps } from '@expo/ui';
import { useAppTheme } from '../../context/ThemeContext';

export interface NativeBottomSheetProps extends Omit<BottomSheetProps, 'containerColor' | 'contentColor'> {
    containerColor?: string;
    contentColor?: string;
}

/**
 * Native Material 3 ModalBottomSheet backed by @expo/ui, wrapping React Native children via RNHostView.
 */
export function NativeBottomSheet({
    children,
    containerColor,
    contentColor,
    showDragIndicator = true,
    contentPadding = { top: 4, bottom: 20, left: 20, right: 20 },
    ...rest
}: NativeBottomSheetProps) {
    const { colors } = useAppTheme();

    return (
        <BottomSheet
            {...rest}
            showDragIndicator={showDragIndicator}
            contentPadding={contentPadding}
            containerColor={containerColor ?? colors.surface}
            contentColor={contentColor ?? colors.text}
        >
            <RNHostView matchContents={{ vertical: true }}>{children as React.ReactElement}</RNHostView>
        </BottomSheet>
    );
}
