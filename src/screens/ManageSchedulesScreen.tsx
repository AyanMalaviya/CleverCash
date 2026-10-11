// src/screens/ManageSchedulesScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, Alert, ScrollView } from 'react-native';
import { List, Card, Text, FAB, IconButton, Divider, ActivityIndicator } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { getScheduledPayments, deleteScheduledPayment } from '../database/services';
import { ScheduledPayment } from '../types/database';

export default function ManageSchedulesScreen({ navigation }: any) {
    const [scheduledItems, setScheduledItems] = useState<ScheduledPayment[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isProcessing, setIsProcessing] = useState(false);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadData = async () => {
                try {
                    const data = await getScheduledPayments();
                    if (isActive) setScheduledItems(data);
                } finally {
                    if (isActive) setIsLoading(false);
                }
            };
            loadData();
            return () => { isActive = false; };
        }, [])
    );

    const refreshData = async () => {
        const data = await getScheduledPayments();
        setScheduledItems(data);
    };

    const handleDelete = (id: number) => {
        Alert.alert("Delete Schedule", "Are you sure? This will permanently stop this scheduled payment.", [
            { text: "Cancel", style: "cancel" },
            { 
                text: "Delete", 
                style: "destructive", 
                onPress: async () => {
                    setIsProcessing(true);
                    try {
                        await deleteScheduledPayment(id);
                        await refreshData();
                    } catch (error: any) {
                        Alert.alert('Error', error.message || 'Failed to delete schedule.');
                    } finally {
                        setIsProcessing(false);
                    }
                }
            }
        ]);
    };

    if (isLoading) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color="#6200ee" />
            </View>
        );
    }

    return (
        <View style={styles.container}>
            <ScrollView showsVerticalScrollIndicator={false}>
                <Card style={styles.card}>
                    {scheduledItems.length === 0 ? (
                        <Card.Content>
                            <Text variant="bodyMedium" style={styles.noDataText}>
                                No active schedules found.
                            </Text>
                        </Card.Content>
                    ) : (
                        scheduledItems.map((item, index) => (
                            <View key={item.id}>
                                <List.Item
                                    title={item.title}
                                    // --- NEW: Format date AND time to show clearly on the screen ---
                                    description={item.is_active === 0 
                                        ? `Completed (${item.frequency})` 
                                        : `Next Alert: ${new Date(item.next_due_date).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} (${item.frequency})`}
                                    left={props => (
                                        <List.Icon 
                                            {...props} 
                                            icon={item.type === 'INCOME' ? "cash-plus" : "cash-minus"} 
                                            color={item.is_active === 0 ? "#9e9e9e" : (item.type === 'INCOME' ? "#34c759" : "#ff3b30")} 
                                        />
                                    )}
                                    right={() => (
                                        <View style={styles.rightAction}>
                                            <Text style={[styles.amount, { color: item.is_active === 0 ? '#9e9e9e' : (item.type === 'EXPENSE' ? '#ff3b30' : '#34c759') }]}>
                                                ₹{item.amount.toFixed(0)}
                                            </Text>
                                            
                                            <IconButton 
                                                icon="pencil-outline" 
                                                iconColor="#6200ee" 
                                                size={20} 
                                                onPress={() => navigation.navigate('AddSchedule', { scheduleToEdit: item })} 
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
                                {index < scheduledItems.length - 1 && <Divider />}
                            </View>
                        ))
                    )}
                </Card>
            </ScrollView>

            <FAB
                icon="plus"
                color="#ffffff"
                style={styles.fab}
                onPress={() => navigation.navigate('AddSchedule')}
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
    fab: { position: 'absolute', margin: 16, right: 0, bottom: 0, backgroundColor: '#6200ee' } 
});