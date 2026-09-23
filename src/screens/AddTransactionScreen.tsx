// src/screens/AddTransactionScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Alert, ScrollView, Keyboard } from 'react-native';
import { TextInput, Button, SegmentedButtons, Text, Chip, HelperText } from 'react-native-paper';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import { addTransaction, updateTransaction, getAccounts, getCategories } from '../database/services';
import { guessCategoryWithAI } from '../services/aiService';
import { Account, TransactionType, Category } from '../types/database';

export default function AddTransactionScreen({ route, navigation }: any) {
    const editingTx = route.params?.transactionToEdit;

    const [title, setTitle] = useState(editingTx ? editingTx.title : '');
    const [amount, setAmount] = useState(editingTx ? editingTx.amount.toString() : '');
    const [type, setType] = useState<TransactionType>(editingTx ? editingTx.type : 'EXPENSE');
    const [date, setDate] = useState(editingTx ? new Date(editingTx.date) : new Date());
    const [selectedAccountId, setSelectedAccountId] = useState<number | null>(editingTx ? editingTx.account_id : null);
    const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(editingTx ? (editingTx.category_id || null) : null);
    
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [isSaving, setIsSaving] = useState(false);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;

            const handle = requestIdleCallback(async () => {
                if (!isActive) return;
                
                try {
                    const fetchedAccounts = await getAccounts();
                    if (!isActive) return;
                    setAccounts(fetchedAccounts);
                    
                    setSelectedAccountId(prevId => {
                        if (prevId) return prevId;
                        return fetchedAccounts.length > 0 ? fetchedAccounts[0].id : null;
                    });

                    const fetchedCategories = await getCategories();
                    if (!isActive) return;
                    setCategories(fetchedCategories);
                } catch (error) {
                    console.error("Failed to load form data:", error);
                }
            });

            return () => {
                isActive = false;
                if (handle) cancelIdleCallback(handle);
            };
        }, [])
    );

    const handleSave = async () => {
        Keyboard.dismiss(); 

        if (!title || !amount || !selectedAccountId) {
            Alert.alert('Error', 'Please fill in all required fields. Make sure you have created an account first.');
            return;
        }
        const numericAmount = parseFloat(amount);
        if (isNaN(numericAmount) || numericAmount <= 0) return;

        const executeDatabaseSave = async (finalCategoryId: number | null) => {
            try {
                if (editingTx) {
                    await updateTransaction(editingTx.id, numericAmount, type, selectedAccountId, title, date.toISOString(), finalCategoryId);
                } else {
                    await addTransaction(numericAmount, type, selectedAccountId, title, finalCategoryId);
                }
                navigation.goBack();
            } catch (error) {
                console.error("Save Error:", error);
                Alert.alert('Error', 'Failed to save transaction.');
                setIsSaving(false);
            }
        };

        setIsSaving(true);

        if (selectedCategoryId) {
            await executeDatabaseSave(selectedCategoryId);
            return;
        }

        try {
            const aiGuessedId = await guessCategoryWithAI(title);
            await executeDatabaseSave(aiGuessedId);
        } catch (error) {
            setIsSaving(false); 
            Alert.alert(
                "Network / AI Error",
                "Could not reach the AI server to auto-categorize. Do you want to save this transaction without a category?",
                [
                    { text: "Add Later (Cancel)", style: "cancel" },
                    { 
                        text: "Save Without Category", 
                        onPress: () => {
                            setIsSaving(true);
                            executeDatabaseSave(null);
                        }
                    }
                ]
            );
        }
    };

    const navigateSafely = (screenName: string) => {
        Keyboard.dismiss();
        setTimeout(() => {
            navigation.navigate(screenName);
        }, 50);
    };

    return (
        <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
            <SegmentedButtons
                value={type}
                onValueChange={(val) => setType(val as TransactionType)}
                buttons={[{ value: 'EXPENSE', label: 'Expense' }, { value: 'INCOME', label: 'Income' }]}
                style={styles.segmented}
            />

            <TextInput label="Transaction Title (e.g. Dominos, Uber)" value={title} onChangeText={setTitle} mode="outlined" style={styles.input} />
            <TextInput label="Amount" value={amount} onChangeText={setAmount} keyboardType="numeric" mode="outlined" left={<TextInput.Affix text="₹" />} style={styles.input} />

            <Text variant="titleMedium" style={styles.label}>Transaction Date:</Text>
            <Button mode="outlined" icon="calendar" onPress={() => { Keyboard.dismiss(); setShowDatePicker(true); }} style={styles.dateBtn}>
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

            {/* ACCOUNT GRID */}
            <View style={styles.headerRow}>
                <Text variant="titleMedium" style={styles.label}>Select Account:</Text>
                {/* Always show the Add Account button */}
                <Button mode="text" compact onPress={() => navigateSafely('AddAccount')}>+ Add Account</Button>
            </View>
            
            {accounts.length === 0 ? (
                <HelperText type="error" visible={true} style={{ marginBottom: 8 }}>
                    You have no accounts. Please add an account to log a transaction.
                </HelperText>
            ) : (
                <View style={styles.gridContainer}>
                    {accounts.map(acc => {
                        const isSelected = selectedAccountId === acc.id;
                        return (
                            <Chip 
                                key={acc.id} 
                                selected={isSelected} 
                                onPress={() => { Keyboard.dismiss(); setSelectedAccountId(acc.id); }} 
                                style={[styles.gridChip, isSelected && styles.selectedChip]} 
                                showSelectedOverlay
                                textStyle={[styles.chipText, isSelected && { color: '#fff', fontWeight: 'bold' }]}
                            >
                                {acc.name}
                            </Chip>
                        );
                    })}
                </View>
            )}

            {/* CATEGORY GRID */}
            <View style={styles.headerRow}>
                <Text variant="titleMedium" style={styles.label}>Category (Optional):</Text>
                {/* Always show the Add Category button */}
                <Button mode="text" compact onPress={() => navigateSafely('AddCategory')}>+ Add Category</Button>
            </View>
            
            <Text variant="bodySmall" style={styles.aiWarning}>
                Note: If left empty, AI will attempt to auto-categorize this transaction upon saving.
            </Text>
            
            {categories.length === 0 ? (
                <HelperText type="info" visible={true} style={{ marginBottom: 8 }}>
                    No categories found. Create one to organize your spending.
                </HelperText>
            ) : (
                <View style={styles.gridContainer}>
                    {categories.map(cat => {
                        const isSelected = selectedCategoryId === cat.id;
                        return (
                            <Chip 
                                key={cat.id} 
                                selected={isSelected} 
                                onPress={() => { Keyboard.dismiss(); setSelectedCategoryId(isSelected ? null : cat.id); }} 
                                style={[styles.gridChip, isSelected && styles.selectedChip]} 
                                showSelectedOverlay 
                                icon={cat.icon || undefined}
                                textStyle={[styles.chipText, isSelected && { color: '#fff', fontWeight: 'bold' }]}
                                ellipsizeMode="tail"
                            >
                                {cat.name}
                            </Chip>
                        );
                    })}
                </View>
            )}

            <Button 
                mode="contained" 
                onPress={handleSave} 
                style={styles.button}
                loading={isSaving}
                disabled={isSaving || accounts.length === 0} 
            >
                {isSaving ? 'Processing...' : editingTx ? 'Update Transaction' : 'Save Transaction'}
            </Button>
            <View style={styles.bottomPadding} />
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: '#f5f5f5' },
    segmented: { marginBottom: 16 },
    input: { marginBottom: 16, backgroundColor: '#fff' },
    label: { marginBottom: 8, color: '#333' },
    dateBtn: { marginBottom: 16, backgroundColor: '#fff' },
    
    gridContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
    gridChip: { backgroundColor: '#e0e0e0', maxWidth: '48%' },
    selectedChip: { backgroundColor: '#6200ee' },
    chipText: { fontSize: 12, maxWidth: 100 },
    
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
    aiWarning: { color: '#666', fontStyle: 'italic', marginBottom: 12 },
    button: { marginTop: 20, paddingVertical: 6 },
    bottomPadding: { height: 60 }
});