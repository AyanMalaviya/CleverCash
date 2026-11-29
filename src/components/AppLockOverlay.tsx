// src/components/AppLockOverlay.tsx
import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
    StyleSheet, Platform, View, TouchableOpacity,
    AppState, KeyboardAvoidingView, ScrollView, TextInput as RNTextInput,
    Image, Animated,
} from 'react-native';
import { Text, Surface } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
    triggerBiometricAuth, verifyPinDetailed, getPinLockoutStatus,
    hasBiometricsEnrolled, getSupportedBiometricTypes,
} from '../services/SecurityLockService';
import { useAppTheme } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';

interface AppLockOverlayProps {
    onUnlock: () => void;
}

export default function AppLockOverlay({ onUnlock }: AppLockOverlayProps) {
    const { colors, isDark } = useAppTheme();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();

    const [pin, setPin] = useState('');
    const [error, setError] = useState(false);
    const [lockoutSeconds, setLockoutSeconds] = useState(0);
    const [hasBiometrics, setHasBiometrics] = useState<boolean | null>(null);
    const [isFaceSupported, setIsFaceSupported] = useState(false);

    const pinInputRef = useRef<RNTextInput>(null);
    const isAuthenticatingRef = useRef(false);
    const wasInBackgroundRef = useRef(AppState.currentState === 'background');

    // Animations for combined emblem and feedback (React 19 compliant)
    const [shakeAnim] = useState(() => new Animated.Value(0));
    const [scaleAnim] = useState(() => new Animated.Value(0.92));
    const [fadeAnim] = useState(() => new Animated.Value(0));

    const triggerShake = useCallback(() => {
        Animated.sequence([
            Animated.timing(shakeAnim, { toValue: -12, duration: 50, useNativeDriver: true }),
            Animated.timing(shakeAnim, { toValue: 12, duration: 50, useNativeDriver: true }),
            Animated.timing(shakeAnim, { toValue: -8, duration: 50, useNativeDriver: true }),
            Animated.timing(shakeAnim, { toValue: 8, duration: 50, useNativeDriver: true }),
            Animated.timing(shakeAnim, { toValue: -4, duration: 50, useNativeDriver: true }),
            Animated.timing(shakeAnim, { toValue: 0, duration: 50, useNativeDriver: true }),
        ]).start();
    }, [shakeAnim]);

    useEffect(() => {
        Animated.parallel([
            Animated.spring(scaleAnim, { toValue: 1, friction: 6, tension: 40, useNativeDriver: true }),
            Animated.timing(fadeAnim, { toValue: 1, duration: 250, useNativeDriver: true }),
        ]).start();
    }, [fadeAnim, scaleAnim]);

    // Trigger biometric authentication cleanly with race-condition guards
    const handleBiometric = useCallback(async () => {
        // Prevent overlapping/duplicate prompts
        if (isAuthenticatingRef.current) return;
        if (AppState.currentState !== 'active') return;

        try {
            isAuthenticatingRef.current = true;
            const success = await triggerBiometricAuth();
            if (success) {
                onUnlock();
            }
        } finally {
            isAuthenticatingRef.current = false;
        }
    }, [onUnlock]);

    // Check hardware & trigger biometrics on mount or when returning from another app
    useEffect(() => {
        let isMounted = true;
        let launchTimer: NodeJS.Timeout | null = null;

        // 1. Check biometric hardware enrollment
        (async () => {
            const enrolled = await hasBiometricsEnrolled();
            if (!isMounted) return;
            setHasBiometrics(enrolled);

            const types = await getSupportedBiometricTypes();
            if (!isMounted) return;
            // Type 2 = Facial Recognition
            if (types.includes(2)) {
                setIsFaceSupported(true);
            }

            // If biometrics is enrolled and app is active, trigger smoothly without keyboard jitter
            if (enrolled && AppState.currentState === 'active') {
                launchTimer = setTimeout(() => {
                    if (isMounted) {
                        handleBiometric();
                    }
                }, 200);
            } else if (!enrolled) {
                // If phone has no biometrics, auto-focus PIN input
                setTimeout(() => {
                    pinInputRef.current?.focus();
                }, 200);
            }
        })();

        // 2. Listen for AppState returning to 'active' from other apps!
        const subscription = AppState.addEventListener('change', (nextState) => {
            if (nextState === 'background') {
                wasInBackgroundRef.current = true;
            } else if (nextState === 'active') {
                if (wasInBackgroundRef.current) {
                    wasInBackgroundRef.current = false;
                    // Give Android window 250ms to regain focus before requesting BiometricPrompt
                    setTimeout(() => {
                        if (isMounted) {
                            handleBiometric();
                        }
                    }, 250);
                }
            }
        });

        return () => {
            isMounted = false;
            if (launchTimer) clearTimeout(launchTimer);
            subscription.remove();
        };
    }, [handleBiometric]);

    useEffect(() => {
        let active = true;
        getPinLockoutStatus().then((status) => {
            if (active && status.locked) {
                setLockoutSeconds(status.remainingSeconds);
                setError(true);
            }
        });
        return () => {
            active = false;
        };
    }, []);

    useEffect(() => {
        if (lockoutSeconds <= 0) return;
        const timer = setInterval(() => {
            setLockoutSeconds((prev) => {
                if (prev <= 1) {
                    setError(false);
                    return 0;
                }
                return prev - 1;
            });
        }, 1000);
        return () => clearInterval(timer);
    }, [lockoutSeconds]);

    const handlePinEntry = async (text: string) => {
        if (lockoutSeconds > 0) return;

        // Only allow numbers, max 6 digits
        const numericValue = text.replace(/[^0-9]/g, '').slice(0, 6);
        setPin(numericValue);
        setError(false);

        // Auto-submit when 6 digits are reached
        if (numericValue.length === 6) {
            const result = await verifyPinDetailed(numericValue);
            if (result.valid) {
                onUnlock();
            } else {
                if (result.locked) {
                    setLockoutSeconds(result.remainingSeconds);
                }
                setError(true);
                setPin('');
                triggerShake();
            }
        }
    };

    const handleFocusPin = () => {
        pinInputRef.current?.focus();
    };

    return (
        <Surface style={[styles.container, { backgroundColor: colors.background }]}>
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                style={{ flex: 1 }}
            >
                <ScrollView
                    contentContainerStyle={[
                        styles.scrollContent,
                        {
                            paddingTop: Math.max(insets.top, 24) + 20,
                            paddingBottom: Math.max(insets.bottom, 24) + 20,
                        },
                    ]}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                    bounces={false}
                >
                    {/* Combined CleverCash Logo + Lock Badge Emblem */}
                    <Animated.View
                        style={[
                            styles.emblemContainer,
                            {
                                opacity: fadeAnim,
                                transform: [{ translateX: shakeAnim }, { scale: scaleAnim }],
                            },
                        ]}
                    >
                        {/* Soft Outer Halo */}
                        <View
                            style={[
                                styles.emblemHalo,
                                {
                                    backgroundColor: isDark
                                        ? 'rgba(99, 102, 241, 0.14)'
                                        : 'rgba(79, 70, 229, 0.08)',
                                },
                            ]}
                        />

                        {/* CleverCash Main Logo Card */}
                        <View
                            style={[
                                styles.logoCard,
                                {
                                    backgroundColor: isDark ? colors.surfaceElevated : '#ffffff',
                                    borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#e2e8f0',
                                },
                            ]}
                        >
                            <Image
                                source={require('../assets/images/logo-navbar.png')}
                                style={styles.cleverCashLogo}
                                resizeMode="contain"
                            />
                        </View>

                        {/* Combined Lock Badge (Floating on Bottom-Right) */}
                        <View
                            style={[
                                styles.lockBadge,
                                {
                                    backgroundColor: error ? colors.error : colors.primary,
                                    borderColor: colors.background,
                                },
                            ]}
                        >
                            <MaterialCommunityIcons
                                name={error ? 'lock-alert' : 'lock'}
                                size={18}
                                color="#ffffff"
                            />
                        </View>
                    </Animated.View>

                    <Text style={[styles.title, { color: colors.text }]}>
                        {t('security.lockedTitle')}
                    </Text>
                    <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
                        {hasBiometrics
                            ? (isFaceSupported ? 'Scan face or touch fingerprint to unlock' : 'Touch fingerprint sensor to unlock')
                            : t('security.enterPin')}
                    </Text>

                    {/* Modern 6-Dot PIN Visual Indicator */}
                    <Animated.View style={{ transform: [{ translateX: shakeAnim }] }}>
                        <TouchableOpacity
                            activeOpacity={0.8}
                            onPress={handleFocusPin}
                            style={styles.dotsContainer}
                        >
                            {[0, 1, 2, 3, 4, 5].map((index) => {
                                const isFilled = index < pin.length;
                                return (
                                    <View
                                        key={index}
                                        style={[
                                            styles.dot,
                                            {
                                                backgroundColor: isFilled
                                                    ? (error ? colors.error : colors.primary)
                                                    : (isDark ? '#272732' : '#e2e8f0'),
                                                borderColor: error ? colors.error : (isFilled ? colors.primary : colors.border),
                                            },
                                        ]}
                                    />
                                );
                            })}
                        </TouchableOpacity>
                    </Animated.View>

                    {(lockoutSeconds > 0 || error) && (
                        <Text style={[styles.errorText, { color: colors.error }]}>
                            {lockoutSeconds > 0
                                ? `Too many attempts. Try again in ${lockoutSeconds}s.`
                                : t('security.incorrectPin')}
                        </Text>
                    )}

                    {/* Hidden Numeric Input (Keeps native keyboard accessible without visual layout jumps) */}
                    <RNTextInput
                        testID="pin-input"
                        accessibilityLabel="Enter 6-digit PIN"
                        ref={pinInputRef}
                        value={pin}
                        onChangeText={handlePinEntry}
                        keyboardType="number-pad"
                        maxLength={6}
                        secureTextEntry
                        style={styles.hiddenInput}
                        caretHidden
                    />

                    {/* Biometrics Action Button */}
                    {hasBiometrics !== false && (
                        <TouchableOpacity
                            testID="biometric-button"
                            accessibilityLabel="Use Biometrics"
                            activeOpacity={0.7}
                            onPress={handleBiometric}
                            style={[
                                styles.bioButton,
                                {
                                    backgroundColor: isDark ? colors.surfaceVariant : '#f3f4f6',
                                    borderColor: colors.border,
                                },
                            ]}
                        >
                            <MaterialCommunityIcons
                                name={isFaceSupported ? 'face-recognition' : 'fingerprint'}
                                size={24}
                                color={colors.primary}
                            />
                            <Text style={[styles.bioButtonText, { color: colors.primary }]}>
                                {isFaceSupported ? 'Unlock with Face / Fingerprint' : t('security.useBiometrics')}
                            </Text>
                        </TouchableOpacity>
                    )}

                    {/* Enter PIN Manually Hint */}
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={handleFocusPin}
                        style={{ marginTop: 24, padding: 8 }}
                    >
                        <Text style={[styles.enterPinHint, { color: colors.textSecondary }]}>
                            Or tap here to enter 6-digit PIN
                        </Text>
                    </TouchableOpacity>
                </ScrollView>
            </KeyboardAvoidingView>
        </Surface>
    );
}

