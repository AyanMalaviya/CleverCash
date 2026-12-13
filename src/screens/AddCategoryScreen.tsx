// src/screens/AddCategoryScreen.tsx
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { View, StyleSheet, Alert, TouchableOpacity, Keyboard, Platform } from 'react-native';
import { TextInput, Button, Text, IconButton } from 'react-native-paper';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { APP_ROUTES } from '../navigation/routes';
import { RelatedScreenLink } from '../components/ui';
import { addCategory } from '../database/services';
import { KeyboardAwareScrollView, KeyboardToolbar } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { isCustomIcon, saveCustomCategoryIcon } from '../utils/categoryIcon';
import { CategoryIcon } from '../components/CategoryIcon';
import { showActionFeedback } from '../services/FeedbackToastService';

const ICONS = [
    // Lifestyle, Beauty & Salon
    'lipstick', 'content-cut', 'spa', 'hair-dryer', 'face-woman-shimmer',
    // Shopping & Apparel
    'shopping', 'shopping-outline', 'tshirt-crew', 'bag-personal', 'watch',
    // Food & Dining
    'food', 'coffee', 'silverware-fork-knife', 'cart-outline', 'cupcake',
    // Travel & Transport
    'car', 'train-car', 'airplane', 'gas-station', 'bus',
    // Fitness & Sports
    'dumbbell', 'heart-pulse', 'yoga', 'bike',
    // Education & Work
    'school', 'book-open-page-variant', 'laptop', 'briefcase',
    // Home & Living
    'home', 'home-outline', 'lightning-bolt', 'wrench',
    // Leisure & Fun
    'gamepad-variant', 'movie-open-outline', 'music', 'ticket',
    // Finance & Gifts
    'cash-multiple', 'credit-card', 'trending-up', 'gift-outline',
    // Health
    'medical-bag', 'pill', 'hospital-box'
];

const COLORS = [
    '#ec4899', '#e91e63', '#ff5722', '#ff9800', 
    '#059669', '#4caf50', '#0284c7', '#2196f3', 
    '#6366f1', '#673ab7', '#8b5cf6', '#9c27b0', 
    '#d32f2f', '#009688', '#795548', '#607d8b'
];

