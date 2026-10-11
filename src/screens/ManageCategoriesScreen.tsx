// src/screens/ManageCategoriesScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Alert, Keyboard } from 'react-native';
import { List, Card, Text, FAB, IconButton, Divider, Dialog, Portal, TextInput as PaperInput, Button, ActivityIndicator } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { getCategories, updateCategory, deleteCategory } from '../database/services';
import { Category } from '../types/database';

export default function ManageCategoriesScreen({ navigation }: any) {
    const [categories, setCategories] = useState<Category[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    
    // UI State
    const [isDialogVisible, setIsDialogVisible] = useState(false);
    const [editingCategory, setEditingCategory] = useState<Category | null>(null);
    const [editName, setEditName] = useState('');
    const [isProcessing, setIsProcessing] = useState(false);

    // Fetches exactly ONCE when the screen comes into focus
    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadData = async () => {
                try {
                    const fetched = await getCategories();
                    if (isActive) setCategories(fetched);
                } finally {
                    if (isActive) setIsLoading(false);
                }
            };
            loadData();
            return () => { isActive = false; };
        }, []) // <-- Empty array guarantees no random DB spam!
    );

    const refreshData = async () => {
        const fetched = await getCategories();
        setCategories(fetched);
    };

    const openEditDialog = (category: Category) => {
        setEditingCategory(category);
        setEditName(category.name);
        setIsDialogVisible(true);
    };

    const handleSaveEdit = async () => {
        Keyboard.dismiss();
        if (!editingCategory) return;
        if (!editName.trim()) {
            Alert.alert("Error", "Category name cannot be empty");
            return;
        }

        setIsProcessing(true);
        try {
            await updateCategory(editingCategory.id, editName.trim());
            setIsDialogVisible(false);
            await refreshData();
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to update category");
        } finally {
            setIsProcessing(false);
        }
    };

    const handleDelete = (id: number) => {
        Alert.alert(
            "Delete Category",
            "Are you sure? Transactions using this category will be un-categorized.",
            [
                { text: "Cancel", style: "cancel" },
                { 
                    text: "Delete", 
                    style: "destructive", 
                    onPress: async () => {
                        try {
                            await deleteCategory(id);
                            await refreshData();
                        } catch (e: any) {
                            Alert.alert("Error", e.message || "Failed to delete category.");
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
        <View style={styles.container}>
            <ScrollView showsVerticalScrollIndicator={false}>
                <Card style={styles.card}>
                    {categories.length === 0 ? (
                        <Card.Content>
                            <Text variant="bodyMedium" style={styles.noDataText}>No categories found.</Text>
                        </Card.Content>
                    ) : (
                        categories.map((cat, index) => (
                            <View key={cat.id}>
                                <List.Item
                                    title={cat.name}
                                    left={props => <List.Icon {...props} icon={cat.icon || 'folder'} color={cat.color || "#6200ee"} />}
                                    right={() => (
                                        <View style={styles.actionRow}>
                                            <IconButton icon="pencil-outline" iconColor="#6200ee" size={20} onPress={() => openEditDialog(cat)} disabled={isProcessing} />
                                            <IconButton icon="trash-can-outline" iconColor="#ff3b30" size={20} onPress={() => handleDelete(cat.id)} disabled={isProcessing} />
                                        </View>
                                    )}
                                />
                                {index < categories.length - 1 && <Divider />}
                            </View>
                        ))
                    )}
                </Card>
            </ScrollView>

            <FAB icon="plus" style={styles.fab} onPress={() => navigation.navigate('AddCategory')} label="Add Category" />

            <Portal>
                <Dialog visible={isDialogVisible} onDismiss={() => !isProcessing && setIsDialogVisible(false)}>
                    <Dialog.Title>Edit Category</Dialog.Title>
                    <Dialog.Content>
                        <PaperInput 
                            label="Category Name" 
                            value={editName} 
                            onChangeText={setEditName} 
                            mode="outlined" 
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
    fab: { position: 'absolute', margin: 16, right: 0, bottom: 0, backgroundColor: '#6200ee' }
});