// src/screens/ManageRecurringScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Alert, ScrollView } from 'react-native';
import { List, Card, Text, FAB, IconButton, Divider } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { getRecurringTransactions, deleteRecurringTransaction } from '../database/services';
import { RecurringTransaction } from '../types/database';

export default function ManageRecurringScreen({ navigation }: any) {
    const [recurringItems, setRecurringItems] = useState<RecurringTransaction[]>([]);
    const [isProcessing, setIsProcessing] = useState(false);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadRecurringData = async () => {
                const data = await getRecurringTransactions();
                if (isActive) setRecurringItems(data);
            };
            loadRecurringData();
            return () => { isActive = false; };
        }, [])
    );

    const refreshData = async () => {
        const data = await getRecurringTransactions();
        setRecurringItems(data);
    };

    const handleDelete = (id: number) => {
        Alert.alert("Delete Automation", "Are you sure? This will stop future transactions from logging automatically.", [
            { text: "Cancel", style: "cancel" },
            { 
                text: "Delete", 
                style: "destructive", 
                onPress: async () => {
                    setIsProcessing(true);
                    try {
                        await deleteRecurringTransaction(id);
                        await refreshData();
                    } catch (error: any) {
                        Alert.alert('Error', error.message || 'Failed to delete automation.');
                    } finally {
                        setIsProcessing(false);
                    }
                }
            }
        ]);
    };

    return (
        <View style={styles.container}>
            <ScrollView showsVerticalScrollIndicator={false}>
                <Card style={styles.card}>
                    {recurringItems.length === 0 ? (
                        <Card.Content>
                            <Text variant="bodyMedium" style={styles.noDataText}>
                                No active automations found.
                            </Text>
                        </Card.Content>
                    ) : (
                        recurringItems.map((item, index) => (
                            <View key={item.id}>
                                <List.Item
                                    title={item.title}
                                    description={`Next Due: ${new Date(item.next_due_date).toLocaleDateString()} (${item.frequency})`}
                                    left={props => (
                                        <List.Icon 
                                            {...props} 
                                            icon={item.type === 'INCOME' ? "cash-plus" : "cash-minus"} 
                                            color={item.type === 'INCOME' ? "#34c759" : "#ff3b30"} 
                                        />
                                    )}
                                    right={() => (
                                        <View style={styles.rightAction}>
                                            <Text style={[styles.amount, { color: item.type === 'EXPENSE' ? '#ff3b30' : '#34c759' }]}>
                                                ₹{item.amount.toFixed(2)}
                                            </Text>
                                            
                                            <IconButton 
                                                icon="pencil-outline" 
                                                iconColor="#6200ee" 
                                                size={20} 
                                                onPress={() => navigation.navigate('AddRecurring', { recurringToEdit: item })} 
                                                disabled={isProcessing}
                                            />
                                            
                                            <IconButton 
                                                icon="trash-can-outline" 
                                                iconColor="#ff3b30" 
                                                size={20} 
                                                onPress={() => handleDelete(item.id)} 
                                                disabled={isProcessing}
                                            />
                                        </View>
                                    )}
                                />
                                {index < recurringItems.length - 1 && <Divider />}
                            </View>
                        ))
                    )}
                </Card>
            </ScrollView>

            <FAB
                icon="plus"
                style={styles.fab}
                onPress={() => navigation.navigate('AddRecurring')}
                label="Add New"
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f5f5f5' },
    card: { margin: 16, backgroundColor: '#fff' },
    noDataText: { color: '#999', fontStyle: 'italic', textAlign: 'center', marginVertical: 20 },
    rightAction: { flexDirection: 'row', alignItems: 'center' },
    amount: { fontWeight: 'bold', fontSize: 16, marginRight: 8 },
    fab: { position: 'absolute', margin: 16, right: 0, bottom: 0, backgroundColor: '#ff9800' }
});