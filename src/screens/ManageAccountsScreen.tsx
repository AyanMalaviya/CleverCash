// src/screens/ManageAccountsScreen.tsx
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { View, StyleSheet, Alert, Keyboard, TouchableOpacity } from 'react-native';
import { Card, Text, FAB, IconButton, Divider, Dialog, Portal, TextInput as PaperInput, Button, SegmentedButtons, ActivityIndicator } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DraggableFlatList, { ScaleDecorator } from 'react-native-draggable-flatlist';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { getAccounts, updateAccount, deleteAccount } from '../database/services';
import { Account, AccountType } from '../types/database';

const EditAccountDialog = ({ 
    visible, account, onDismiss, onSave 
}: { 
    visible: boolean, account: Account | null, onDismiss: () => void, onSave: (name: string, type: AccountType, balance: number) => Promise<void> 
}) => {
    const [name, setName] = useState(account?.name ?? '');
    const [type, setType] = useState<AccountType>(account?.type ?? 'CASH');
    const [balance, setBalance] = useState(account ? account.balance.toString() : '');
    const [isProcessing, setIsProcessing] = useState(false);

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
            <Dialog visible={visible} onDismiss={() => !isProcessing && onDismiss()} style={styles.dialogCard}>
                <Dialog.Title style={styles.dialogTitle}>Edit Account</Dialog.Title>
                <Dialog.Content>
                    <SegmentedButtons
                        value={type}
                        onValueChange={(val) => setType(val as AccountType)}
                        buttons={[
                            { value: 'CASH', label: 'Cash' },
                            { value: 'BANK', label: 'Bank' },
                            { value: 'CREDIT', label: 'Credit' },
                            { value: 'IOU', label: 'IOU' }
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
                        activeOutlineColor="#6200ee"
                    />
                    <PaperInput 
                        label="Current Balance (₹)" 
                        value={balance} 
                        onChangeText={setBalance} 
                        keyboardType="numeric" 
                        mode="outlined" 
                        disabled={isProcessing}
                        activeOutlineColor="#6200ee"
                    />
                </Dialog.Content>
                <Dialog.Actions>
                    <Button onPress={onDismiss} disabled={isProcessing} textColor="#888">Cancel</Button>
                    <Button mode="contained" buttonColor="#333" onPress={handleSave} loading={isProcessing} disabled={isProcessing} style={{ borderRadius: 8 }}>Save</Button>
                </Dialog.Actions>
            </Dialog>
        </Portal>
    );
};

export default function ManageAccountsScreen({ navigation }: any) {
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    
    const [isDialogVisible, setIsDialogVisible] = useState(false);
    const [editingAccount, setEditingAccount] = useState<Account | null>(null);
    const [isProcessing, setIsProcessing] = useState(false);

    // --- OPTIMIZATION: Track mounted state ---
    const isMounted = useRef(true);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    // --- NEW: Custom Sort Logic ---
    const sortAccounts = async (rawAccounts: Account[]) => {
        try {
            const savedOrder = await AsyncStorage.getItem('@account_order');
            if (savedOrder) {
                const orderedIds: number[] = JSON.parse(savedOrder);
                return [...rawAccounts].sort((a, b) => {
                    const indexA = orderedIds.indexOf(a.id);
                    const indexB = orderedIds.indexOf(b.id);
                    // If ID isn't in the saved order (new account), push it to the end
                    if (indexA === -1) return 1;
                    if (indexB === -1) return -1;
                    return indexA - indexB;
                });
            }
        } catch (e) {
            console.error("Failed to load account order", e);
        }
        return rawAccounts;
    };

    const loadData = async () => {
        try {
            const fetched = await getAccounts();
            const sorted = await sortAccounts(fetched);
            if (isMounted.current) setAccounts(sorted);
        } catch (e) {
            if (isMounted.current) console.error("Error loading accounts", e);
        } finally {
            if (isMounted.current) setIsLoading(false);
        }
    };

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            if (isActive) loadData();
            return () => { isActive = false; };
        }, [])
    );

    // --- NEW: Save Dragged Order ---
    const handleDragEnd = async (newData: Account[]) => {
        setAccounts(newData); // Update UI Instantly
        try {
            const orderedIds = newData.map(acc => acc.id);
            await AsyncStorage.setItem('@account_order', JSON.stringify(orderedIds));
        } catch (e) {
            console.error("Failed to save new order", e);
        }
    };

    const openEditDialog = (account: Account) => {
        setEditingAccount(account);
        setIsDialogVisible(true);
    };

    const handleSaveEdit = async (name: string, type: AccountType, balance: number) => {
        if (!editingAccount) return;
        try {
            await updateAccount(editingAccount.id, name, type, balance);
            if (isMounted.current) {
                setIsDialogVisible(false);
                await loadData();
            }
        } catch (e: any) {
            if (isMounted.current) Alert.alert("Error", e.message || "Failed to update account");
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
                            
                            // Remove from saved order
                            const savedOrder = await AsyncStorage.getItem('@account_order');
                            if (savedOrder) {
                                const orderedIds: number[] = JSON.parse(savedOrder);
                                const newOrder = orderedIds.filter(savedId => savedId !== id);
                                await AsyncStorage.setItem('@account_order', JSON.stringify(newOrder));
                            }

                            if (isMounted.current) await loadData();
                        } catch (e: any) {
                            if (isMounted.current) Alert.alert("Error", e.message || "Failed to delete account.");
                        }
                    }
                }
            ]
        );
    };

    if (isLoading) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color="#6200ee" />
            </View>
        );
    }

    return (
        <GestureHandlerRootView style={styles.container}>
            <View style={styles.subHeaderArea}>
                <Text style={styles.subHeaderText}>Drag handles to prioritize</Text>
            </View>

            <Card style={styles.card}>
                {accounts.length === 0 ? (
                    <Card.Content>
                        <Text variant="bodyMedium" style={styles.noDataText}>No accounts found.</Text>
                    </Card.Content>
                ) : (
                    <View style={{ height: '90%' }}>
                        <DraggableFlatList
                            data={accounts}
                            onDragEnd={({ data }) => handleDragEnd(data)}
                            keyExtractor={(item) => item.id.toString()}
                            showsVerticalScrollIndicator={false}
                            renderItem={({ item, drag, isActive, getIndex }) => {
                                const index = getIndex();
                                const isDefault = index === 0;

                                return (
                                    <ScaleDecorator>
                                        <View style={[styles.itemContainer, isActive && styles.activeItem]}>
                                            <TouchableOpacity onLongPress={drag} style={styles.dragHandle}>
                                                <MaterialCommunityIcons name="drag-horizontal" size={24} color="#ccc" />
                                            </TouchableOpacity>
                                            
                                            <View style={styles.iconBox}>
                                                <MaterialCommunityIcons 
                                                    name={item.type === 'BANK' ? 'bank' : item.type === 'CREDIT' ? 'credit-card' : item.type === 'IOU' ? 'account' : 'cash'} 
                                                    size={24} 
                                                    color="#6200ee" 
                                                />
                                            </View>

                                            <View style={styles.textContainer}>
                                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                                    <Text style={styles.accountName} numberOfLines={1}>{item.name}</Text>
                                                    {/* --- NEW: Default Tag --- */}
                                                    {isDefault && (
                                                        <View style={styles.defaultTag}>
                                                            <Text style={styles.defaultTagText}>DEFAULT</Text>
                                                        </View>
                                                    )}
                                                </View>
                                                <Text style={styles.accountDesc}>{item.type} • ₹{item.balance.toFixed(2)}</Text>
                                            </View>

                                            <View style={styles.actionRow}>
                                                <IconButton icon="pencil-outline" iconColor="#6200ee" size={20} onPress={() => openEditDialog(item)} disabled={isProcessing} style={{ margin: 0 }} />
                                                <IconButton icon="trash-can-outline" iconColor="#ff3b30" size={20} onPress={() => handleDelete(item.id)} disabled={isProcessing} style={{ margin: 0 }} />
                                            </View>
                                        </View>
                                        {index !== accounts.length - 1 && <Divider style={{ marginLeft: 64, backgroundColor: '#f0f0f0' }} />}
                                    </ScaleDecorator>
                                );
                            }}
                        />
                    </View>
                )}
            </Card>

            <FAB icon="plus" style={styles.fab} onPress={() => navigation.navigate('AddAccount')} label="Add Account" color="#fff" />

            {isDialogVisible && editingAccount && (
                <EditAccountDialog 
                    key={editingAccount.id}
                    visible={isDialogVisible}
                    account={editingAccount}
                    onDismiss={() => setIsDialogVisible(false)}
                    onSave={handleSaveEdit}
                />
            )}
        </GestureHandlerRootView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f8f9fa' },
    subHeaderArea: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
    subHeaderText: { color: '#888', fontWeight: 'bold', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, textAlign: 'center' },
    
    card: { marginHorizontal: 16, marginBottom: 16, backgroundColor: '#fff', borderRadius: 20, elevation: 1, overflow: 'hidden' },
    noDataText: { color: '#999', fontStyle: 'italic', textAlign: 'center', marginVertical: 20 },
    
    itemContainer: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 8, backgroundColor: '#fff' },
    activeItem: { backgroundColor: '#f0f0f0', elevation: 2 },
    
    dragHandle: { paddingRight: 8, paddingVertical: 8, justifyContent: 'center' },
    iconBox: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#f0e6ff', alignItems: 'center', justifyContent: 'center', marginRight: 12 },
    
    textContainer: { flex: 1, justifyContent: 'center' },
    accountName: { fontSize: 15, fontWeight: '700', color: '#333' },
    accountDesc: { fontSize: 12, color: '#888', marginTop: 2 },
    
    defaultTag: { backgroundColor: '#e8f5e9', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, marginLeft: 8 },
    defaultTagText: { color: '#4caf50', fontSize: 9, fontWeight: 'bold', letterSpacing: 0.5 },

    actionRow: { flexDirection: 'row', alignItems: 'center' },
    
    dialogCard: { backgroundColor: '#fff', borderRadius: 24 },
    dialogTitle: { fontWeight: 'bold', color: '#111' },
    dialogInput: { marginBottom: 12 },
    
    fab: { position: 'absolute', margin: 16, right: 0, bottom: 0, backgroundColor: '#111', borderRadius: 16 }
});