// src/components/AppLockOverlay.tsx
import React, { useEffect, useState } from 'react';
import { StyleSheet, Platform } from 'react-native';
import { Text, TextInput, Button, Surface } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { triggerBiometricAuth, verifyPin } from '../services/SecurityLockService';
import { useAppTheme } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';

interface AppLockOverlayProps {
    onUnlock: () => void;
}

export default function AppLockOverlay({ onUnlock }: AppLockOverlayProps) {
    const { colors } = useAppTheme();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const [pin, setPin] = useState('');
    const [error, setError] = useState(false);

    const handleBiometric = async () => {
        const success = await triggerBiometricAuth();
        if (success) {
            onUnlock();
        }
    };

    useEffect(() => {
        // As soon as this lock screen appears, trigger the biometric scanner
        handleBiometric();
    }, []);

    const handlePinEntry = async (text: string) => {
        // Only allow numbers, max 6 digits
        const numericValue = text.replace(/[^0-9]/g, '').slice(0, 6);
        setPin(numericValue);
        setError(false);

        // Auto-submit when 6 digits are reached
        if (numericValue.length === 6) {
            const isValid = await verifyPin(numericValue);
            if (isValid) {
                onUnlock();
            } else {
                setError(true);
                setPin('');
            }
        }
    };

    return (
        <Surface style={[styles.container, { backgroundColor: colors.background }]}>
            <KeyboardAwareScrollView
                contentContainerStyle={[styles.scrollContent, { paddingTop: Math.max(insets.top, 24), paddingBottom: Math.max(insets.bottom, 24) }]}
                keyboardShouldPersistTaps="handled"
                enableOnAndroid={true}
                extraScrollHeight={Platform.OS === 'ios' ? 40 : 25}
                showsVerticalScrollIndicator={false}
                bounces={false}
            >
                <MaterialCommunityIcons name="lock-outline" size={64} color={colors.primary} />
                <Text variant="headlineSmall" style={[styles.title, { color: colors.text }]}>{t('security.lockedTitle')}</Text>
                
                <TextInput
                    mode="outlined"
                    label={t('security.enterPin')}
                    value={pin}
                    onChangeText={handlePinEntry}
                    secureTextEntry
                    keyboardType="number-pad"
                    error={error}
                    style={[styles.pinInput, { backgroundColor: colors.inputBg }]}
                    textColor={colors.text}
                    activeOutlineColor={colors.primary}
                    autoFocus
                />
                {error && <Text style={[styles.errorText, { color: colors.error }]}>{t('security.incorrectPin')}</Text>}

                <Button mode="text" onPress={handleBiometric} icon="fingerprint" textColor={colors.primary} style={styles.bioButton}>
                    {t('security.useBiometrics')}
                </Button>
            </KeyboardAwareScrollView>
        </Surface>
    );
}

const styles = StyleSheet.create({
    container: {
        ...StyleSheet.absoluteFill, // Covers the entire screen
        zIndex: 9999, // Ensure it stays on top of everything
    },
    scrollContent: {
        flexGrow: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    title: { fontWeight: 'bold', marginVertical: 20 },
    pinInput: { width: '80%', textAlign: 'center', fontSize: 24, letterSpacing: 8 },
    errorText: { marginTop: 10, fontWeight: 'bold' },
    bioButton: { marginTop: 30 }
});