// src/screens/AddTransferScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Alert, ScrollView, Keyboard } from 'react-native';
import { TextInput, Button, Text, Chip, HelperText, Card, Divider } from 'react-native-paper';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import { getAccounts, addTransfer, updateTransfer } from '../database/services';
import { Account } from '../types/database';
import { posthog } from '../config/posthog';
import { MaterialCommunityIcons } from '@expo/vector-icons';

export default function AddTransferScreen({ route, navigation }: any) {
    const editingTransfer = route.params?.transferToEdit;

    const [title, setTitle] = useState(editingTransfer ? editingTransfer.title : 'Account Transfer');
    const [amount, setAmount] = useState(editingTransfer ? editingTransfer.amount.toString() : '');
    const [date, setDate] = useState(editingTransfer && editingTransfer.date ? new Date(editingTransfer.date) : new Date());
    const [notes, setNotes] = useState(editingTransfer ? (editingTransfer.notes || '') : ''); // --- NEW: Notes State ---
    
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
        const finalNotes = notes.trim() || null;
        try {
            if (editingTransfer) {
                // Assuming updateTransfer accepts notes in your DB logic. If not, you can safely pass it once you update your services.
                await updateTransfer(editingTransfer.id, numericAmount, fromAccountId!, toAccountId!, title.trim(), date.toISOString());
            } else {
                await addTransfer(numericAmount, fromAccountId!, toAccountId!, title.trim(), finalNotes);
            }
            posthog?.capture('funds_transfer_saved', {
                action: editingTransfer ? 'updated' : 'created',
                has_notes: Boolean(finalNotes)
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
        <ScrollView style={styles.container} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            
            {/* Amount & Date Card */}
            <Card style={styles.formCard}>
                <Card.Content style={{ gap: 16 }}>
                    <TextInput 
                        label="Transfer Amount" 
                        value={amount} onChangeText={setAmount} 
                        keyboardType="numeric" mode="outlined" 
                        left={<TextInput.Affix text="₹" />} 
                        activeOutlineColor="#6200ee"
                        disabled={isSaving}
                        style={{ fontSize: 24, fontWeight: 'bold' }}
                    />

                    <Button 
                        mode="outlined" icon="calendar" 
                        onPress={() => { Keyboard.dismiss(); setShowDatePicker(true); }} 
                        textColor="#333" style={{ borderColor: '#ccc', borderRadius: 8, paddingVertical: 4 }}
                        disabled={isSaving}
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

            {/* Visual Account Routing */}
            <View style={styles.routingContainer}>
                
                {/* FROM Section */}
                <View style={styles.routingBox}>
                    <Text variant="labelMedium" style={{ color: '#d32f2f', fontWeight: 'bold', marginBottom: 8 }}>FROM ACCOUNT</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
                        {accounts.map(acc => {
                            const isSelected = fromAccountId === acc.id;
                            const isDisabled = toAccountId === acc.id || isSaving; 
                            return (
                                <Chip 
                                    key={acc.id} selected={isSelected} disabled={isDisabled}
                                    onPress={() => { Keyboard.dismiss(); setFromAccountId(acc.id); }} 
                                    style={[styles.gridChip, isSelected && { backgroundColor: '#d32f2f' }]} 
                                    showSelectedOverlay textStyle={[styles.chipText, isSelected && { color: '#fff', fontWeight: 'bold' }]}
                                >
                                    {acc.name}
                                </Chip>
                            );
                        })}
                    </ScrollView>
                </View>

                {/* Arrow Divider */}
                <View style={styles.arrowDivider}>
                    <MaterialCommunityIcons name="arrow-down-circle" size={32} color="#ccc" />
                </View>

                {/* TO Section */}
                <View style={styles.routingBox}>
                    <Text variant="labelMedium" style={{ color: '#2e7d32', fontWeight: 'bold', marginBottom: 8 }}>TO ACCOUNT</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
                        {accounts.map(acc => {
                            const isSelected = toAccountId === acc.id;
                            const isDisabled = fromAccountId === acc.id || isSaving; 
                            return (
                                <Chip 
                                    key={acc.id} selected={isSelected} disabled={isDisabled}
                                    onPress={() => { Keyboard.dismiss(); setToAccountId(acc.id); }} 
                                    style={[styles.gridChip, isSelected && { backgroundColor: '#34c759' }]} 
                                    showSelectedOverlay textStyle={[styles.chipText, isSelected && { color: '#fff', fontWeight: 'bold' }]}
                                >
                                    {acc.name}
                                </Chip>
                            );
                        })}
                    </ScrollView>
                </View>

            </View>

            {/* Title & Notes Card */}
            <Card style={styles.formCard}>
                <Card.Content style={{ gap: 16 }}>
                    <TextInput 
                        label="Transfer Title" 
                        value={title} onChangeText={setTitle} 
                        mode="outlined" activeOutlineColor="#ccc"
                        disabled={isSaving} 
                    />
                    
                    <TextInput 
                        label="Internal Notes (Optional)" 
                        value={notes} onChangeText={setNotes} 
                        mode="outlined" multiline numberOfLines={3}
                        activeOutlineColor="#ccc"
                        placeholder="Add context to this transfer..."
                        disabled={isSaving}
                    />
                </Card.Content>
            </Card>

            <Button 
                mode="contained" 
                onPress={handleSave} 
                style={styles.button}
                buttonColor="#6200ee"
                loading={isSaving}
                disabled={isSaving} 
            >
                {isSaving ? 'Processing Transfer...' : (editingTransfer ? 'Update Transfer' : 'Complete Transfer')}
            </Button>
            
            <View style={{ height: 60 }} />
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: '#f5f5f5' },
    formCard: { backgroundColor: '#fff', borderRadius: 16, marginBottom: 20, elevation: 1 },
    
    routingContainer: { marginBottom: 20 },
    routingBox: { backgroundColor: '#fff', padding: 16, borderRadius: 16, elevation: 1 },
    arrowDivider: { alignItems: 'center', marginVertical: -12, zIndex: 10 },
    
    gridChip: { backgroundColor: '#e0e0e0' },
    chipText: { fontSize: 13 },
    button: { paddingVertical: 8, borderRadius: 12 },
});