export default function AddCategoryScreen() {
    const router = useRouter();
    const { colors, isDark } = useAppTheme();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors), [colors]);

    const [name, setName] = useState('');
    const [selectedIcon, setSelectedIcon] = useState(ICONS[0]);
    const [selectedColor, setSelectedColor] = useState(COLORS[0]);
    const [isSaving, setIsSaving] = useState(false);
    const [isPickingIcon, setIsPickingIcon] = useState(false);

    // --- OPTIMIZATION: Track mounted state to prevent memory leaks ---
    const isMounted = useRef(true);
    const savingRef = useRef(false);
    const timeoutRefs = useRef<ReturnType<typeof setTimeout>[]>([]);

    useEffect(() => {
        isMounted.current = true;
        const timeouts = timeoutRefs.current;
        return () => {
            isMounted.current = false;
            timeouts.forEach(clearTimeout);
        };
    }, []);

    const handlePickCustomIcon = async () => {
        if (isPickingIcon) {
            showActionFeedback('Opening photo picker...');
            return;
        }
        setIsPickingIcon(true);
        try {
            const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (!isMounted.current) return;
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

            if (!isMounted.current) return;
            if (!result.canceled && result.assets && result.assets.length > 0) {
                const pickedUri = result.assets[0].uri;
                const savedCustomIcon = await saveCustomCategoryIcon(pickedUri);
                if (isMounted.current) setSelectedIcon(savedCustomIcon);
            }
        } catch (e: any) {
            if (isMounted.current) Alert.alert('Error', e.message || 'Failed to select custom icon.');
        } finally {
            if (isMounted.current) setIsPickingIcon(false);
        }
    };

    const handleSave = async () => {
        Keyboard.dismiss();
        if (savingRef.current || isSaving) {
            showActionFeedback('Saving category, please wait...');
            return;
        }
        if (!name.trim()) {
            Alert.alert('Error', 'Please enter a category name.');
            return;
        }

        savingRef.current = true;
        setIsSaving(true);
        try {
            await addCategory(name.trim(), selectedIcon, selectedColor);
            
            if (!isMounted.current) return;

            const navDelay = setTimeout(() => {
                if (isMounted.current) router.back();
            }, 100);
            timeoutRefs.current.push(navDelay);
            
        } catch (error: any) {
            savingRef.current = false;
            if (isMounted.current) {
                console.error("Category Creation Error:", error);
                setIsSaving(false);
                if (error.message && error.message.includes('UNIQUE')) {
                    Alert.alert('Duplicate', 'A category with this exact name already exists.');
                } else {
                    Alert.alert('Database Error', 'Failed to create category. Please check the console.');
                }
            }
        }
    };

    const hasCustomIcon = isCustomIcon(selectedIcon);

    return (
        <>
            <KeyboardAwareScrollView 
                style={styles.container} 
                contentContainerStyle={[styles.contentContainer, { paddingBottom: Math.max(insets.bottom, 24) + 64 }]}
                keyboardShouldPersistTaps="handled"
                bottomOffset={68}
            >
            <TextInput
                label={t('manageCategories.categoryNamePlaceholder')}
                defaultValue=""
                onChangeText={setName}
                mode="outlined"
                autoCorrect={false}
                spellCheck={false}
                style={styles.input}
                disabled={isSaving}
                textColor={colors.text}
                outlineColor={colors.border}
                activeOutlineColor={colors.primary}
            />

            {/* ── Custom 1:1 Icon Section ── */}
            <View style={styles.customIconCard}>
                <View style={styles.customIconHeader}>
                    <View style={{ flex: 1 }}>
                        <Text variant="titleMedium" style={styles.sectionTitle}>{t('manageCategories.customIconTitle')}</Text>
                        <Text style={{ fontSize: 12, color: colors.textSecondary }}>
                            {hasCustomIcon ? t('manageCategories.usingUploadedIcon') : t('manageCategories.uploadSquareIcon')}
                        </Text>
                    </View>
                    <View style={[styles.iconPreviewBox, { backgroundColor: selectedColor + (isDark ? '35' : '20'), borderColor: selectedColor }]}>
                        <CategoryIcon icon={selectedIcon} size={30} color={selectedColor} />
                    </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                    <Button
                        mode={hasCustomIcon ? 'contained' : 'outlined'}
                        icon="image-plus"
                        onPress={handlePickCustomIcon}
                        loading={isPickingIcon}
                        disabled={isSaving || isPickingIcon}
                        buttonColor={hasCustomIcon ? colors.primary : undefined}
                        textColor={hasCustomIcon ? colors.onPrimary : colors.primary}
                        style={{ flex: 1, borderRadius: 10 }}
                    >
                        {isPickingIcon ? 'Picking...' : hasCustomIcon ? t('manageCategories.changePhoto') : t('manageCategories.uploadPhoto')}
                    </Button>
                    {hasCustomIcon && (
                        <Button
                            mode="outlined"
                            icon="close"
                            onPress={() => setSelectedIcon(ICONS[0])}
                            disabled={isSaving}
                            textColor={colors.textSecondary}
                            style={{ borderRadius: 10, borderColor: colors.border }}
                        >
                            {t('common.reset')}
                        </Button>
                    )}
                </View>
            </View>

            {/* ── Built-in Icons Grid ── */}
            <Text variant="titleMedium" style={styles.sectionTitle}>{t('manageCategories.orSelectBuiltIn')}</Text>
            <View style={styles.grid}>
                {ICONS.map(icon => {
                    const isSelected = selectedIcon === icon;
                    return (
                        <IconButton
                            key={icon}
                            icon={icon}
                            iconColor={isSelected ? '#fff' : colors.textSecondary}
                            containerColor={isSelected ? selectedColor : (isDark ? colors.surfaceElevated : '#e0e0e0')}
                            size={24}
                            onPress={() => setSelectedIcon(icon)}
                            disabled={isSaving}
                        />
                    );
                })}
            </View>

            {/* ── Color Swatches ── */}
            <Text variant="titleMedium" style={styles.sectionTitle}>{t('manageCategories.selectColor')}</Text>
            <View style={styles.grid}>
                {COLORS.map(color => (
                    <TouchableOpacity
                        key={color}
                        style={[
                            styles.colorSwatch,
                            { backgroundColor: color },
                            selectedColor === color && styles.selectedSwatch
                        ]}
                        onPress={() => !isSaving && setSelectedColor(color)}
                        disabled={isSaving}
                    />
                ))}
            </View>

            <Button 
                mode="contained" 
                buttonColor={colors.primary}
                textColor={colors.onPrimary}
                onPress={handleSave} 
                style={styles.button} 
                loading={isSaving} 
                disabled={isSaving}
            >
                {isSaving ? t('common.saving') : t('manageCategories.saveCategory')}
            </Button>
            <RelatedScreenLink
                testID="add-category-budgets-link"
                icon="chart-pie"
                prompt="Want a spending limit for it?"
                actionLabel="Category Budgets"
                onPress={() => router.push(APP_ROUTES.MANAGE_BUDGETS)}
                style={{ marginTop: 14 }}
            />
            </KeyboardAwareScrollView>
            {Platform.OS !== 'web' && <KeyboardToolbar insets={insets} />}
        </>
    );
}

const createStyles = (colors: AppColors) => StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    contentContainer: { padding: 16 },
    input: { marginBottom: 16, backgroundColor: colors.surfaceVariant },
    sectionTitle: { marginBottom: 6, color: colors.text, fontWeight: 'bold' },
    customIconCard: {
        backgroundColor: colors.surfaceVariant,
        borderRadius: 16,
        padding: 16,
        marginBottom: 20,
        borderWidth: 1,
        borderColor: colors.border,
    },
    customIconHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    iconPreviewBox: {
        width: 48,
        height: 48,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1.5,
        marginLeft: 12,
    },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 },
    colorSwatch: { width: 40, height: 40, borderRadius: 20, margin: 4 },
    selectedSwatch: { borderWidth: 3, borderColor: colors.text },
    button: { marginTop: 10, paddingVertical: 6, borderRadius: 8 }
});