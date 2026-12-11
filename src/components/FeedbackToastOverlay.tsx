// src/components/FeedbackToastOverlay.tsx
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';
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
    const opacity = useRef(new Animated.Value(0)).current;
    const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
        if (Platform.OS === 'android') return;

        return subscribeToFeedbackToasts((payload) => {
            if (hideTimerRef.current) {
                clearTimeout(hideTimerRef.current);
                hideTimerRef.current = null;
            }
            if (!payload) {
                setToast(null);
                return;
            }
            setToast(payload);
            opacity.stopAnimation();
            opacity.setValue(0);
            Animated.timing(opacity, {
                toValue: 1,
                duration: 160,
                useNativeDriver: true,
            }).start();

            hideTimerRef.current = setTimeout(() => {
                Animated.timing(opacity, {
                    toValue: 0,
                    duration: 180,
                    useNativeDriver: true,
                }).start(({ finished }) => {
                    if (finished) setToast(null);
                });
            }, 1800);
        });
    }, [opacity]);

    useEffect(() => {
        return () => {
            if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
        };
    }, []);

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
                        opacity,
                        backgroundColor: isDark ? 'rgba(24, 24, 32, 0.94)' : 'rgba(15, 23, 42, 0.92)',
                        borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.12)',
                    },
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
