// src/screens/AddRecurringScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Alert, ScrollView, Keyboard } from 'react-native';
import { TextInput, Button, SegmentedButtons, Text, Chip } from 'react-native-paper';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import { addRecurringTransaction, updateRecurringTransaction, getAccounts } from '../database/services';
import { Account } from '../types/database';

type FrequencyType = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export default function AddRecurringScreen({ route, navigation }: any) {
    const editingItem = route.params?.recurringToEdit;

    const [title, setTitle] = useState(editingItem ? editingItem.title : '');
    const [amount, setAmount] = useState(editingItem ? editingItem.amount.toString() : '');
    const [type, setType] = useState<'INCOME' | 'EXPENSE'>(editingItem ? editingItem.type : 'INCOME');
    const [frequency, setFrequency] = useState<FrequencyType>(editingItem ? editingItem.frequency : 'MONTHLY');
    
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [selectedAccountId, setSelectedAccountId] = useState<number | null>(editingItem ? editingItem.account_id : null);
    const [isSaving, setIsSaving] = useState(false);

    const [startDate, setStartDate] = useState(editingItem ? new Date(editingItem.next_due_date) : new Date());
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [showTimePicker, setShowTimePicker] = useState(false);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadFormData = async () => {
                const fetchedAccounts = await getAccounts();
                if (isActive) {
                    setAccounts(fetchedAccounts);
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
            Alert.alert('Error', 'Please fill in all fields.');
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
                await updateRecurringTransaction(
                    editingItem.id, numericAmount, type, selectedAccountId, title.trim(), frequency, startDate.toISOString()
                );
            } else {
                await addRecurringTransaction(
                    numericAmount, type, selectedAccountId, title.trim(), frequency, startDate.toISOString()
                );
            }
            setTimeout(() => { navigation.goBack(); }, 100);
        } catch (error: any) {
            console.error(error);
            setIsSaving(false);
            Alert.alert('Error', error.message || 'Failed to save automation.');
        }
    };

    const formattedDate = startDate.toLocaleDateString();
    const formattedTime = startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    return (
        <ScrollView style={styles.container} keyboardShouldPersistTaps="handled">
            <SegmentedButtons
                value={type}
                onValueChange={(val) => setType(val as 'INCOME' | 'EXPENSE')}
                buttons={[{ value: 'INCOME', label: 'Allowance/Income' }, { value: 'EXPENSE', label: 'Bill/Expense' }]}
                style={styles.segmented}
                disabled={isSaving}
            />

            <TextInput
                label="Title (e.g., Weekly Pocket Money)"
                value={title}
                onChangeText={setTitle}
                mode="outlined"
                style={styles.input}
                disabled={isSaving}
            />

            <TextInput
                label="Amount per cycle"
                value={amount}
                onChangeText={setAmount}
                keyboardType="numeric"
                mode="outlined"
                left={<TextInput.Affix text="₹" />}
                style={styles.input}
                disabled={isSaving}
            />

            <Text variant="titleMedium" style={styles.label}>Frequency:</Text>
            <SegmentedButtons
                value={frequency}
                onValueChange={(val) => setFrequency(val as FrequencyType)}
                buttons={[{ value: 'WEEKLY', label: 'Weekly' }, { value: 'MONTHLY', label: 'Monthly' }]}
                style={styles.segmented}
                disabled={isSaving}
            />

            <Text variant="titleMedium" style={[styles.label, { marginTop: 12 }]}>First Payment Date & Time:</Text>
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
                    onDismiss={() => setShowDatePicker(false)}
                />
            )}

            {showTimePicker && (
                <DateTimePicker
                    value={startDate}
                    mode="time"
                    display="default"
                    onValueChange={(event, selectedTime) => {
                        setShowTimePicker(false);
                        if (selectedTime) {
                            const newDate = new Date(startDate);
                            newDate.setHours(selectedTime.getHours(), selectedTime.getMinutes(), 0, 0);
                            setStartDate(newDate);
                        }
                    }}
                    onDismiss={() => setShowTimePicker(false)}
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
                        >
                            {acc.name}
                        </Chip>
                    ))}
                </ScrollView>
            </View>

            <Button mode="contained" onPress={handleSave} style={styles.button} loading={isSaving} disabled={isSaving}>
                {isSaving ? 'Processing...' : editingItem ? 'Update Automation' : 'Activate Automation'}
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
    chip: { marginRight: 8 },
    button: { marginTop: 10, paddingVertical: 6 },
    bottomPadding: { height: 40 }
});