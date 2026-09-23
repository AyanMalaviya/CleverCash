// src/screens/AddAccountScreen.tsx
import React, { useState } from 'react';
import { View, StyleSheet, Alert } from 'react-native';
import { TextInput, Button, SegmentedButtons } from 'react-native-paper';
import { addAccount } from '../database/services';
import { AccountType } from '../types/database';

export default function AddAccountScreen({ navigation }: any) {
    const [name, setName] = useState('');
    const [balance, setBalance] = useState('');
    const [type, setType] = useState<AccountType>('CASH');
    
    // Prevents DB spamming if the user double-taps the save button
    const [isSaving, setIsSaving] = useState(false);

    const handleSave = async () => {
        if (!name.trim()) {
            Alert.alert('Error', 'Please enter an account name.');
            return;
        }

        const parsedBalance = parseFloat(balance);
        const safeBalance = isNaN(parsedBalance) ? 0 : parsedBalance;

        setIsSaving(true);

        try {
            // 1. Execute the database write
            await addAccount(name.trim(), type, safeBalance);
            
            // 2. Add a tiny delay before going back. 
            // This prevents the previous screen's useFocusEffect (READ) 
            // from colliding with the end of this screen's INSERT (WRITE).
            setTimeout(() => {
                navigation.goBack();
            }, 150);
            
        } catch (error) {
            console.error("Account Creation Error:", error);
            Alert.alert('Error', 'Failed to create account. Please try again.');
            setIsSaving(false);
        }
    };

    return (
        <View style={styles.container}>
            <SegmentedButtons
                value={type}
                onValueChange={(val) => setType(val as AccountType)}
                buttons={[
                    { value: 'CASH', label: 'Cash' },
                    { value: 'BANK', label: 'Bank' },
                    { value: 'CREDIT', label: 'Credit' }
                ]}
                style={styles.segmented}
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
                {isSaving ? 'Saving...' : 'Create Account'}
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