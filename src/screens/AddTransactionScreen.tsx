// src/screens/AddTransactionScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Alert, ScrollView, Keyboard, Image } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { TextInput, Button, SegmentedButtons, Text, Chip, HelperText, IconButton, Card, Divider } from 'react-native-paper';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import { addTransaction, updateTransaction, getAccounts, getCategories } from '../database/services';
import { guessCategoryWithAI } from '../services/aiService';
import { Account, TransactionType, Category } from '../types/database';
import { posthog } from '../config/posthog';
import { MaterialCommunityIcons } from '@expo/vector-icons';

export default function AddTransactionScreen({ route, navigation }: any) {
    const editingTx = route.params?.transactionToEdit;

    const [title, setTitle] = useState(editingTx ? editingTx.title : '');
    const [amount, setAmount] = useState(editingTx ? editingTx.amount.toString() : '');
    const [type, setType] = useState<TransactionType>(editingTx ? editingTx.type : 'EXPENSE');
    const [date, setDate] = useState(editingTx ? new Date(editingTx.date) : new Date());
    const [notes, setNotes] = useState(editingTx ? (editingTx.notes || '') : ''); // --- NEW: Notes State ---
    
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
            mediaTypes: ['images'], // --- FIXED: Expo SDK 50+ Array Format ---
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
        const finalNotes = notes.trim() || null; // Capture notes cleanly

        const executeDatabaseWrite = async (finalCategoryId: number | null) => {
            try {
                if (editingTx) {
                    await updateTransaction(
                        editingTx.id, numericAmount, type, selectedAccountId, title.trim(), date.toISOString(), finalCategoryId, imageUri
                    );
                    // Update notes if your service supports it (ensure updateTransaction accepts notes if needed)
                } else {
                    await addTransaction(
                        numericAmount, type, selectedAccountId, title.trim(), finalCategoryId, finalNotes // Passed notes to DB
                    );
                }
                posthog?.capture('ledger_transaction_saved', {
                    action: editingTx ? 'updated' : 'created',
                    transaction_type: type,
                    category_assignment: selectedCategoryId ? 'manual' : 'ai',
                    has_receipt: Boolean(imageUri),
                    has_notes: Boolean(finalNotes)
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
        setTimeout(() => { navigation.navigate(screenName); }, 50);
    };

    return (
        <ScrollView style={styles.container} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            
            {/* Premium Header Type Selector */}
            <View style={{ marginBottom: 24, marginTop: 8 }}>
                <SegmentedButtons
                    value={type}
                    onValueChange={(val) => setType(val as TransactionType)}
                    buttons={[
                        { value: 'EXPENSE', label: 'Expense', checkedColor: '#fff', style: type === 'EXPENSE' ? { backgroundColor: '#ff3b30' } : {} },
                        { value: 'INCOME', label: 'Income', checkedColor: '#fff', style: type === 'INCOME' ? { backgroundColor: '#34c759' } : {} }
                    ]}
                    disabled={isSaving || isLoadingData}
                />
            </View>

            <Card style={styles.formCard}>
                <Card.Content style={{ gap: 16 }}>
                    <TextInput 
                        label="Title (e.g. Starbucks, Salary)" 
                        value={title} onChangeText={setTitle} 
                        mode="outlined" activeOutlineColor={type === 'EXPENSE' ? '#ff3b30' : '#34c759'}
                        disabled={isSaving || isLoadingData}
                    />
                    
                    <TextInput 
                        label="Amount" 
                        value={amount} onChangeText={setAmount} 
                        keyboardType="numeric" 
                        mode="outlined" activeOutlineColor={type === 'EXPENSE' ? '#ff3b30' : '#34c759'}
                        left={<TextInput.Affix text="₹" />} 
                        disabled={isSaving || isLoadingData}
                        style={{ fontSize: 24, fontWeight: 'bold' }}
                    />

                    <Button 
                        mode="outlined" icon="calendar" 
                        onPress={() => { Keyboard.dismiss(); setShowDatePicker(true); }} 
                        textColor="#333" style={{ borderColor: '#ccc', borderRadius: 8, paddingVertical: 4 }}
                        disabled={isSaving || isLoadingData}
                    >
                        {date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                    </Button>
                </Card.Content>
            </Card>
            
            {showDatePicker && (
                <DateTimePicker 
                    value={date} mode="date" display="default" 
                    onValueChange={(event, selectedDate) => { setShowDatePicker(false); if (selectedDate) setDate(selectedDate); }} 
                />
            )}

            {/* Account Selection */}
            <View style={styles.sectionContainer}>
                <View style={styles.headerRow}>
                    <Text variant="titleMedium" style={styles.label}>Account</Text>
                    <Button mode="text" compact onPress={() => navigateSafely('AddAccount')} textColor="#6200ee" disabled={isSaving}>+ New</Button>
                </View>
                
                {accounts.length === 0 && !isLoadingData ? (
                    <HelperText type="error" visible={true}>No accounts found.</HelperText>
                ) : (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
                        {accounts.map(acc => {
                            const isSelected = selectedAccountId === acc.id;
                            return (
                                <Chip 
                                    key={acc.id} selected={isSelected} 
                                    onPress={() => { Keyboard.dismiss(); setSelectedAccountId(acc.id); }} 
                                    style={[styles.gridChip, isSelected && { backgroundColor: '#6200ee' }]} 
                                    showSelectedOverlay
                                    textStyle={[styles.chipText, isSelected && { color: '#fff', fontWeight: 'bold' }]}
                                    disabled={isSaving}
                                >
                                    {acc.name}
                                </Chip>
                            );
                        })}
                    </ScrollView>
                )}
            </View>

            {/* Category Selection */}
            <View style={styles.sectionContainer}>
                <View style={styles.headerRow}>
                    <Text variant="titleMedium" style={styles.label}>Category <Text style={{color: '#999', fontSize: 12}}>(Auto AI if empty)</Text></Text>
                    <Button mode="text" compact onPress={() => navigateSafely('AddCategory')} textColor="#6200ee" disabled={isSaving}>+ New</Button>
                </View>
                
                {categories.length === 0 && !isLoadingData ? (
                    <HelperText type="info" visible={true}>No categories found.</HelperText>
                ) : (
                    <View style={styles.wrapContainer}>
                        {categories.map(cat => {
                            const isSelected = selectedCategoryId === cat.id;
                            return (
                                <Chip 
                                    key={cat.id} selected={isSelected} 
                                    onPress={() => { Keyboard.dismiss(); setSelectedCategoryId(isSelected ? null : cat.id); }} 
                                    style={[styles.gridChip, isSelected && { backgroundColor: cat.color || '#6200ee' }]} 
                                    showSelectedOverlay 
                                    icon={cat.icon || undefined}
                                    textStyle={[styles.chipText, isSelected && { color: '#fff', fontWeight: 'bold' }]}
                                    disabled={isSaving}
                                >
                                    {cat.name}
                                </Chip>
                            );
                        })}
                    </View>
                )}
            </View>

            {/* Notes & Receipt */}
            <Card style={styles.formCard}>
                <Card.Content style={{ gap: 16 }}>
                    <TextInput 
                        label="Notes (Optional)" 
                        value={notes} onChangeText={setNotes} 
                        mode="outlined" multiline numberOfLines={3}
                        activeOutlineColor="#ccc"
                        placeholder="Add context to this transaction..."
                        disabled={isSaving}
                    />
                    
                    <Divider />
                    
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text variant="labelLarge" style={{ color: '#555' }}>Attached Receipt</Text>
                        <Button mode="outlined" compact icon="camera" onPress={pickImage} disabled={isSaving} style={{ borderColor: '#ccc' }} textColor="#555">
                            {imageUri ? 'Change' : 'Upload'}
                        </Button>
                    </View>

                    {imageUri && (
                        <View style={{ position: 'relative', marginTop: 8 }}>
                            <Image source={{ uri: imageUri }} style={{ width: '100%', height: 180, borderRadius: 12, backgroundColor: '#f0f0f0' }} resizeMode="cover" />
                            <IconButton 
                                icon="close-circle" iconColor="#ff3b30" size={26} 
                                style={{ position: 'absolute', top: -10, right: -10, backgroundColor: '#fff', elevation: 2 }} 
                                onPress={() => setImageUri(null)} 
                            />
                        </View>
                    )}
                </Card.Content>
            </Card>

            <Button 
                mode="contained" 
                onPress={handleSave} 
                style={[styles.button, { backgroundColor: type === 'EXPENSE' ? '#ff3b30' : '#34c759' }]}
                loading={isSaving || isLoadingData}
                disabled={isSaving || isLoadingData || accounts.length === 0} 
            >
                {isSaving ? 'Processing...' : editingTx ? 'Save Changes' : 'Save Transaction'}
            </Button>
            
            <View style={{ height: 60 }} />
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: '#f5f5f5' },
    formCard: { backgroundColor: '#fff', borderRadius: 16, marginBottom: 20, elevation: 1 },
    sectionContainer: { marginBottom: 20 },
    label: { color: '#333', fontWeight: 'bold' },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    gridChip: { backgroundColor: '#e0e0e0', margin: 4 },
    wrapContainer: { flexDirection: 'row', flexWrap: 'wrap', marginTop: -4, marginLeft: -4 },
    chipText: { fontSize: 13 },
    button: { marginTop: 8, paddingVertical: 8, borderRadius: 12 },
});