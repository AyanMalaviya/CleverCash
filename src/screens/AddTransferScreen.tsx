// src/screens/AddTransferScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Alert, ScrollView } from 'react-native';
import { TextInput, Button, Text, Chip, HelperText } from 'react-native-paper';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import { getAccounts, addTransfer } from '../database/services';
import { Account } from '../types/database';

export default function AddTransferScreen({ navigation }: any) {
    const [title, setTitle] = useState('Account Transfer');
    const [amount, setAmount] = useState('');
    const [date, setDate] = useState(new Date());
    
    const [fromAccountId, setFromAccountId] = useState<number | null>(null);
    const [toAccountId, setToAccountId] = useState<number | null>(null);
    
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [isSaving, setIsSaving] = useState(false);

    useFocusEffect(
        useCallback(() => {
            const loadData = async () => {
                const fetchedAccounts = await getAccounts();
                setAccounts(fetchedAccounts);
                
                // Auto-select first two accounts if available to save the user a click
                if (fetchedAccounts.length >= 2) {
                    if (!fromAccountId) setFromAccountId(fetchedAccounts[0].id);
                    if (!toAccountId) setToAccountId(fetchedAccounts[1].id);
                }
            };
            loadData();
        }, [])
    );

    const handleSave = async () => {
        if (!amount || !fromAccountId || !toAccountId) {
            Alert.alert('Error', 'Please fill in the amount and select both accounts.');
            return;
        }

        if (fromAccountId === toAccountId) {
            Alert.alert('Error', 'Source and destination accounts cannot be the same.');
            return;
        }

        const numericAmount = parseFloat(amount);
        if (isNaN(numericAmount) || numericAmount <= 0) {
            Alert.alert('Error', 'Please enter a valid amount.');
            return;
        }

        // Optional: Check if source account has enough funds (though negative balances might be allowed depending on your preference)
        const sourceAccount = accounts.find(a => a.id === fromAccountId);
        if (sourceAccount && numericAmount > sourceAccount.balance) {
            Alert.alert(
                'Low Balance', 
                `This transfer exceeds the current balance of ${sourceAccount.name}. Do you want to proceed anyway?`,
                [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Proceed', onPress: executeTransfer }
                ]
            );
            return;
        }

        executeTransfer();
    };

    const executeTransfer = async () => {
        setIsSaving(true);
        try {
            const numericAmount = parseFloat(amount);
            await addTransfer(numericAmount, fromAccountId!, toAccountId!, title);
            navigation.goBack();
        } catch (error) {
            console.error("Transfer Error:", error);
            Alert.alert('Error', 'Failed to execute transfer.');
            setIsSaving(false);
        }
    };

    if (accounts.length < 2) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <HelperText type="error" visible={true} style={{ textAlign: 'center', fontSize: 16 }}>
                    You need at least two accounts to make a transfer.
                </HelperText>
                <Button mode="contained" onPress={() => navigation.navigate('AddAccount')} style={{ marginTop: 20 }}>
                    Add Another Account
                </Button>
            </View>
        );
    }

    return (
        <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
            
            <TextInput label="Transfer Note (Optional)" value={title} onChangeText={setTitle} mode="outlined" style={styles.input} />
            <TextInput label="Amount" value={amount} onChangeText={setAmount} keyboardType="numeric" mode="outlined" left={<TextInput.Affix text="₹" />} style={styles.input} />

            <Text variant="titleMedium" style={styles.label}>Date:</Text>
            <Button mode="outlined" icon="calendar" onPress={() => setShowDatePicker(true)} style={styles.dateBtn}>
                {date.toLocaleDateString()}
            </Button>
            {showDatePicker && (
                <DateTimePicker 
                    value={date} 
                    mode="date" 
                    display="default" 
                    onValueChange={(event, selectedDate) => {
                        setShowDatePicker(false);
                        if (selectedDate) setDate(selectedDate);
                    }} 
                />
            )}

            {/* FROM ACCOUNT GRID */}
            <Text variant="titleMedium" style={styles.label}>From Account (Withdraw):</Text>
            <View style={styles.gridContainer}>
                {accounts.map(acc => {
                    const isSelected = fromAccountId === acc.id;
                    const isDisabled = toAccountId === acc.id; // Prevent selecting same as "To"
                    return (
                        <Chip 
                            key={acc.id} 
                            selected={isSelected} 
                            disabled={isDisabled}
                            onPress={() => setFromAccountId(acc.id)} 
                            style={[styles.gridChip, isSelected && styles.selectedFromChip]} 
                            showSelectedOverlay
                            textStyle={[styles.chipText, isSelected && { color: '#fff', fontWeight: 'bold' }]}
                        >
                            {acc.name}
                        </Chip>
                    );
                })}
            </View>

            {/* TO ACCOUNT GRID */}
            <Text variant="titleMedium" style={styles.label}>To Account (Deposit):</Text>
            <View style={styles.gridContainer}>
                {accounts.map(acc => {
                    const isSelected = toAccountId === acc.id;
                    const isDisabled = fromAccountId === acc.id; // Prevent selecting same as "From"
                    return (
                        <Chip 
                            key={acc.id} 
                            selected={isSelected} 
                            disabled={isDisabled}
                            onPress={() => setToAccountId(acc.id)} 
                            style={[styles.gridChip, isSelected && styles.selectedToChip]} 
                            showSelectedOverlay
                            textStyle={[styles.chipText, isSelected && { color: '#fff', fontWeight: 'bold' }]}
                        >
                            {acc.name}
                        </Chip>
                    );
                })}
            </View>

            <Button 
                mode="contained" 
                onPress={handleSave} 
                style={styles.button}
                loading={isSaving}
                disabled={isSaving} 
            >
                {isSaving ? 'Processing Transfer...' : 'Complete Transfer'}
            </Button>
            <View style={styles.bottomPadding} />
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: '#f5f5f5' },
    input: { marginBottom: 16, backgroundColor: '#fff' },
    label: { marginBottom: 8, color: '#333' },
    dateBtn: { marginBottom: 16, backgroundColor: '#fff' },
    
    gridContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
    gridChip: { backgroundColor: '#e0e0e0', maxWidth: '48%' },
    
    // Distinct colors for From vs To
    selectedFromChip: { backgroundColor: '#d32f2f' }, // Red for withdraw
    selectedToChip: { backgroundColor: '#4caf50' }, // Green for deposit
    
    chipText: { fontSize: 12, maxWidth: 100 },
    button: { marginTop: 10, paddingVertical: 6 },
    bottomPadding: { height: 60 }
});