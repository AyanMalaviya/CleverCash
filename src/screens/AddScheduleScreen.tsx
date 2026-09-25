// src/screens/AddScheduleScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Alert, ScrollView, Keyboard, Linking } from 'react-native';
import { TextInput as PaperInput, Button, SegmentedButtons, Text, Chip } from 'react-native-paper';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import * as Notifications from 'expo-notifications';
import { MaterialCommunityIcons } from '@expo/vector-icons';

// --- NEW: Imported getCategories ---
import { addScheduledPayment, updateScheduledPayment, getAccounts, getCategories } from '../database/services';
import { Account, Category } from '../types/database';

type FrequencyType = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'ONCE';

export default function AddScheduleScreen({ route, navigation }: any) {
    const editingItem = route.params?.scheduleToEdit;

    const [title, setTitle] = useState(editingItem ? editingItem.title : '');
    const [amount, setAmount] = useState(editingItem ? editingItem.amount.toString() : '');
    const [type, setType] = useState<'INCOME' | 'EXPENSE'>(editingItem ? editingItem.type : 'EXPENSE');
    const [frequency, setFrequency] = useState<FrequencyType>(editingItem ? editingItem.frequency : 'MONTHLY');
    
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [selectedAccountId, setSelectedAccountId] = useState<number | null>(editingItem ? editingItem.account_id : null);
    
    // --- NEW: Category State ---
    const [categories, setCategories] = useState<Category[]>([]);
    const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(editingItem ? editingItem.category_id : null);
    
    const [isSaving, setIsSaving] = useState(false);
    const [startDate, setStartDate] = useState(editingItem ? new Date(editingItem.next_due_date) : new Date());
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [showTimePicker, setShowTimePicker] = useState(false);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadFormData = async () => {
                const fetchedAccounts = await getAccounts();
                const fetchedCategories = await getCategories(); // Fetch Categories!
                
                if (isActive) {
                    setAccounts(fetchedAccounts);
                    setCategories(fetchedCategories);
                    if (fetchedAccounts.length > 0 && !selectedAccountId) setSelectedAccountId(fetchedAccounts[0].id);
                }
            };
            loadFormData();
            return () => { isActive = false; };
        }, [])
    );

    const handleSave = async () => {
        Keyboard.dismiss();
        if (!title.trim() || !amount || !selectedAccountId) {
            Alert.alert('Error', 'Please fill in Title, Amount, and Account.');
            return;
        }

        const numericAmount = parseFloat(amount);
        if (isNaN(numericAmount) || numericAmount <= 0) {
            Alert.alert('Error', 'Please enter a valid amount.');
            return;
        }

        setIsSaving(true);
        try {
            if (editingItem) {
                // FIXED: Moved selectedCategoryId to the very end!
                await updateScheduledPayment(
                    editingItem.id, numericAmount, type, selectedAccountId, title.trim(), frequency, startDate.toISOString(), null, editingItem.is_active, selectedCategoryId
                );
            } else {
                // FIXED: Moved selectedCategoryId to the very end!
                await addScheduledPayment(
                    numericAmount, type, selectedAccountId, title.trim(), frequency, startDate.toISOString(), selectedCategoryId
                );
            }
            
            // Check native notifications
            const { status: existingStatus } = await Notifications.getPermissionsAsync();
            let finalStatus = existingStatus;
            if (existingStatus !== 'granted') {
                const { status } = await Notifications.requestPermissionsAsync();
                finalStatus = status;
            }

            if (finalStatus !== 'granted') {
                setIsSaving(false);
                Alert.alert(
                    "Schedule Saved!",
                    "Your notifications are disabled. You will NOT receive an alarm for this payment unless you enable them.",
                    [
                        { text: "Skip", onPress: () => navigation.goBack() },
                        { text: "Fix in Settings", onPress: () => {
                            Linking.openSettings();
                            navigation.goBack();
                        }}
                    ]
                );
            } else {
                setTimeout(() => { navigation.goBack(); }, 100);
            }
        } catch (error: any) {
            console.error(error);
            setIsSaving(false);
            Alert.alert('Error', error.message || 'Failed to save schedule.');
        }
    };

    const formattedDate = startDate.toLocaleDateString();
    const formattedTime = startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    // --- NEW: Filter categories based on Income/Expense toggle ---
    const filteredCategories = categories.filter(c => c.type === type);

    return (
        <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
            <SegmentedButtons
                value={type}
                onValueChange={(val) => {
                    setType(val as 'INCOME' | 'EXPENSE');
                    setSelectedCategoryId(null); // Reset category when type changes
                }}
                buttons={[
                    { value: 'INCOME', label: 'Income', disabled: isSaving }, 
                    { value: 'EXPENSE', label: 'Expense', disabled: isSaving }
                ]}
                style={styles.segmented}
            />

            <PaperInput
                label="Title (e.g., Rent, Salary)"
                value={title}
                onChangeText={setTitle}
                mode="outlined"
                style={styles.input}
                disabled={isSaving}
            />

            <PaperInput
                label="Amount per cycle (₹)"
                value={amount}
                onChangeText={setAmount}
                keyboardType="numeric"
                mode="outlined"
                style={styles.input}
                disabled={isSaving}
            />

            <Text variant="titleMedium" style={styles.label}>Frequency:</Text>
            <SegmentedButtons
                value={frequency}
                onValueChange={(val) => setFrequency(val as FrequencyType)}
                buttons={[
                    { value: 'ONCE', label: 'One-Time', disabled: isSaving }, 
                    { value: 'WEEKLY', label: 'Weekly', disabled: isSaving }, 
                    { value: 'MONTHLY', label: 'Monthly', disabled: isSaving }
                ]}
                style={styles.segmented}
            />

            <Text variant="titleMedium" style={[styles.label, { marginTop: 12 }]}>First Alert Date & Time:</Text>
            <View style={styles.dateTimeRow}>
                <Button mode="outlined" icon="calendar" onPress={() => !isSaving && setShowDatePicker(true)} style={styles.dateTimeBtn} disabled={isSaving}>
                    {formattedDate}
                </Button>
                <Button mode="outlined" icon="clock-outline" onPress={() => !isSaving && setShowTimePicker(true)} style={styles.dateTimeBtn} disabled={isSaving}>
                    {formattedTime}
                </Button>
            </View>

            {showDatePicker && (
                <DateTimePicker
                    value={startDate}
                    mode="date"
                    display="default"
                    onValueChange={(event, selectedDate) => {
                        setShowDatePicker(false);
                        if (selectedDate) {
                            const newDate = new Date(startDate);
                            newDate.setFullYear(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
                            setStartDate(newDate);
                        }
                    }}
                />
            )}

            {showTimePicker && (
                <DateTimePicker
                    value={startDate}
                    mode="time"
                    display="default"
                    onValueChange={(event, selectedDate) => {
                        setShowTimePicker(false);
                        if (selectedDate) {
                            const newDate = new Date(startDate);
                            newDate.setHours(selectedDate.getHours(), selectedDate.getMinutes(), 0, 0);
                            setStartDate(newDate);
                        }
                    }}
                />
            )}

            <Text variant="titleMedium" style={[styles.label, { marginTop: 12 }]}>Destination Account:</Text>
            <View style={styles.scrollWrapper}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipContainer}>
                    {accounts.map(acc => (
                        <Chip
                            key={acc.id}
                            selected={selectedAccountId === acc.id}
                            onPress={() => setSelectedAccountId(acc.id)}
                            style={styles.chip}
                            showSelectedOverlay
                            disabled={isSaving}
                            icon={acc.type === 'BANK' ? 'bank' : 'cash'}
                        >
                            {acc.name}
                        </Chip>
                    ))}
                </ScrollView>
            </View>

            {/* --- NEW: Category Selection UI --- */}
            <Text variant="titleMedium" style={styles.label}>Category (Optional):</Text>
            <View style={styles.scrollWrapper}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipContainer}>
                    <Chip
                        selected={selectedCategoryId === null}
                        onPress={() => setSelectedCategoryId(null)}
                        style={styles.chip}
                        showSelectedOverlay
                        disabled={isSaving}
                    >
                        None
                    </Chip>
                    {filteredCategories.map(cat => (
                        <Chip
                            key={cat.id}
                            selected={selectedCategoryId === cat.id}
                            onPress={() => setSelectedCategoryId(cat.id)}
                            style={styles.chip}
                            showSelectedOverlay
                            disabled={isSaving}
                            icon={() => <MaterialCommunityIcons name={cat.icon as any} size={16} color={selectedCategoryId === cat.id ? '#6200ee' : '#666'} />}
                        >
                            {cat.name}
                        </Chip>
                    ))}
                </ScrollView>
            </View>

            <Button mode="contained" onPress={handleSave} style={styles.button} loading={isSaving} disabled={isSaving}>
                {isSaving ? 'Processing...' : editingItem ? 'Update Schedule' : 'Save Schedule'}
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
    dateTimeRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
    dateTimeBtn: { flex: 1, backgroundColor: '#fff' },
    scrollWrapper: { marginBottom: 16 },
    chipContainer: { gap: 8, paddingVertical: 4 },
    chip: { marginRight: 8, backgroundColor: '#e0e0e0' },
    button: { marginTop: 10, paddingVertical: 6 },
    bottomPadding: { height: 40 }
});