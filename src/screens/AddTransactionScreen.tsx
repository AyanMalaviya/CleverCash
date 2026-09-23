import React, { useState, useCallback } from 'react'; // Replaced useEffect with useCallback
import { View, StyleSheet, Alert, ScrollView } from 'react-native';
import { TextInput, Button, SegmentedButtons, Text, HelperText, Chip } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native'; // Added useFocusEffect
import { addTransaction, getAccounts, getCategories } from '../database/services';
import { Account, TransactionType, Category } from '../types/database';

export default function AddTransactionScreen({ navigation }: any) {
    const [title, setTitle] = useState('');
    const [amount, setAmount] = useState('');
    const [type, setType] = useState<TransactionType>('EXPENSE');
    
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [selectedAccountId, setSelectedAccountId] = useState<number | null>(null);
    
    // New Category States
    const [categories, setCategories] = useState<Category[]>([]);
    const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
    
    useFocusEffect(
            useCallback(() => {
                const loadFormData = async () => {
                    const fetchedAccounts = await getAccounts();
                    setAccounts(fetchedAccounts);
                    if (fetchedAccounts.length > 0 && !selectedAccountId) {
                        setSelectedAccountId(fetchedAccounts[0].id);
                    }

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
        if (isNaN(numericAmount) || numericAmount <= 0) {
            Alert.alert('Error', 'Please enter a valid amount.');
            return;
        }

        try {
            // Updated to pass selectedCategoryId as the 5th argument
            await addTransaction(numericAmount, type, selectedAccountId, title, selectedCategoryId || undefined);
            navigation.goBack();
        } catch (error) {
            Alert.alert('Database Error', 'Failed to save transaction.');
            console.error(error);
        }
    };

    return (
        <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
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
                left={<TextInput.Affix text="₹" />} // Updated to INR
                style={styles.input}
            />

            {/* Account Selector */}
            <Text variant="titleMedium" style={styles.label}>Select Account:</Text>
            <View style={styles.scrollWrapper}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipContainer}>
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
            {accounts.length === 0 && <HelperText type="error">No accounts found. Please create one first.</HelperText>}


            {/* Category Selector */}
            <View style={styles.headerRow}>
                <Text variant="titleMedium" style={styles.label}>Category (Optional):</Text>
                <Button mode="text" compact onPress={() => navigation.navigate('AddCategory')}>
                    + Add New
                </Button>
            </View>
            
            <View style={styles.scrollWrapper}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipContainer}>
                    {categories.map(cat => (
                        <Chip
                            key={cat.id}
                            selected={selectedCategoryId === cat.id}
                            onPress={() => setSelectedCategoryId(cat.id)}
                            style={styles.chip}
                            showSelectedOverlay
                            icon={cat.icon || undefined}
                        >
                            {cat.name}
                        </Chip>
                    ))}
                </ScrollView>
            </View>

            <Button 
                mode="contained" 
                onPress={handleSave} 
                style={styles.button}
                disabled={accounts.length === 0}
            >
                Save Transaction
            </Button>
        </ScrollView>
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
    button: { marginTop: 16, marginBottom: 40, paddingVertical: 6 },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
});