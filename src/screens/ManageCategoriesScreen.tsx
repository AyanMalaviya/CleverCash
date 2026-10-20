// src/screens/ManageCategoriesScreen.tsx
import React, { useState, useCallback, useMemo } from 'react';
import { View, StyleSheet, ScrollView, Alert, Keyboard, Platform } from 'react-native';
import { Card, Text, FAB, IconButton, Divider, Dialog, Portal, TextInput as PaperInput, Button, ActivityIndicator } from 'react-native-paper';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { getCategories, updateCategory, deleteCategory } from '../database/services';
import { Category } from '../types/database';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { isCustomIcon, saveCustomCategoryIcon } from '../utils/categoryIcon';
import { CategoryIcon } from '../components/CategoryIcon';

export default function ManageCategoriesScreen({ navigation }: any) {
    const { colors, isDark } = useAppTheme();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [categories, setCategories] = useState<Category[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    
    // UI State for Editing
    const [isDialogVisible, setIsDialogVisible] = useState(false);
    const [editingCategory, setEditingCategory] = useState<Category | null>(null);
    const [editName, setEditName] = useState('');
    const [editIcon, setEditIcon] = useState<string>('folder');
    const [editColor, setEditColor] = useState<string>('#6366f1');
    const [isProcessing, setIsProcessing] = useState(false);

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
        }, [])
    );

    const refreshData = useCallback(async () => {
        const fetched = await getCategories();
        setCategories(fetched);
    }, []);

    const openEditDialog = useCallback((category: Category) => {
        setEditingCategory(category);
        setEditName(category.name);
        setEditIcon(category.icon || 'folder');
        setEditColor(category.color || '#6366f1');
        setIsDialogVisible(true);
    }, []);

    const handlePickEditCustomIcon = async () => {
        try {
            const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (status !== 'granted') {
                Alert.alert('Permission Denied', 'Photos permission is required to choose a custom 1:1 category icon.');
                return;
            }

            const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ['images'],
                allowsEditing: true,
                aspect: [1, 1], // Strict 1:1 ratio
                quality: 0.85,
            });

            if (!result.canceled && result.assets && result.assets.length > 0) {
                const pickedUri = result.assets[0].uri;
                const savedCustomIcon = await saveCustomCategoryIcon(pickedUri);
                setEditIcon(savedCustomIcon);
            }
        } catch (e: any) {
            Alert.alert('Error', e.message || 'Failed to select custom icon.');
        }
    };

    const handleSaveEdit = useCallback(async () => {
        Keyboard.dismiss();
        if (!editingCategory) return;
        if (!editName.trim()) {
            Alert.alert("Error", "Category name cannot be empty");
            return;
        }

        setIsProcessing(true);
        try {
            await updateCategory(editingCategory.id, editName.trim(), editIcon, editColor);
            setIsDialogVisible(false);
            await refreshData();
        } catch (e: any) {
            Alert.alert("Error", e.message || "Failed to update category");
        } finally {
            setIsProcessing(false);
        }
    }, [editingCategory, editName, editIcon, editColor, refreshData]);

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

    const isEditCustom = isCustomIcon(editIcon);

    return (
        <View style={styles.container}>
            <ScrollView 
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 80 }}
            >
                <Card style={styles.card}>
                    {categories.length === 0 ? (
                        <Card.Content>
                            <Text variant="bodyMedium" style={styles.noDataText}>{t('manageCategories.noCategories')}</Text>
                        </Card.Content>
                    ) : (
                        categories.map((cat, index) => (
                            <View key={cat.id}>
                                <View style={styles.categoryRow}>
                                    <View style={[styles.iconBox, { backgroundColor: (cat.color || colors.primary) + (isDark ? '35' : '18') }]}>
                                        <CategoryIcon icon={cat.icon} size={22} color={cat.color || colors.primary} />
                                    </View>
                                    <View style={{ flex: 1, justifyContent: 'center' }}>
                                        <Text style={[styles.categoryName, { color: colors.text }]} numberOfLines={1}>
                                            {cat.name}
                                        </Text>
                                        {isCustomIcon(cat.icon) && (
                                            <Text style={{ fontSize: 10, color: colors.textSecondary, fontWeight: '700' }}>
                                                {t('manageCategories.customIconBadge')}
                                            </Text>
                                        )}
                                    </View>
                                    <View style={styles.actionRow}>
                                        <IconButton icon="pencil-outline" iconColor={colors.primary} size={20} onPress={() => openEditDialog(cat)} disabled={isProcessing} />
                                        <IconButton icon="trash-can-outline" iconColor={colors.error} size={20} onPress={() => handleDelete(cat.id)} disabled={isProcessing} />
                                    </View>
                                </View>
                                {index < categories.length - 1 && <Divider style={{ backgroundColor: colors.divider }} />}
                            </View>
                        ))
                    )}
                </Card>
            </ScrollView>

            <FAB 
                icon="plus" 
                style={[styles.fab, { bottom: Math.max(insets.bottom, 16) }]} 
                onPress={() => navigation.navigate('AddCategory')} 
                label={t('manageCategories.addCategory')} 
                color={colors.onPrimary}
            />

            <Portal>
                <Dialog visible={isDialogVisible} onDismiss={() => !isProcessing && setIsDialogVisible(false)} style={styles.dialogCard}>
                    <Dialog.Title style={{ color: colors.text, fontWeight: 'bold' }}>{t('manageCategories.editCategory')}</Dialog.Title>
                    <Dialog.ScrollArea style={{ maxHeight: 360, paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            showsVerticalScrollIndicator={false}
                            keyboardShouldPersistTaps="handled"
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 40 : 25}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
                            <PaperInput 
                                label={t('manageCategories.categoryName')} 
                                value={editName} 
                                onChangeText={setEditName} 
                                mode="outlined" 
                                disabled={isProcessing}
                                textColor={colors.text}
                                outlineColor={colors.border}
                                activeOutlineColor={colors.primary}
                                style={{ backgroundColor: colors.surfaceVariant, marginBottom: 16 }}
                            />

                            {/* ── 1:1 Custom Icon Edit Option ── */}
                            <Text style={{ fontSize: 12, fontWeight: 'bold', color: colors.textSecondary, marginBottom: 8, letterSpacing: 0.5 }}>
                                {t('manageCategories.customIconTitle').toUpperCase()}
                            </Text>
                            <View style={[styles.dialogIconBox, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}>
                                <View style={[styles.dialogIconPreview, { backgroundColor: editColor + (isDark ? '35' : '20'), borderColor: editColor }]}>
                                    <CategoryIcon icon={editIcon} size={28} color={editColor} />
                                </View>
                                <View style={{ flex: 1, gap: 6 }}>
                                    <Button
                                        mode={isEditCustom ? 'contained' : 'outlined'}
                                        compact
                                        icon="image-plus"
                                        onPress={handlePickEditCustomIcon}
                                        disabled={isProcessing}
                                        buttonColor={isEditCustom ? colors.primary : undefined}
                                        textColor={isEditCustom ? colors.onPrimary : colors.primary}
                                        style={{ borderRadius: 8 }}
                                    >
                                        {isEditCustom ? t('manageCategories.changePhoto') : t('manageCategories.uploadPhoto')}
                                    </Button>
                                    {isEditCustom && (
                                        <Button
                                            mode="text"
                                            compact
                                            onPress={() => setEditIcon('folder')}
                                            disabled={isProcessing}
                                            textColor={colors.textSecondary}
                                        >
                                            {t('manageCategories.resetToDefault')}
                                        </Button>
                                    )}
                                </View>
                            </View>
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setIsDialogVisible(false)} disabled={isProcessing} textColor={colors.textSecondary}>{t('common.cancel')}</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={handleSaveEdit} loading={isProcessing} disabled={isProcessing}>{t('common.save')}</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </View>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    card: { margin: 16, backgroundColor: colors.card, borderWidth: isDark ? 1 : 0, borderColor: colors.cardBorder, borderRadius: 16 },
    categoryRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12 },
    iconBox: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
    categoryName: { fontSize: 15, fontWeight: '700' },
    noDataText: { color: colors.textMuted, fontStyle: 'italic', textAlign: 'center', marginVertical: 20 },
    actionRow: { flexDirection: 'row', alignItems: 'center' },
    fab: { position: 'absolute', margin: 16, right: 0, backgroundColor: colors.primary },
    dialogCard: { backgroundColor: colors.card, borderRadius: 20, borderWidth: isDark ? 1 : 0, borderColor: colors.border },
    dialogIconBox: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        gap: 12,
    },
    dialogIconPreview: {
        width: 48,
        height: 48,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1.5,
    },
});