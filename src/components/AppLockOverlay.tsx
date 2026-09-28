// src/components/AppLockOverlay.tsx
import React, { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, TextInput, Button, Surface } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { triggerBiometricAuth, verifyPin } from '../services/SecurityLockService';

interface AppLockOverlayProps {
    onUnlock: () => void;
}

export default function AppLockOverlay({ onUnlock }: AppLockOverlayProps) {
    const [pin, setPin] = useState('');
    const [error, setError] = useState(false);

    useEffect(() => {
        // As soon as this lock screen appears, trigger the biometric scanner
        handleBiometric();
    }, []);

    const handleBiometric = async () => {
        const success = await triggerBiometricAuth();
        if (success) {
            onUnlock();
        }
    };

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
        <Surface style={styles.container}>
            <MaterialCommunityIcons name="lock-outline" size={64} color="#6200ee" />
            <Text variant="headlineSmall" style={styles.title}>App Locked</Text>
            
            <TextInput
                mode="outlined"
                label="Enter 6-Digit PIN"
                value={pin}
                onChangeText={handlePinEntry}
                secureTextEntry
                keyboardType="number-pad"
                error={error}
                style={styles.pinInput}
                autoFocus
            />
            {error && <Text style={styles.errorText}>Incorrect PIN</Text>}

            <Button mode="text" onPress={handleBiometric} icon="fingerprint" style={styles.bioButton}>
                Use Fingerprint / Face ID
            </Button>
        </Surface>
    );
}

const styles = StyleSheet.create({
    container: {
        ...StyleSheet.absoluteFill, // Covers the entire screen
        backgroundColor: '#f5f5f5',
        zIndex: 9999, // Ensure it stays on top of everything
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    title: { fontWeight: 'bold', marginVertical: 20, color: '#333' },
    pinInput: { width: '80%', textAlign: 'center', fontSize: 24, letterSpacing: 8 },
    errorText: { color: '#B00020', marginTop: 10, fontWeight: 'bold' },
    bioButton: { marginTop: 30 }
});