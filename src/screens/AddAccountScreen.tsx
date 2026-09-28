// src/screens/AddAccountScreen.tsx
import React, { useState } from 'react';
import { View, StyleSheet, Alert, Keyboard } from 'react-native';
import { TextInput, Button, SegmentedButtons } from 'react-native-paper';
import { addAccount } from '../database/services';
import { AccountType } from '../types/database';
import { posthog } from '../config/posthog';

export default function AddAccountScreen({ navigation }: any) {
    const [name, setName] = useState('');
    const [balance, setBalance] = useState('');
    const [type, setType] = useState<AccountType>('CASH');
    const [isSaving, setIsSaving] = useState(false);

    const handleSave = async () => {
        Keyboard.dismiss();

        if (!name.trim()) {
            Alert.alert('Missing Info', 'Please enter an account name.');
            return;
        }

        const parsedBalance = parseFloat(balance);
        const safeBalance = isNaN(parsedBalance) ? 0 : parsedBalance;

        setIsSaving(true);

        // HACK TO BYPASS EXPO-SQLITE ANDROID BUG:
        // We wait 300ms to allow the previous screen's native database statements to finalize. 
        // This prevents the java.lang.NullPointerException crash.
        setTimeout(async () => {
            try {
                await addAccount(name.trim(), type, safeBalance);
                posthog?.capture('account_created', { account_type: type });
                
                // Success! Give it 100ms before navigating back to avoid further locks
                setTimeout(() => {
                    navigation.goBack();
                }, 100);
                
            } catch (error: any) {
                // If it STILL crashes, we catch it here and show a gentle warning alert instead of crashing the app!
                setIsSaving(false);
                Alert.alert(
                    'Database Busy', 
                    error.message || 'The database is currently busy. Please wait a second and press Save again.'
                );
            }
        }, 300); 
    };

    return (
        <View style={styles.container}>
            <SegmentedButtons
                value={type}
                onValueChange={(val) => setType(val as AccountType)}
                buttons={[
                    { value: 'CASH', label: 'Cash' },
                    { value: 'BANK', label: 'Bank' },
                    { value: 'CREDIT', label: 'Credit' },
                    { value: 'IOU', label: 'Friend/IOU' } 
                ]}
                style={styles.segmented}
                density="small"
            />

            <TextInput
                label="Account Name (e.g., Pocket Cash, HDFC Bank)"
                value={name}
                onChangeText={setName}
                mode="outlined"
                style={styles.input}
                disabled={isSaving}
            />

            <TextInput
                label="Initial Balance"
                value={balance}
                onChangeText={setBalance}
                keyboardType="numeric"
                mode="outlined"
                left={<TextInput.Affix text="₹" />}
                style={styles.input}
                disabled={isSaving}
            />

            <Button 
                mode="contained" 
                onPress={handleSave} 
                style={styles.button}
                loading={isSaving}
                disabled={isSaving}
            >
                {isSaving ? 'Processing...' : 'Create Account'}
            </Button>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: '#f5f5f5' },
    segmented: { marginBottom: 16 },
    input: { marginBottom: 16, backgroundColor: '#fff' },
    button: { marginTop: 8, paddingVertical: 6 }
});