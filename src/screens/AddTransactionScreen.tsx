// src/screens/AddTransactionScreen.tsx
import React, { useState, useEffect } from 'react';
import { View, StyleSheet, Alert, ScrollView } from 'react-native';
// Added Chip to the import list
import { TextInput, Button, SegmentedButtons, Text, HelperText, Chip } from 'react-native-paper';
import { addTransaction, getAccounts } from '../database/services';
import { Account, TransactionType } from '../types/database';

export default function AddTransactionScreen({ navigation }: any) {
    const [title, setTitle] = useState('');
    const [amount, setAmount] = useState('');
    const [type, setType] = useState<TransactionType>('EXPENSE');
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [selectedAccountId, setSelectedAccountId] = useState<number | null>(null);

    useEffect(() => {
        const loadAccounts = async () => {
            const data = await getAccounts();
            setAccounts(data);
            if (data.length > 0) {
                setSelectedAccountId(data[0].id);
            }
        };
        loadAccounts();
    }, []);

    const handleSave = async () => {
        if (!title || !amount || !selectedAccountId) {
            Alert.alert('Error', 'Please fill in all fields.');
            return;
        }

        const numericAmount = parseFloat(amount);
        if (isNaN(numericAmount) || numericAmount <= 0) {
            Alert.alert('Error', 'Please enter a valid amount.');
            return;
        }

        try {
            await addTransaction(numericAmount, type, selectedAccountId, title);
            navigation.goBack();
        } catch (error) {
            Alert.alert('Database Error', 'Failed to save transaction.');
            console.error(error);
        }
    };

    return (
        <View style={styles.container}>
            {/* Kept SegmentedButtons here because Expense/Income fits perfectly */}
            <SegmentedButtons
                value={type}
                onValueChange={(val) => setType(val as TransactionType)}
                buttons={[
                    { value: 'EXPENSE', label: 'Expense' },
                    { value: 'INCOME', label: 'Income' },
                ]}
                style={styles.segmented}
            />

            <TextInput
                label="Transaction Title"
                value={title}
                onChangeText={setTitle}
                mode="outlined"
                style={styles.input}
            />

            <TextInput
                label="Amount"
                value={amount}
                onChangeText={setAmount}
                keyboardType="numeric"
                mode="outlined"
                left={<TextInput.Affix text="$" />}
                style={styles.input}
            />

            <Text variant="titleMedium" style={styles.label}>Select Account:</Text>
            
            <View style={styles.scrollWrapper}>
                <ScrollView 
                    horizontal 
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.chipContainer}
                >
                    {accounts.map(acc => (
                        <Chip
                            key={acc.id}
                            selected={selectedAccountId === acc.id}
                            onPress={() => setSelectedAccountId(acc.id)}
                            style={styles.chip}
                            showSelectedOverlay
                        >
                            {acc.name}
                        </Chip>
                    ))}
                </ScrollView>
            </View>

            {accounts.length === 0 && (
                <HelperText type="error">No accounts found. Please create one first.</HelperText>
            )}

            <Button 
                mode="contained" 
                onPress={handleSave} 
                style={styles.button}
                disabled={accounts.length === 0}
            >
                Save Transaction
            </Button>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: '#f5f5f5' },
    segmented: { marginBottom: 16 },
    input: { marginBottom: 16, backgroundColor: '#fff' },
    label: { marginBottom: 8, color: '#333' },
    scrollWrapper: { marginBottom: 16 },
    chipContainer: { gap: 8, paddingVertical: 4 },
    chip: { marginRight: 8 }, 
    button: { marginTop: 16, paddingVertical: 6 }
});