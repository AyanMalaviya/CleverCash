// src/screens/ManageCategoriesScreen.tsx
import React, { useState, useCallback, useMemo } from 'react';
import { View, StyleSheet, ScrollView, Alert, Keyboard, Platform } from 'react-native';
import { List, Card, Text, FAB, IconButton, Divider, Dialog, Portal, TextInput as PaperInput, Button, ActivityIndicator } from 'react-native-paper';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useFocusEffect } from '@react-navigation/native';
import { getCategories, updateCategory, deleteCategory } from '../database/services';
import { Category } from '../types/database';
import { useAppTheme, AppColors } from '../context/ThemeContext';

export default function ManageCategoriesScreen({ navigation }: any) {
    const { colors, isDark } = useAppTheme();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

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

    const refreshData = useCallback(async () => {
        const fetched = await getCategories();
        setCategories(fetched);
    }, []);

    const openEditDialog = useCallback((category: Category) => {
        setEditingCategory(category);
        setEditName(category.name);
        setIsDialogVisible(true);
    }, []);

    const handleSaveEdit = useCallback(async () => {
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
    }, [editingCategory, editName, refreshData]);

    const handleDelete = useCallback((id: number) => {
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
    }, [refreshData]);

    if (isLoading) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color={colors.primary} />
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
                                    titleStyle={{ color: colors.text }}
                                    left={props => <List.Icon {...props} icon={cat.icon || 'folder'} color={cat.color || colors.primary} />}
                                    right={() => (
                                        <View style={styles.actionRow}>
                                            <IconButton icon="pencil-outline" iconColor={colors.primary} size={20} onPress={() => openEditDialog(cat)} disabled={isProcessing} />
                                            <IconButton icon="trash-can-outline" iconColor={colors.error} size={20} onPress={() => handleDelete(cat.id)} disabled={isProcessing} />
                                        </View>
                                    )}
                                />
                                {index < categories.length - 1 && <Divider style={{ backgroundColor: colors.divider }} />}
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
                color={colors.onPrimary}
            />

            <Portal>
                <Dialog visible={isDialogVisible} onDismiss={() => !isProcessing && setIsDialogVisible(false)} style={styles.dialogCard}>
                    <Dialog.Title style={{ color: colors.text }}>Edit Category</Dialog.Title>
                    <Dialog.ScrollArea style={{ maxHeight: 200, paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 40 : 25}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
                            <PaperInput 
                                label="Category Name" 
                                value={editName} 
                                onChangeText={setEditName} 
                                mode="outlined" 
                                disabled={isProcessing}
                                textColor={colors.text}
                                outlineColor={colors.border}
                                activeOutlineColor={colors.primary}
                                style={{ backgroundColor: colors.surfaceVariant }}
                            />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setIsDialogVisible(false)} disabled={isProcessing} textColor={colors.textSecondary}>Cancel</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={handleSaveEdit} loading={isProcessing} disabled={isProcessing}>Save</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </View>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    card: { margin: 16, backgroundColor: colors.card, borderWidth: isDark ? 1 : 0, borderColor: colors.cardBorder, borderRadius: 16 },
    noDataText: { color: colors.textMuted, fontStyle: 'italic', textAlign: 'center', marginVertical: 20 },
    actionRow: { flexDirection: 'row', alignItems: 'center' },
    fab: { position: 'absolute', margin: 16, right: 0, bottom: 0, backgroundColor: colors.primary },
    dialogCard: { backgroundColor: colors.card, borderRadius: 20, borderWidth: isDark ? 1 : 0, borderColor: colors.border }
});