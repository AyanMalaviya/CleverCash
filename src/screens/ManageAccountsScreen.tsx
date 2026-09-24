// src/screens/ManageAccountsScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Alert, Keyboard } from 'react-native';
import { List, Card, Text, FAB, IconButton, Divider, Dialog, Portal, TextInput as PaperInput, Button, SegmentedButtons } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { getAccounts, updateAccount, deleteAccount } from '../database/services';
import { Account, AccountType } from '../types/database';

export default function ManageAccountsScreen({ navigation }: any) {
    const [accounts, setAccounts] = useState<Account[]>([]);
    
    // UI State - Detached from Database
    const [isDialogVisible, setIsDialogVisible] = useState(false);
    const [editingAccount, setEditingAccount] = useState<Account | null>(null);
    const [editName, setEditName] = useState('');
    const [editBalance, setEditBalance] = useState('');
    const [editType, setEditType] = useState<AccountType>('CASH');
    const [isProcessing, setIsProcessing] = useState(false);

    // Fetches exactly ONCE when the screen comes into focus
    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadData = async () => {
                const fetched = await getAccounts();
                if (isActive) setAccounts(fetched);
            };
            loadData();
            return () => { isActive = false; };
        }, []) // <-- Empty array guarantees no random DB spam!
    );

    // Refresh helper after an action
    const refreshData = async () => {
        const fetched = await getAccounts();
        setAccounts(fetched);
    };

    const openEditDialog = (account: Account) => {
        setEditingAccount(account);
        setEditName(account.name);
        setEditType(account.type);
        setEditBalance(account.balance.toString());
        setIsDialogVisible(true);
    };

    const handleSaveEdit = async () => {
        Keyboard.dismiss();
        if (!editingAccount) return;
        if (!editName.trim()) {
            Alert.alert("Error", "Account name cannot be empty");
            return;
        }

        setIsProcessing(true);
        const safeBalance = isNaN(parseFloat(editBalance)) ? 0 : parseFloat(editBalance);

        try {
            await updateAccount(editingAccount.id, editName.trim(), editType, safeBalance);
            setIsDialogVisible(false);
            await refreshData();
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to update account");
        } finally {
            setIsProcessing(false);
        }
    };

    const handleDelete = (id: number) => {
        Alert.alert(
            "Delete Account",
            "Are you absolutely sure? This will permanently delete this account and ALL transactions attached to it.",
            [
                { text: "Cancel", style: "cancel" },
                { 
                    text: "Delete", 
                    style: "destructive", 
                    onPress: async () => {
                        try {
                            await deleteAccount(id);
                            await refreshData();
                        } catch (e: any) {
                            Alert.alert("Error", e.message || "Failed to delete account.");
                        }
                    }
                }
            ]
        );
    };

    return (
        <View style={styles.container}>
            <ScrollView showsVerticalScrollIndicator={false}>
                <Card style={styles.card}>
                    {accounts.length === 0 ? (
                        <Card.Content>
                            <Text variant="bodyMedium" style={styles.noDataText}>No accounts found.</Text>
                        </Card.Content>
                    ) : (
                        accounts.map((acc, index) => (
                            <View key={acc.id}>
                                <List.Item
                                    title={acc.name}
                                    description={`${acc.type} • ₹${acc.balance.toFixed(2)}`}
                                    left={props => (
                                        <List.Icon {...props} icon={acc.type === 'BANK' ? 'bank' : acc.type === 'CREDIT' ? 'credit-card' : 'cash'} color="#6200ee" />
                                    )}
                                    right={() => (
                                        <View style={styles.actionRow}>
                                            <IconButton icon="pencil-outline" iconColor="#6200ee" size={20} onPress={() => openEditDialog(acc)} disabled={isProcessing} />
                                            <IconButton icon="trash-can-outline" iconColor="#ff3b30" size={20} onPress={() => handleDelete(acc.id)} disabled={isProcessing} />
                                        </View>
                                    )}
                                />
                                {index < accounts.length - 1 && <Divider />}
                            </View>
                        ))
                    )}
                </Card>
            </ScrollView>

            <FAB icon="plus" style={styles.fab} onPress={() => navigation.navigate('AddAccount')} label="Add Account" />

            <Portal>
                <Dialog visible={isDialogVisible} onDismiss={() => !isProcessing && setIsDialogVisible(false)}>
                    <Dialog.Title>Edit Account</Dialog.Title>
                    <Dialog.Content>
                        <SegmentedButtons
                            value={editType}
                            onValueChange={(val) => setEditType(val as AccountType)}
                            buttons={[
                                { value: 'CASH', label: 'Cash' },
                                { value: 'BANK', label: 'Bank' },
                                { value: 'CREDIT', label: 'Credit' }
                            ]}
                            style={styles.dialogInput}
                            disabled={isProcessing}
                        />
                        <PaperInput 
                            label="Account Name" 
                            value={editName} 
                            onChangeText={setEditName} 
                            mode="outlined" 
                            style={styles.dialogInput} 
                            disabled={isProcessing}
                        />
                        <PaperInput 
                            label="Current Balance" 
                            value={editBalance} 
                            onChangeText={setEditBalance} 
                            keyboardType="numeric" 
                            mode="outlined" 
                            left={<PaperInput.Affix text="₹" />} 
                            disabled={isProcessing}
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setIsDialogVisible(false)} disabled={isProcessing}>Cancel</Button>
                        <Button mode="contained" onPress={handleSaveEdit} loading={isProcessing} disabled={isProcessing}>Save</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f5f5f5' },
    card: { margin: 16, backgroundColor: '#fff' },
    noDataText: { color: '#999', fontStyle: 'italic', textAlign: 'center', marginVertical: 20 },
    actionRow: { flexDirection: 'row', alignItems: 'center' },
    dialogInput: { marginBottom: 12 },
    fab: { position: 'absolute', margin: 16, right: 0, bottom: 0, backgroundColor: '#6200ee' }
});