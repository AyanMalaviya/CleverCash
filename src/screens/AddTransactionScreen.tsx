// src/screens/AddTransactionScreen.tsx
import React, { useState, useCallback, useRef, useEffect } from 'react';
import { View, StyleSheet, Alert, Keyboard, Image, TouchableOpacity, Modal } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { TextInput, Button, SegmentedButtons, Text, Chip, HelperText, IconButton, Card, Divider, Switch } from 'react-native-paper';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { addTransaction, updateTransaction, getAccounts, getCategories } from '../database/services';
import { guessCategoryWithAI } from '../services/aiService';
import { Account, TransactionType, Category } from '../types/database';
import { posthog } from '../config/posthog';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';

export default function AddTransactionScreen({ route, navigation }: any) {
    const editingTx = route.params?.transactionToEdit;

    const [title, setTitle] = useState(editingTx ? editingTx.title : '');
    const [amount, setAmount] = useState(editingTx ? editingTx.amount.toString() : '');
    const [type, setType] = useState<TransactionType>(editingTx ? editingTx.type : 'EXPENSE');
    const [date, setDate] = useState(editingTx ? new Date(editingTx.date) : new Date());
    const [notes, setNotes] = useState(editingTx ? (editingTx.notes || '') : ''); 
    
    const [selectedAccountId, setSelectedAccountId] = useState<number | null>(editingTx ? editingTx.account_id : null);
    const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(editingTx ? (editingTx.category_id || null) : null);
    
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [isLoadingData, setIsLoadingData] = useState(true);

    const [isIouMode, setIsIouMode] = useState(false);
    const [imageUri, setImageUri] = useState<string | null>(editingTx?.image_uri || null);
    const [isImageModalVisible, setIsImageModalVisible] = useState(false);
    
    const isMounted = useRef(true);
    const timeoutRefs = useRef<ReturnType<typeof setTimeout>[]>([]);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
            timeoutRefs.current.forEach(clearTimeout);
        };
    }, []);

    const sortAccounts = async (rawAccounts: Account[]) => {
        try {
            const savedOrder = await AsyncStorage.getItem('@account_order');
            if (savedOrder) {
                const orderedIds: number[] = JSON.parse(savedOrder);
                return [...rawAccounts].sort((a, b) => {
                    const indexA = orderedIds.indexOf(a.id);
                    const indexB = orderedIds.indexOf(b.id);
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

    const pickImageFromGallery = async () => {
        const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!isMounted.current) return;
        
        if (status !== 'granted') {
            Alert.alert('Permission Denied', 'We need access to your photos to attach a receipt.');
            return;
        }

        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'], 
            allowsEditing: false, 
            quality: 0.3,
        });

        if (!isMounted.current) return;
        if (!result.canceled) {
            setImageUri(result.assets[0].uri);
        }
    };

    const takePhotoWithCamera = async () => {
        const { status } = await ImagePicker.requestCameraPermissionsAsync();
        if (!isMounted.current) return;

        if (status !== 'granted') {
            Alert.alert('Permission Denied', 'We need camera access to snap a receipt.');
            return;
        }

        const result = await ImagePicker.launchCameraAsync({
            allowsEditing: false, 
            quality: 0.3,
        });

        if (!isMounted.current) return;
        if (!result.canceled) {
            setImageUri(result.assets[0].uri);
        }
    };

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            
            const loadDataOnce = async () => {
                setIsLoadingData(true);
                try {
                    const fetchedAccounts = await getAccounts();
                    const fetchedCategories = await getCategories();
                    
                    const sortedAccounts = await sortAccounts(fetchedAccounts);
                    
                    if (isActive && isMounted.current) {
                        setAccounts(sortedAccounts); 
                        setCategories(fetchedCategories);
                        
                        if (editingTx) {
                            const acc = sortedAccounts.find(a => a.id === editingTx.account_id);
                            if (acc && acc.type === 'IOU') setIsIouMode(true);
                        } else {
                            const standardAccounts = sortedAccounts.filter(a => a.type !== 'IOU');
                            if (standardAccounts.length > 0 && !selectedAccountId) {
                                setSelectedAccountId(standardAccounts[0].id);
                            }
                        }
                    }
                } catch (error) {
                    if (isMounted.current) console.error("Failed to load screen data:", error);
                } finally {
                    if (isActive && isMounted.current) setIsLoadingData(false);
                }
            };
            
            loadDataOnce();
            return () => { isActive = false; };
        }, []) 
    );

    const visibleAccounts = accounts.filter(a => isIouMode ? a.type === 'IOU' : a.type !== 'IOU');

    const handleIouToggle = (val: boolean) => {
        Keyboard.dismiss();
        setIsIouMode(val);
        const newVisible = accounts.filter(a => val ? a.type === 'IOU' : a.type !== 'IOU');
        if (newVisible.length > 0) {
            setSelectedAccountId(newVisible[0].id);
        } else {
            setSelectedAccountId(null);
        }
    };

    const handleSave = async () => {
        Keyboard.dismiss(); 

        if (!title.trim() || !amount || !selectedAccountId) {
            Alert.alert('Missing Info', 'Please fill in a title, amount, and select an account/person.');
            return;
        }

        const numericAmount = parseFloat(amount);
        if (isNaN(numericAmount) || numericAmount <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid number greater than zero.');
            return;
        }

        setIsSaving(true);
        const finalNotes = notes.trim() || null; 

        const executeDatabaseWrite = async (finalCategoryId: number | null) => {
            if (!isMounted.current) return;
            
            try {
                if (editingTx) {
                    await updateTransaction(
                        editingTx.id, numericAmount, type, selectedAccountId, title.trim(), date.toISOString(), finalCategoryId, imageUri, finalNotes
                    );
                } else {
                    await addTransaction(
                        numericAmount, type, selectedAccountId, title.trim(), finalCategoryId, finalNotes, imageUri
                    );
                }
                
                posthog?.capture('ledger_transaction_saved', {
                    action: editingTx ? 'updated' : 'created',
                    transaction_type: type,
                    is_iou: isIouMode,
                    category_assignment: finalCategoryId && !selectedCategoryId ? 'ai' : (finalCategoryId ? 'manual' : 'none'),
                    has_receipt: Boolean(imageUri),
                    has_notes: Boolean(finalNotes)
                });
                
                if (isMounted.current) navigation.goBack();
                
            } catch (error: any) {
                if (isMounted.current) {
                    console.error("Save Error:", error);
                    Alert.alert('Database Error', 'Failed to save transaction. Please try again.');
                    setIsSaving(false);
                }
            }
        };

        // 1. If user already picked a category, save immediately.
        if (selectedCategoryId) {
            await executeDatabaseWrite(selectedCategoryId);
            return;
        }

        // 2. Wait for AI response safely
        const aiGuessedId = await guessCategoryWithAI(title, categories);
        
        if (!isMounted.current) return; 
        
        // 3. --- FIX: Prompt user if AI fails ---
        if (aiGuessedId !== null) {
            // AI Succeeded, save immediately!
            await executeDatabaseWrite(aiGuessedId); 
        } else {
            // AI Failed, prompt the user
            Alert.alert(
                "Category Unavailable",
                "The AI couldn't automatically categorize this transaction (Network issue or unclear title).\n\nWould you like to pick a category manually or save it anyway?",
                [
                    { 
                        text: "Pick Manually", 
                        style: "cancel",
                        onPress: () => {
                            if (isMounted.current) setIsSaving(false); // Unlocks the UI so they can pick!
                        }
                    },
                    { 
                        text: "Save Anyway", 
                        style: "default",
                        onPress: async () => {
                            await executeDatabaseWrite(null); // Saves it as uncategorized
                        }
                    }
                ]
            );
        }
    };

    const navigateSafely = (screenName: string) => {
        Keyboard.dismiss();
        const navDelay = setTimeout(() => { 
            if (isMounted.current) navigation.navigate(screenName); 
        }, 50);
        timeoutRefs.current.push(navDelay);
    };

    return (
        <KeyboardAwareScrollView 
            style={styles.container} 
            showsVerticalScrollIndicator={false} 
            keyboardShouldPersistTaps="handled"
            enableOnAndroid={true} 
            extraScrollHeight={20} 
        >
            
            <View style={{ marginBottom: 24, marginTop: 8 }}>
                <SegmentedButtons
                    value={type}
                    onValueChange={(val) => setType(val as TransactionType)}
                    buttons={[
                        { 
                            value: 'EXPENSE', 
                            label: isIouMode ? 'I Lent Them' : 'Expense', 
                            checkedColor: '#fff', 
                            style: type === 'EXPENSE' ? { backgroundColor: '#ff3b30' } : {},
                            disabled: isSaving || isLoadingData,
                        },
                        { 
                            value: 'INCOME', 
                            label: isIouMode ? 'They Paid Me' : 'Income', 
                            checkedColor: '#fff', 
                            style: type === 'INCOME' ? { backgroundColor: '#34c759' } : {},
                            disabled: isSaving || isLoadingData,
                        }
                    ]}
                />
            </View>

            <Card style={styles.formCard}>
                <Card.Content style={{ gap: 16 }}>
                    <TextInput 
                        label={isIouMode ? "Reason (e.g. Dinner, Movie Tickets)" : "Title (e.g. Starbucks, Salary)"} 
                        value={title} onChangeText={setTitle} 
                        mode="outlined" activeOutlineColor={type === 'EXPENSE' ? '#ff3b30' : '#34c759'}
                        disabled={isSaving || isLoadingData}
                    />
                    
                    <TextInput 
                        label="Amount" 
                        value={amount} onChangeText={setAmount} 
                        keyboardType="numeric" 
                        mode="outlined" activeOutlineColor={type === 'EXPENSE' ? '#ff3b30' : '#34c759'}
                        left={<TextInput.Affix text="₹" />} 
                        disabled={isSaving || isLoadingData}
                    />

                    <Button 
                        mode="outlined" icon="calendar" 
                        onPress={() => { Keyboard.dismiss(); setShowDatePicker(true); }} 
                        textColor="#333" style={{ borderColor: '#ccc', borderRadius: 8, paddingVertical: 4 }}
                        disabled={isSaving || isLoadingData}
                    >
                        {date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}
                    </Button>
                </Card.Content>
            </Card>
            
            {showDatePicker && (
                <DateTimePicker 
                    value={date} mode="date" display="default" 
                    onValueChange={(event, selectedDate) => { setShowDatePicker(false); if (selectedDate) setDate(selectedDate); }} 
                />
            )}

            <View style={styles.sectionContainer}>
                <View style={styles.headerRow}>
                    <Text variant="titleMedium" style={styles.label}>{isIouMode ? 'Person (IOU)' : 'Account'}</Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Text style={{ fontSize: 12, color: '#888', marginRight: 8, fontWeight: 'bold' }}>IOU MODE</Text>
                        <Switch value={isIouMode} onValueChange={handleIouToggle} color="#6200ee" style={{ transform: [{ scale: 0.8 }] }} disabled={isSaving || isLoadingData} />
                    </View>
                </View>
                
                {visibleAccounts.length === 0 && !isLoadingData ? (
                    <View style={{ alignItems: 'center', backgroundColor: '#fff', padding: 16, borderRadius: 12, borderWidth: 1, borderColor: '#eee' }}>
                        <Text style={{ color: '#888', marginBottom: 8 }}>{isIouMode ? 'No IOU accounts found.' : 'No bank/cash accounts found.'}</Text>
                        <Button mode="contained" buttonColor="#333" compact onPress={() => navigateSafely('AddAccount')}>+ Create {isIouMode ? 'Person' : 'Account'}</Button>
                    </View>
                ) : (
                    <>
                        <View style={styles.wrapContainer}>
                            {visibleAccounts.map(acc => {
                                const isSelected = selectedAccountId === acc.id;
                                return (
                                    <Chip 
                                        key={acc.id} selected={isSelected} 
                                        onPress={() => { Keyboard.dismiss(); setSelectedAccountId(acc.id); }} 
                                        style={[styles.gridChip, isSelected && { backgroundColor: '#6200ee' }]} 
                                        showSelectedOverlay
                                        textStyle={[styles.chipText, isSelected && { color: '#fff', fontWeight: 'bold' }]}
                                        disabled={isSaving}
                                    >
                                        {acc.name}
                                    </Chip>
                                );
                            })}
                        </View>
                        <TouchableOpacity style={{ marginTop: 12, alignSelf: 'flex-start' }} onPress={() => navigateSafely('AddAccount')} disabled={isSaving}>
                            <Text style={{ color: '#6200ee', fontWeight: 'bold', fontSize: 13 }}>+ Add new {isIouMode ? 'person' : 'account'}</Text>
                        </TouchableOpacity>
                    </>
                )}
            </View>

            <View style={styles.sectionContainer}>
                <View style={styles.headerRow}>
                    <Text variant="titleMedium" style={styles.label}>Category <Text style={{color: '#999', fontSize: 12}}>(Auto AI if empty)</Text></Text>
                    <Button mode="text" compact onPress={() => navigateSafely('AddCategory')} textColor="#6200ee" disabled={isSaving}>+ New</Button>
                </View>
                
                {categories.length === 0 && !isLoadingData ? (
                    <HelperText type="info" visible={true}>No categories found.</HelperText>
                ) : (
                    <View style={styles.wrapContainer}>
                        {categories.map(cat => {
                            const isSelected = selectedCategoryId === cat.id;
                            return (
                                <Chip 
                                    key={cat.id} selected={isSelected} 
                                    onPress={() => { Keyboard.dismiss(); setSelectedCategoryId(isSelected ? null : cat.id); }} 
                                    style={[styles.gridChip, isSelected && { backgroundColor: cat.color || '#6200ee' }]} 
                                    showSelectedOverlay 
                                    icon={cat.icon || undefined}
                                    textStyle={[styles.chipText, isSelected && { color: '#fff', fontWeight: 'bold' }]}
                                    disabled={isSaving}
                                >
                                    {cat.name}
                                </Chip>
                            );
                        })}
                    </View>
                )}
            </View>

            <Card style={styles.formCard}>
                <Card.Content style={{ gap: 16 }}>
                    <TextInput 
                        label="Notes (Optional)" 
                        value={notes} onChangeText={setNotes} 
                        mode="outlined" multiline numberOfLines={3}
                        activeOutlineColor="#ccc"
                        placeholder="Add context to this transaction..."
                        disabled={isSaving}
                    />
                    
                    <Divider />
                    
                    <Text variant="labelLarge" style={{ color: '#555', marginBottom: -8 }}>Attached Receipt</Text>
                    <View style={{ flexDirection: 'row', gap: 12 }}>
                        <Button 
                            mode="outlined" compact icon="camera" 
                            onPress={takePhotoWithCamera} 
                            disabled={isSaving} style={{ flex: 1, borderColor: '#ccc' }} textColor="#555"
                        >
                            Camera
                        </Button>
                        <Button 
                            mode="outlined" compact icon="image" 
                            onPress={pickImageFromGallery} 
                            disabled={isSaving} style={{ flex: 1, borderColor: '#ccc' }} textColor="#555"
                        >
                            Gallery
                        </Button>
                    </View>

                    {imageUri && (
                        <View style={{ position: 'relative', marginTop: 8 }}>
                            <TouchableOpacity activeOpacity={0.8} onPress={() => setIsImageModalVisible(true)}>
                                <Image source={{ uri: imageUri }} style={{ width: '100%', height: 180, borderRadius: 12, backgroundColor: '#f0f0f0' }} resizeMode="cover" />
                            </TouchableOpacity>
                            <IconButton 
                                icon="close-circle" iconColor="#ff3b30" size={26} 
                                style={{ position: 'absolute', top: -10, right: -10, backgroundColor: '#fff', elevation: 2 }} 
                                onPress={() => setImageUri(null)} 
                            />
                        </View>
                    )}
                </Card.Content>
            </Card>

            <Button 
                mode="contained" 
                onPress={handleSave} 
                style={[styles.button, { backgroundColor: type === 'EXPENSE' ? '#ff3b30' : '#34c759' }]}
                loading={isSaving || isLoadingData}
                disabled={isSaving || isLoadingData || accounts.length === 0} 
            >
                {isSaving ? 'Processing...' : editingTx ? 'Save Changes' : 'Save Transaction'}
            </Button>
            
            <View style={{ height: 60 }} />

            {/* FULL SCREEN IMAGE MODAL */}
            <Modal visible={isImageModalVisible} transparent={true} animationType="fade" onRequestClose={() => setIsImageModalVisible(false)}>
                <View style={styles.modalBackground}>
                    <TouchableOpacity style={styles.closeModalArea} onPress={() => setIsImageModalVisible(false)} />
                    {imageUri && (
                        <Image source={{ uri: imageUri }} style={styles.fullScreenImage} resizeMode="contain" />
                    )}
                    <IconButton 
                        icon="close" iconColor="#fff" size={30} 
                        style={styles.closeModalButton} 
                        onPress={() => setIsImageModalVisible(false)} 
                    />
                </View>
            </Modal>
        </KeyboardAwareScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: '#f5f5f5' },
    formCard: { backgroundColor: '#fff', borderRadius: 16, marginBottom: 20, elevation: 1 },
    sectionContainer: { marginBottom: 24 },
    label: { color: '#333', fontWeight: 'bold' },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
    gridChip: { backgroundColor: '#e0e0e0', margin: 4, borderRadius: 8 },
    wrapContainer: { flexDirection: 'row', flexWrap: 'wrap', marginTop: -4, marginLeft: -4 },
    chipText: { fontSize: 13 },
    button: { marginTop: 8, paddingVertical: 8, borderRadius: 12 },
    
    // Modal Styles
    modalBackground: { flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.9)', justifyContent: 'center', alignItems: 'center' },
    fullScreenImage: { width: '100%', height: '80%' },
    closeModalArea: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
    closeModalButton: { position: 'absolute', top: 40, right: 20, backgroundColor: 'rgba(255,255,255,0.2)' }
});