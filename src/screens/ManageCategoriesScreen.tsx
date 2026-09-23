// src/screens/ManageCategoriesScreen.tsx
import React, { useState, useCallback } from 'react';
import { View, StyleSheet, ScrollView, Alert } from 'react-native';
import { List, Card, Text, FAB, Divider, IconButton, Dialog, Portal, TextInput as PaperInput, Button } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { getCategories, updateCategory, deleteCategory } from '../database/services';
import { Category } from '../types/database';

export default function ManageCategoriesScreen({ navigation }: any) {
    const [categories, setCategories] = useState<Category[]>([]);

    // Edit Dialog States
    const [isDialogVisible, setIsDialogVisible] = useState(false);
    const [editingCategory, setEditingCategory] = useState<Category | null>(null);
    const [editName, setEditName] = useState('');

    const loadData = async () => {
        const fetched = await getCategories();
        setCategories(fetched);
    };

    useFocusEffect(
        useCallback(() => {
            loadData();
        }, [])
    );

    const openEditDialog = (category: Category) => {
        setEditingCategory(category);
        setEditName(category.name);
        setIsDialogVisible(true);
    };

    const handleSaveEdit = async () => {
        if (!editingCategory) return;
        if (!editName.trim()) {
            Alert.alert("Error", "Category name cannot be empty");
            return;
        }

        try {
            await updateCategory(editingCategory.id, editName);
            setIsDialogVisible(false);
            loadData();
        } catch (e) {
            Alert.alert("Error", "Failed to update category. The name might already exist.");
        }
    };

    const handleDelete = (id: number) => {
        Alert.alert(
            "Delete Category",
            "Are you sure? Any past transactions using this category will be marked as 'Uncategorized'.",
            [
                { text: "Cancel", style: "cancel" },
                { 
                    text: "Delete", 
                    style: "destructive", 
                    onPress: async () => {
                        try {
                            await deleteCategory(id);
                            loadData();
                        } catch (e) {
                            Alert.alert("Error", "Failed to delete category.");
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
                    {categories.length === 0 ? (
                        <Card.Content>
                            <Text variant="bodyMedium" style={styles.noDataText}>No categories found.</Text>
                        </Card.Content>
                    ) : (
                        categories.map((cat, index) => (
                            <View key={cat.id}>
                                <List.Item
                                    title={cat.name}
                                    titleNumberOfLines={2}
                                    left={props => (
                                        <List.Icon {...props} icon={cat.icon || 'folder'} color={cat.color || '#666'} />
                                    )}
                                    right={() => (
                                        <View style={styles.actionRow}>
                                            <IconButton icon="pencil-outline" iconColor="#6200ee" size={20} onPress={() => openEditDialog(cat)} />
                                            <IconButton icon="trash-can-outline" iconColor="#ff3b30" size={20} onPress={() => handleDelete(cat.id)} />
                                        </View>
                                    )}
                                />
                                {index < categories.length - 1 && <Divider />}
                            </View>
                        ))
                    )}
                </Card>
            </ScrollView>

            <FAB
                icon="plus"
                style={styles.fab}
                onPress={() => navigation.navigate('AddCategory')}
                label="Add Category"
            />

            {/* Edit Category Form Modal */}
            <Portal>
                <Dialog visible={isDialogVisible} onDismiss={() => setIsDialogVisible(false)}>
                    <Dialog.Title>Edit Category</Dialog.Title>
                    <Dialog.Content>
                        <PaperInput 
                            label="Category Name" 
                            value={editName} 
                            onChangeText={setEditName} 
                            mode="outlined" 
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setIsDialogVisible(false)}>Cancel</Button>
                        <Button mode="contained" onPress={handleSaveEdit}>Save</Button>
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