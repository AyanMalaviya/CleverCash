// src/components/FeedbackToastOverlay.tsx
import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
    cancelAnimation,
    useAnimatedStyle,
    useSharedValue,
    withSpring,
    withTiming,
} from 'react-native-reanimated';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../context/ThemeContext';
import {
    FeedbackToastPayload,
    subscribeToFeedbackToasts,
} from '../services/FeedbackToastService';

/**
 * Non-blocking feedback pill for iOS/Web (Android uses system ToastAndroid so
 * messages also float cleanly above native React Native Modals).
 */
export const FeedbackToastOverlay = React.memo(function FeedbackToastOverlay() {
    const { colors, isDark } = useAppTheme();
    const insets = useSafeAreaInsets();
    const [toast, setToast] = useState<FeedbackToastPayload | null>(null);
    const opacity = useSharedValue(0);
    const translateY = useSharedValue(10);
    const scale = useSharedValue(0.96);
    const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (Platform.OS === 'android') return;

        return subscribeToFeedbackToasts((payload) => {
            if (hideTimerRef.current) {
                clearTimeout(hideTimerRef.current);
                hideTimerRef.current = null;
            }
            if (clearTimerRef.current) {
                clearTimeout(clearTimerRef.current);
                clearTimerRef.current = null;
            }
            cancelAnimation(opacity);
            cancelAnimation(translateY);
            cancelAnimation(scale);

            if (!payload) {
                opacity.value = 0;
                setToast(null);
                return;
            }
            setToast(payload);
            opacity.value = 0;
            translateY.value = 10;
            scale.value = 0.96;

            opacity.value = withTiming(1, { duration: 160 });
            translateY.value = withSpring(0, { damping: 18, stiffness: 260 });
            scale.value = withSpring(1, { damping: 18, stiffness: 260 });

            hideTimerRef.current = setTimeout(() => {
                opacity.value = withTiming(0, { duration: 180 });
                translateY.value = withTiming(8, { duration: 180 });
                clearTimerRef.current = setTimeout(() => {
                    setToast(null);
                }, 190);
            }, 1800);
        });
    }, [opacity, scale, translateY]);

    useEffect(() => {
        return () => {
            if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
            if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
            cancelAnimation(opacity);
            cancelAnimation(translateY);
            cancelAnimation(scale);
        };
    }, [opacity, scale, translateY]);

    const pillAnimatedStyle = useAnimatedStyle(() => ({
        opacity: opacity.value,
        transform: [{ translateY: translateY.value }, { scale: scale.value }],
    }));

    if (Platform.OS === 'android' || !toast) {
        return null;
    }

    return (
        <View
            pointerEvents="none"
            style={[styles.wrapper, { bottom: Math.max(insets.bottom, 16) + 28 }]}
        >
            <Animated.View
                style={[
                    styles.pill,
                    {
                        backgroundColor: isDark ? 'rgba(24, 24, 32, 0.94)' : 'rgba(15, 23, 42, 0.92)',
                        borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.12)',
                    },
                    pillAnimatedStyle,
                ]}
            >
                <MaterialCommunityIcons
                    name="progress-clock"
                    size={16}
                    color={colors.primary || '#818cf8'}
                    style={styles.icon}
                />
                <Text style={styles.text} numberOfLines={2}>
                    {toast.message}
                </Text>
            </Animated.View>
        </View>
    );
});

const styles = StyleSheet.create({
    wrapper: {
        position: 'absolute',
        left: 20,
        right: 20,
        alignItems: 'center',
        zIndex: 9999,
    },
    pill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 999,
        borderWidth: 1,
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.28,
        shadowRadius: 12,
        elevation: 8,
        maxWidth: '92%',
    },
    icon: {
        marginRight: 8,
    },
    text: {
        color: '#ffffff',
        fontSize: 12.5,
        fontWeight: '700',
    },
});
