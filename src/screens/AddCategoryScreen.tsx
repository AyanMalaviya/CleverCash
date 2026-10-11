// src/screens/AddCategoryScreen.tsx
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { View, StyleSheet, Alert, ScrollView, TouchableOpacity, Keyboard } from 'react-native';
import { TextInput, Button, Text, IconButton } from 'react-native-paper';
import { addCategory } from '../database/services';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useAppTheme, AppColors } from '../context/ThemeContext';

const ICONS = [
    // Lifestyle, Beauty & Salon
    'lipstick', 'content-cut', 'spa', 'hair-dryer', 'face-woman-shimmer',
    // Shopping & Apparel
    'shopping', 'shopping-outline', 'tshirt-crew', 'bag-personal', 'watch',
    // Food & Dining
    'food', 'coffee', 'silverware-fork-knife', 'cart-outline', 'cupcake',
    // Travel & Transport
    'car', 'train-car', 'plane', 'gas-station', 'bus',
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

export default function AddCategoryScreen({ navigation }: any) {
    const { colors, isDark } = useAppTheme();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [name, setName] = useState('');
    const [selectedIcon, setSelectedIcon] = useState(ICONS[0]);
    const [selectedColor, setSelectedColor] = useState(COLORS[0]);
    const [isSaving, setIsSaving] = useState(false);

    // --- OPTIMIZATION: Track mounted state to prevent memory leaks ---
    const isMounted = useRef(true);
    const timeoutRefs = useRef<ReturnType<typeof setTimeout>[]>([]);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
            // Cleanup all pending timeouts when screen unmounts
            timeoutRefs.current.forEach(clearTimeout);
        };
    }, []);

    const handleSave = async () => {
        Keyboard.dismiss();
        if (!name.trim()) {
            Alert.alert('Error', 'Please enter a category name.');
            return;
        }

        setIsSaving(true);
        try {
            await addCategory(name.trim(), selectedIcon, selectedColor);
            
            if (!isMounted.current) return;

            // Safely handle the navigation delay
            const navDelay = setTimeout(() => {
                if (isMounted.current) navigation.goBack();
            }, 100);
            timeoutRefs.current.push(navDelay);
            
        } catch (error: any) {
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

    return (
        <KeyboardAwareScrollView 
            style={styles.container} 
            keyboardShouldPersistTaps="handled"
            enableOnAndroid={true}
            extraScrollHeight={20}
        >
            <TextInput
                label="Category Name (e.g., Entertainment)"
                value={name}
                onChangeText={setName}
                mode="outlined"
                style={styles.input}
                disabled={isSaving}
                textColor={colors.text}
                outlineColor={colors.border}
                activeOutlineColor={colors.primary}
            />

            <Text variant="titleMedium" style={styles.sectionTitle}>Select Icon:</Text>
            <View style={styles.grid}>
                {ICONS.map(icon => (
                    <IconButton
                        key={icon}
                        icon={icon}
                        iconColor={selectedIcon === icon ? '#fff' : colors.textSecondary}
                        containerColor={selectedIcon === icon ? selectedColor : (isDark ? colors.surfaceElevated : '#e0e0e0')}
                        size={24}
                        onPress={() => setSelectedIcon(icon)}
                        disabled={isSaving}
                    />
                ))}
            </View>

            <Text variant="titleMedium" style={styles.sectionTitle}>Select Color:</Text>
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
                {isSaving ? 'Saving...' : 'Save Category'}
            </Button>
        </KeyboardAwareScrollView>
    );
}

const createStyles = (colors: AppColors, _isDark: boolean) => StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: colors.background },
    input: { marginBottom: 20, backgroundColor: colors.surfaceVariant },
    sectionTitle: { marginBottom: 12, color: colors.text, fontWeight: 'bold' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 24 },
    colorSwatch: { width: 40, height: 40, borderRadius: 20, margin: 4 },
    selectedSwatch: { borderWidth: 3, borderColor: colors.text },
    button: { marginTop: 10, marginBottom: 40, paddingVertical: 6, borderRadius: 8 }
});