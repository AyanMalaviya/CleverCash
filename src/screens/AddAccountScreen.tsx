// src/screens/AddAccountScreen.tsx
import React, { useState, useRef, useEffect } from 'react';
import { StyleSheet, Alert, Keyboard } from 'react-native';
import { TextInput, Button, SegmentedButtons } from 'react-native-paper';
import { addAccount } from '../database/services';
import { AccountType } from '../types/database';
import { posthog } from '../config/posthog';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';

export default function AddAccountScreen({ navigation }: any) {
    const [name, setName] = useState('');
    const [balance, setBalance] = useState('');
    const [type, setType] = useState<AccountType>('CASH');
    const [isSaving, setIsSaving] = useState(false);

    // --- TS FIX: Safely types the timeout regardless of environment ---
    const isMounted = useRef(true);
    const timeoutRefs = useRef<ReturnType<typeof setTimeout>[]>([]);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
            // Cleanup all pending timeouts when screen unmounts
            timeoutRefs.current.forEach(clearTimeout);
        };
    }, []);

    const handleSave = async () => {
        Keyboard.dismiss();

        if (!name.trim()) {
            Alert.alert('Missing Info', 'Please enter an account name.');
            return;
        }

        const parsedBalance = parseFloat(balance);
        const safeBalance = isNaN(parsedBalance) ? 0 : parsedBalance;

        setIsSaving(true);

        // Track this timeout so we can cancel it if the user leaves the screen
        const dbDelay = setTimeout(async () => {
            if (!isMounted.current) return; // Prevent executing if unmounted

            try {
                await addAccount(name.trim(), type, safeBalance);
                posthog?.capture('account_created', { account_type: type });
                
                if (!isMounted.current) return;

                // Track navigation timeout
                const navDelay = setTimeout(() => {
                    if (isMounted.current) navigation.goBack();
                }, 100);
                timeoutRefs.current.push(navDelay);
                
            } catch (error: any) {
                if (isMounted.current) {
                    setIsSaving(false);
                    Alert.alert(
                        'Database Busy', 
                        error.message || 'The database is currently busy. Please wait a second and press Save again.'
                    );
                }
            }
        }, 300);

        timeoutRefs.current.push(dbDelay);
    };

    return (
        <KeyboardAwareScrollView 
            style={styles.container}
            keyboardShouldPersistTaps="handled"
        >
            <SegmentedButtons
                value={type}
                onValueChange={(val) => setType(val as AccountType)}
                buttons={[
                    { value: 'CASH', label: 'Cash', disabled: isSaving },
                    { value: 'BANK', label: 'Bank', disabled: isSaving },
                    { value: 'CREDIT', label: 'Credit', disabled: isSaving },
                    { value: 'IOU', label: 'IOU', disabled: isSaving } 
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
        </KeyboardAwareScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: '#f5f5f5' },
    segmented: { marginBottom: 16 },
    input: { marginBottom: 16, backgroundColor: '#fff' },
    button: { marginTop: 8, paddingVertical: 6 }
});