// src/screens/AddTransactionScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Alert, ScrollView } from 'react-native';
import { TextInput, Button, SegmentedButtons, Text, Chip } from 'react-native-paper';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import { addTransaction, updateTransaction, getAccounts, getCategories } from '../database/services';
import { Account, TransactionType, Category } from '../types/database';

export default function AddTransactionScreen({ route, navigation }: any) {
    const editingTx = route.params?.transactionToEdit;

    const [title, setTitle] = useState(editingTx ? editingTx.title : '');
    const [amount, setAmount] = useState(editingTx ? editingTx.amount.toString() : '');
    const [type, setType] = useState<TransactionType>(editingTx ? editingTx.type : 'EXPENSE');
    const [date, setDate] = useState(editingTx ? new Date(editingTx.date) : new Date());
    const [selectedAccountId, setSelectedAccountId] = useState<number | null>(editingTx ? editingTx.account_id : null);
    const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(editingTx ? editingTx.category_id : null);
    
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [showDatePicker, setShowDatePicker] = useState(false);

    useFocusEffect(
        useCallback(() => {
            const loadFormData = async () => {
                const fetchedAccounts = await getAccounts();
                setAccounts(fetchedAccounts);
                if (fetchedAccounts.length > 0 && !selectedAccountId) setSelectedAccountId(fetchedAccounts[0].id);

                const fetchedCategories = await getCategories();
                setCategories(fetchedCategories);
            };
            loadFormData();
        }, [])
    );

    const handleSave = async () => {
        if (!title || !amount || !selectedAccountId) {
            Alert.alert('Error', 'Please fill in all required fields.');
            return;
        }
        const numericAmount = parseFloat(amount);
        if (isNaN(numericAmount) || numericAmount <= 0) return;

        try {
            if (editingTx) {
                await updateTransaction(editingTx.id, numericAmount, type, selectedAccountId, title, date.toISOString(), selectedCategoryId || undefined);
            } else {
                await addTransaction(numericAmount, type, selectedAccountId, title, selectedCategoryId || undefined);
            }
            navigation.goBack();
        } catch (error) {
            console.error(error);
        }
    };

    return (
        <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
            <SegmentedButtons
                value={type}
                onValueChange={(val) => setType(val as TransactionType)}
                buttons={[{ value: 'EXPENSE', label: 'Expense' }, { value: 'INCOME', label: 'Income' }]}
                style={styles.segmented}
            />

            <TextInput label="Transaction Title" value={title} onChangeText={setTitle} mode="outlined" style={styles.input} />
            <TextInput label="Amount" value={amount} onChangeText={setAmount} keyboardType="numeric" mode="outlined" left={<TextInput.Affix text="₹" />} style={styles.input} />

            <Text variant="titleMedium" style={styles.label}>Transaction Date:</Text>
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
                    onDismiss={() => setShowDatePicker(false)}
                />
            )}

            <Text variant="titleMedium" style={styles.label}>Select Account:</Text>
            <View style={styles.scrollWrapper}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipContainer}>
                    {accounts.map(acc => (
                        <Chip key={acc.id} selected={selectedAccountId === acc.id} onPress={() => setSelectedAccountId(acc.id)} style={styles.chip} showSelectedOverlay>
                            {acc.name}
                        </Chip>
                    ))}
                </ScrollView>
            </View>

            <View style={styles.headerRow}>
                <Text variant="titleMedium" style={styles.label}>Category (Optional):</Text>
                <Button mode="text" compact onPress={() => navigation.navigate('AddCategory')}>+ Add New</Button>
            </View>
            <View style={styles.scrollWrapper}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipContainer}>
                    {categories.map(cat => (
                        <Chip key={cat.id} selected={selectedCategoryId === cat.id} onPress={() => setSelectedCategoryId(cat.id)} style={styles.chip} showSelectedOverlay icon={cat.icon || undefined}>
                            {cat.name}
                        </Chip>
                    ))}
                </ScrollView>
            </View>

            <Button mode="contained" onPress={handleSave} style={styles.button}>
                {editingTx ? 'Update Transaction' : 'Save Transaction'}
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
    scrollWrapper: { marginBottom: 16 },
    chipContainer: { gap: 8, paddingVertical: 4 },
    chip: { marginRight: 8 },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    button: { marginTop: 10, paddingVertical: 6 },
    bottomPadding: { height: 60 }
});