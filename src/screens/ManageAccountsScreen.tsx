// src/screens/ManageAccountsScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Alert, Keyboard } from 'react-native';
import { List, Card, Text, FAB, IconButton, Divider, Dialog, Portal, TextInput as PaperInput, Button, SegmentedButtons } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { getAccounts, updateAccount, deleteAccount } from '../database/services';
import { Account, AccountType } from '../types/database';
import { posthog } from '../config/posthog';

// --- NEW: Isolated component to prevent typing lag and cursor jumping ---
const EditAccountDialog = ({ 
    visible, account, onDismiss, onSave 
}: { 
    visible: boolean, account: Account | null, onDismiss: () => void, onSave: (name: string, type: AccountType, balance: number) => Promise<void> 
}) => {
    // Local state isolated from the main screen!
    const [name, setName] = useState('');
    const [type, setType] = useState<AccountType>('CASH');
    const [balance, setBalance] = useState('');
    const [isProcessing, setIsProcessing] = useState(false);

    // When the dialog opens, load the account data
    React.useEffect(() => {
        if (account && visible) {
            setName(account.name);
            setType(account.type);
            setBalance(account.balance.toString());
            setIsProcessing(false);
        }
    }, [account, visible]);

    const handleSave = async () => {
        Keyboard.dismiss();
        if (!name.trim()) {
            Alert.alert("Error", "Account name cannot be empty");
            return;
        }
        setIsProcessing(true);
        const safeBalance = isNaN(parseFloat(balance)) ? 0 : parseFloat(balance);
        await onSave(name.trim(), type, safeBalance);
        setIsProcessing(false);
    };

    return (
        <Portal>
            <Dialog visible={visible} onDismiss={() => !isProcessing && onDismiss()}>
                <Dialog.Title>Edit Account</Dialog.Title>
                <Dialog.Content>
                    <SegmentedButtons
                        value={type}
                        onValueChange={(val) => setType(val as AccountType)}
                        buttons={[
                            { value: 'CASH', label: 'Cash' },
                            { value: 'BANK', label: 'Bank' },
                            { value: 'CREDIT', label: 'Credit' },
                            { value: 'IOU', label: 'Friend/IOU' }
                        ]}
                        style={styles.dialogInput}
                        density="small"
                    />
                    <PaperInput 
                        label="Account Name" 
                        value={name} 
                        onChangeText={setName} 
                        mode="outlined" 
                        style={styles.dialogInput} 
                        disabled={isProcessing}
                        autoCorrect={false}
                    />
                    <PaperInput 
                        label="Current Balance (₹)" 
                        value={balance} 
                        onChangeText={setBalance} 
                        keyboardType="numeric" 
                        mode="outlined" 
                        disabled={isProcessing}
                    />
                </Dialog.Content>
                <Dialog.Actions>
                    <Button onPress={onDismiss} disabled={isProcessing}>Cancel</Button>
                    <Button mode="contained" onPress={handleSave} loading={isProcessing} disabled={isProcessing}>Save</Button>
                </Dialog.Actions>
            </Dialog>
        </Portal>
    );
};

export default function ManageAccountsScreen({ navigation }: any) {
    const [accounts, setAccounts] = useState<Account[]>([]);
    
    const [isDialogVisible, setIsDialogVisible] = useState(false);
    const [editingAccount, setEditingAccount] = useState<Account | null>(null);
    const [editName, setEditName] = useState('');
    const [editBalance, setEditBalance] = useState('');
    const [editType, setEditType] = useState<AccountType>('CASH');
    const [isProcessing, setIsProcessing] = useState(false);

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

    const handleSaveEdit = async (name: string, type: AccountType, balance: number) => {
        if (!editingAccount) return;
        try {
            await updateAccount(editingAccount.id, name, type, balance);
            posthog?.capture('account_updated', { account_type: type });
            setIsDialogVisible(false);
            await refreshData();
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to update account");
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
                            posthog?.capture('account_deleted');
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

            <EditAccountDialog 
                visible={isDialogVisible}
                account={editingAccount}
                onDismiss={() => setIsDialogVisible(false)}
                onSave={handleSaveEdit}
            />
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