// src/screens/AddTransferScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Alert, ScrollView, Keyboard } from 'react-native';
import { TextInput, Button, Text, Chip, HelperText } from 'react-native-paper';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import { getAccounts, addTransfer, updateTransfer } from '../database/services';
import { Account } from '../types/database';
import { posthog } from '../config/posthog';

export default function AddTransferScreen({ route, navigation }: any) {
    const editingTransfer = route.params?.transferToEdit;

    const [title, setTitle] = useState(editingTransfer ? editingTransfer.title : 'Account Transfer');
    const [amount, setAmount] = useState(editingTransfer ? editingTransfer.amount.toString() : '');
    const [date, setDate] = useState(editingTransfer && editingTransfer.date ? new Date(editingTransfer.date) : new Date());
    
    const [fromAccountId, setFromAccountId] = useState<number | null>(editingTransfer ? editingTransfer.account_id : null);
    const [toAccountId, setToAccountId] = useState<number | null>(editingTransfer ? editingTransfer.to_account_id : null);
    
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [isSaving, setIsSaving] = useState(false);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadData = async () => {
                const fetchedAccounts = await getAccounts();
                if (isActive) {
                    setAccounts(fetchedAccounts);
                    
                    if (fetchedAccounts.length >= 2 && !editingTransfer) {
                        if (!fromAccountId) setFromAccountId(fetchedAccounts[0].id);
                        if (!toAccountId) setToAccountId(fetchedAccounts[1].id);
                    }
                }
            };
            loadData();
            return () => { isActive = false; };
        }, [])
    );

    const handleSave = async () => {
        Keyboard.dismiss();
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

        const sourceAccount = accounts.find(a => a.id === fromAccountId);
        if (sourceAccount && numericAmount > sourceAccount.balance && !editingTransfer) {
            Alert.alert(
                'Low Balance', 
                `This transfer exceeds the current balance of ${sourceAccount.name}. Do you want to proceed anyway?`,
                [
                    { text: 'Cancel', style: 'cancel' },
                    { text: 'Proceed', onPress: () => executeTransfer(numericAmount) }
                ]
            );
            return;
        }

        executeTransfer(numericAmount);
    };

    const executeTransfer = async (numericAmount: number) => {
        setIsSaving(true);
        try {
            if (editingTransfer) {
                await updateTransfer(editingTransfer.id, numericAmount, fromAccountId!, toAccountId!, title.trim(), date.toISOString());
            } else {
                await addTransfer(numericAmount, fromAccountId!, toAccountId!, title.trim());
            }
            posthog?.capture('funds_transfer_saved', {
                action: editingTransfer ? 'updated' : 'created',
            });
            setTimeout(() => { navigation.goBack(); }, 100);
        } catch (error: any) {
            console.error("Transfer Error:", error);
            Alert.alert('Error', error.message || 'Failed to execute transfer.');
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
            
            <TextInput label="Transfer Note (Optional)" value={title} onChangeText={setTitle} mode="outlined" style={styles.input} disabled={isSaving} />
            <TextInput label="Amount" value={amount} onChangeText={setAmount} keyboardType="numeric" mode="outlined" left={<TextInput.Affix text="₹" />} style={styles.input} disabled={isSaving} />

            <Text variant="titleMedium" style={styles.label}>Date:</Text>
            <Button mode="outlined" icon="calendar" onPress={() => { Keyboard.dismiss(); setShowDatePicker(true); }} style={styles.dateBtn} disabled={isSaving}>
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

            <Text variant="titleMedium" style={styles.label}>From Account (Withdraw):</Text>
            <View style={styles.gridContainer}>
                {accounts.map(acc => {
                    const isSelected = fromAccountId === acc.id;
                    const isDisabled = toAccountId === acc.id || isSaving; 
                    return (
                        <Chip 
                            key={acc.id} 
                            selected={isSelected} 
                            disabled={isDisabled}
                            onPress={() => { Keyboard.dismiss(); setFromAccountId(acc.id); }} 
                            style={[styles.gridChip, isSelected && styles.selectedFromChip]} 
                            showSelectedOverlay
                            textStyle={[styles.chipText, isSelected && { color: '#fff', fontWeight: 'bold' }]}
                        >
                            {acc.name}
                        </Chip>
                    );
                })}
            </View>

            <Text variant="titleMedium" style={styles.label}>To Account (Deposit):</Text>
            <View style={styles.gridContainer}>
                {accounts.map(acc => {
                    const isSelected = toAccountId === acc.id;
                    const isDisabled = fromAccountId === acc.id || isSaving; 
                    return (
                        <Chip 
                            key={acc.id} 
                            selected={isSelected} 
                            disabled={isDisabled}
                            onPress={() => { Keyboard.dismiss(); setToAccountId(acc.id); }} 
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
                {isSaving ? 'Processing Transfer...' : (editingTransfer ? 'Update Transfer' : 'Complete Transfer')}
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
    selectedFromChip: { backgroundColor: '#d32f2f' }, 
    selectedToChip: { backgroundColor: '#4caf50' }, 
    chipText: { fontSize: 12, maxWidth: 100 },
    button: { marginTop: 10, paddingVertical: 6 },
    bottomPadding: { height: 60 }
});