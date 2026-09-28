// src/screens/AddTransactionScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Alert, ScrollView, Keyboard, Image } from 'react-native'; // Added Image
import * as ImagePicker from 'expo-image-picker';
import { TextInput, Button, SegmentedButtons, Text, Chip, HelperText, IconButton } from 'react-native-paper';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import { addTransaction, updateTransaction, getAccounts, getCategories } from '../database/services';
import { guessCategoryWithAI } from '../services/aiService';
import { Account, TransactionType, Category } from '../types/database';
import { posthog } from '../config/posthog';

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
    const [isLoadingData, setIsLoadingData] = useState(true);

    const [imageUri, setImageUri] = useState<string | null>(editingTx?.image_uri || null);
    const pickImage = async () => {
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            allowsEditing: true,
            quality: 0.3,
        });

        if (!result.canceled) {
            setImageUri(result.assets[0].uri);
        }
    };

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            
            const loadDataOnce = async () => {
                setIsLoadingData(true);
                try {
                    const fetchedAccounts = await getAccounts();
                    const fetchedCategories = await getCategories();
                    
                    if (isActive) {
                        setAccounts(fetchedAccounts);
                        setCategories(fetchedCategories);
                        if (fetchedAccounts.length > 0 && !selectedAccountId) {
                            setSelectedAccountId(fetchedAccounts[0].id);
                        }
                    }
                } catch (error) {
                    console.error("Failed to load screen data:", error);
                } finally {
                    if (isActive) setIsLoadingData(false);
                }
            };
            
            loadDataOnce();
            return () => { isActive = false; };
        }, []) 
    );

    const handleSave = async () => {
        Keyboard.dismiss(); 

        if (!title.trim() || !amount || !selectedAccountId) {
            Alert.alert('Missing Info', 'Please fill in a title, amount, and select an account.');
            return;
        }

        const numericAmount = parseFloat(amount);
        if (isNaN(numericAmount) || numericAmount <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid number greater than zero.');
            return;
        }

        setIsSaving(true);

        const executeDatabaseWrite = async (finalCategoryId: number | null) => {
            try {
                if (editingTx) {
                    await updateTransaction(
                        editingTx.id, numericAmount, type, selectedAccountId, title.trim(), date.toISOString(), finalCategoryId, imageUri
                    );
                } else {
                    await addTransaction(
                        numericAmount, type, selectedAccountId, title.trim(), finalCategoryId, imageUri
                    );
                }
                posthog?.capture('ledger_transaction_saved', {
                    action: editingTx ? 'updated' : 'created',
                    transaction_type: type,
                    category_assignment: selectedCategoryId ? 'manual' : 'ai',
                    has_receipt: Boolean(imageUri),
                });
                navigation.goBack();
            } catch (error: any) {
                console.error("Save Error:", error);
                Alert.alert('Database Error', 'Failed to save transaction. Please try again.');
                setIsSaving(false);
            }
        };

        if (selectedCategoryId) {
            await executeDatabaseWrite(selectedCategoryId);
            return;
        }

        const aiGuessedId = await guessCategoryWithAI(title, categories);
        await executeDatabaseWrite(aiGuessedId); 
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
                disabled={isSaving || isLoadingData}
            />

            <TextInput 
                label="Transaction Title (e.g. Dominos, Uber)" 
                value={title} 
                onChangeText={setTitle} 
                mode="outlined" 
                style={styles.input} 
                disabled={isSaving || isLoadingData}
            />
            
            <TextInput 
                label="Amount" 
                value={amount} 
                onChangeText={setAmount} 
                keyboardType="numeric" 
                mode="outlined" 
                left={<TextInput.Affix text="₹" />} 
                style={styles.input} 
                disabled={isSaving || isLoadingData}
            />

            <Text variant="titleMedium" style={styles.label}>Transaction Date:</Text>
            <Button 
                mode="outlined" 
                icon="calendar" 
                onPress={() => { Keyboard.dismiss(); setShowDatePicker(true); }} 
                style={styles.dateBtn}
                disabled={isSaving || isLoadingData}
            >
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

            <View style={styles.headerRow}>
                <Text variant="titleMedium" style={styles.label}>Select Account:</Text>
                <Button 
                    mode="text" 
                    compact 
                    onPress={() => navigateSafely('AddAccount')}
                    disabled={isSaving}
                >
                    + Add Account
                </Button>
            </View>
            
            {accounts.length === 0 && !isLoadingData ? (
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
                                disabled={isSaving}
                            >
                                {acc.name}
                            </Chip>
                        );
                    })}
                </View>
            )}

            <View style={styles.headerRow}>
                <Text variant="titleMedium" style={styles.label}>Category (Optional):</Text>
                <Button 
                    mode="text" 
                    compact 
                    onPress={() => navigateSafely('AddCategory')}
                    disabled={isSaving}
                >
                    + Add Category
                </Button>
            </View>
            
            <Text variant="bodySmall" style={styles.aiWarning}>
                Note: If left empty, AI will attempt to auto-categorize this transaction upon saving.
            </Text>
            
            {categories.length === 0 && !isLoadingData ? (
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
                                disabled={isSaving}
                            >
                                {cat.name}
                            </Chip>
                        );
                    })}
                </View>
            )}

            {/* --- NEW: Image Picker UI --- */}
            <View style={styles.headerRow}>
                <Text variant="titleMedium" style={styles.label}>Receipt/Bill (Optional):</Text>
                <Button mode="text" compact icon="camera" onPress={pickImage} disabled={isSaving}>
                    {imageUri ? 'Change Bill' : '+ Add Bill'}
                </Button>
            </View>

            {imageUri && (
                <View style={{ position: 'relative', marginBottom: 20 }}>
                    <Image source={{ uri: imageUri }} style={{ width: '100%', height: 150, borderRadius: 8 }} resizeMode="cover" />
                    <IconButton 
                        icon="close-circle" iconColor="#ff3b30" size={24} 
                        style={{ position: 'absolute', top: 0, right: 0, backgroundColor: 'rgba(255,255,255,0.8)' }} 
                        onPress={() => setImageUri(null)} 
                    />
                </View>
            )}

            <Button 
                mode="contained" 
                onPress={handleSave} 
                style={styles.button}
                loading={isSaving || isLoadingData}
                disabled={isSaving || isLoadingData || accounts.length === 0} 
            >
                {isSaving ? 'Saving...' : editingTx ? 'Update Transaction' : 'Save Transaction'}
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