const styles = StyleSheet.create({
    container: {
        ...StyleSheet.absoluteFill,
        zIndex: 9999,
    },
    scrollContent: {
        flexGrow: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 24,
    },
    emblemContainer: {
        position: 'relative',
        alignItems: 'center',
        justifyContent: 'center',
        width: 104,
        height: 104,
        marginBottom: 20,
    },
    emblemHalo: {
        position: 'absolute',
        width: 104,
        height: 104,
        borderRadius: 34,
    },
    logoCard: {
        width: 88,
        height: 88,
        borderRadius: 26,
        borderWidth: 1.5,
        alignItems: 'center',
        justifyContent: 'center',
        elevation: 6,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.16,
        shadowRadius: 10,
    },
    cleverCashLogo: {
        width: 62,
        height: 62,
    },
    lockBadge: {
        position: 'absolute',
        bottom: 0,
        right: 0,
        width: 36,
        height: 36,
        borderRadius: 18,
        borderWidth: 3,
        alignItems: 'center',
        justifyContent: 'center',
        elevation: 5,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.25,
        shadowRadius: 4,
    },
    title: {
        fontSize: 22,
        fontWeight: '900',
        marginBottom: 6,
        textAlign: 'center',
    },
    subtitle: {
        fontSize: 13,
        textAlign: 'center',
        marginBottom: 28,
        lineHeight: 18,
    },
    dotsContainer: {
        flexDirection: 'row',
        gap: 16,
        paddingVertical: 12,
        paddingHorizontal: 16,
        marginBottom: 8,
    },
    dot: {
        width: 16,
        height: 16,
        borderRadius: 8,
        borderWidth: 1.5,
    },
    errorText: {
        fontSize: 13,
        fontWeight: '700',
        marginTop: 6,
        marginBottom: 8,
        textAlign: 'center',
    },
    hiddenInput: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        opacity: 0.01,
        height: 1,
    },
    bioButton: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 20,
        borderRadius: 16,
        borderWidth: 1,
        gap: 10,
        marginTop: 20,
    },
    bioButtonText: {
        fontSize: 14,
        fontWeight: '800',
    },
    enterPinHint: {
        fontSize: 12,
        fontWeight: '600',
        textDecorationLine: 'underline',
    },
});
