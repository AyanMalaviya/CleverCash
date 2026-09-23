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

    const handleSave = async () => {
        if (!name) {
            Alert.alert('Error', 'Please enter an account name.');
            return;
        }

        const initialBalance = parseFloat(balance) || 0;

        try {
            await addAccount(name, type, initialBalance, 'USD');
            navigation.goBack();
        } catch (error) {
            Alert.alert('Error', 'Failed to create account.');
            console.error(error);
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
                label="Account Name (e.g., Pocket Cash)"
                value={name}
                onChangeText={setName}
                mode="outlined"
                style={styles.input}
            />

            <TextInput
                label="Initial Balance"
                value={balance}
                onChangeText={setBalance}
                keyboardType="numeric"
                mode="outlined"
                left={<TextInput.Affix text="₹" />} // Updated to INR
                style={styles.input}
            />

            <Button mode="contained" onPress={handleSave} style={styles.button}>
                Create Account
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