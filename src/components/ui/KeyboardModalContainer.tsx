import React from 'react';
import { StyleProp, ViewStyle } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

export interface KeyboardModalContainerProps {
    children: React.ReactNode;
    /** Whether the host modal is currently visible; controls keyboard-controller avoidance. */
    active?: boolean;
    /** Extra vertical offset applied above the keyboard when visible. */
    extraBottomPadding?: number;
    style?: StyleProp<ViewStyle>;
    testID?: string;
}

/**
 * Industry-standard UI-thread keyboard avoidance wrapper for React Native <Modal>s
 * (bottom sheets and centered dialogs) backed by react-native-keyboard-controller
 * and Reanimated worklets, with full Android Edge-to-Edge support.
 */
export function KeyboardModalContainer({
    children,
    active = true,
    extraBottomPadding = 0,
    style,
    testID,
}: KeyboardModalContainerProps) {
    return (
        <KeyboardAvoidingView
            testID={testID}
            behavior="padding"
            enabled={active}
            automaticOffset={true}
            keyboardVerticalOffset={extraBottomPadding}
            style={[{ flex: 1 }, style]}
        >
            {children}
        </KeyboardAvoidingView>
    );
}
