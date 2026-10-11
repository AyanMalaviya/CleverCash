// src/screens/AddCategoryScreen.tsx
import React, { useState, useRef, useEffect } from 'react';
import { View, StyleSheet, Alert, ScrollView, TouchableOpacity, Keyboard } from 'react-native';
import { TextInput, Button, Text, IconButton } from 'react-native-paper';
import { addCategory } from '../database/services';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';

const ICONS = ['food', 'car', 'shopping', 'cash', 'home', 'medical-bag', 'gamepad-variant', 'plane', 'school', 'lightbulb', 'coffee', 'train'];
const COLORS = ['#ff9800', '#2196f3', '#9c27b0', '#4caf50', '#f44336', '#009688', '#795548', '#607d8b', '#e91e63', '#3f51b5'];

export default function AddCategoryScreen({ navigation }: any) {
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
            />

            <Text variant="titleMedium" style={styles.sectionTitle}>Select Icon:</Text>
            <View style={styles.grid}>
                {ICONS.map(icon => (
                    <IconButton
                        key={icon}
                        icon={icon}
                        iconColor={selectedIcon === icon ? '#fff' : '#666'}
                        containerColor={selectedIcon === icon ? selectedColor : '#e0e0e0'}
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

            <Button mode="contained" onPress={handleSave} style={styles.button} loading={isSaving} disabled={isSaving}>
                {isSaving ? 'Saving...' : 'Save Category'}
            </Button>
        </KeyboardAwareScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: '#f5f5f5' },
    input: { marginBottom: 20, backgroundColor: '#fff' },
    sectionTitle: { marginBottom: 12, color: '#333', fontWeight: 'bold' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 24 },
    colorSwatch: { width: 40, height: 40, borderRadius: 20, margin: 4 },
    selectedSwatch: { borderWidth: 3, borderColor: '#333' },
    button: { marginTop: 10, marginBottom: 40, paddingVertical: 6 }
});