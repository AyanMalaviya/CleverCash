// src/screens/AddScheduleScreen.tsx
import React, { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { View, StyleSheet, Alert, Keyboard, Linking, Platform } from 'react-native';
import { TextInput as PaperInput, Button, Text, Chip, ActivityIndicator } from 'react-native-paper';
import { NativeDateTimePicker, NativeSegmentedControl, RelatedScreenLink } from '../components/ui';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { APP_ROUTES } from '../navigation/routes';
import * as Notifications from 'expo-notifications';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
    schedulePaymentNotification,
    cancelNotificationsForSchedule,
    syncScheduledPaymentNotifications,
} from '../services/NotificationService';

import { addScheduledPayment, updateScheduledPayment, getAccounts, getCategoriesOrdered, getScheduledPaymentById } from '../database/services';
import { Account, Category, ScheduledPayment } from '../types/database';
import { KeyboardAwareScrollView, KeyboardToolbar } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { CategoryIcon } from '../components/CategoryIcon';
import { showActionFeedback } from '../services/FeedbackToastService';

type FrequencyType = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY' | 'ONCE';

export default function AddScheduleScreen() {
    const router = useRouter();
    const localParams = useLocalSearchParams<{ scheduleId?: string }>();
    const { colors, isDark } = useAppTheme();
    const { currencySymbol } = useCurrency();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const scheduleIdParam = localParams.scheduleId ? Number(localParams.scheduleId) : null;
    const [editingItem, setEditingItem] = useState<ScheduledPayment | null>(null);

    const [title, setTitle] = useState('');
    const [amount, setAmount] = useState('');
    const [type, setType] = useState<'INCOME' | 'EXPENSE'>('EXPENSE');
    const [frequency, setFrequency] = useState<FrequencyType>('MONTHLY');
    
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [selectedAccountId, setSelectedAccountId] = useState<number | null>(null);
    
    const [categories, setCategories] = useState<Category[]>([]);
    const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
    
    const [isSaving, setIsSaving] = useState(false);
    const [startDate, setStartDate] = useState(() => new Date());
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [showTimePicker, setShowTimePicker] = useState(false);

    // --- OPTIMIZATION: Track mounted state to prevent memory leaks ---
    const isMounted = useRef(true);
    const savingRef = useRef(false);
    const timeoutRefs = useRef<ReturnType<typeof setTimeout>[]>([]);

    useEffect(() => {
        isMounted.current = true;
        const timeouts = timeoutRefs.current;
        return () => {
            isMounted.current = false;
            // Cleanup all pending timeouts when screen unmounts
            timeouts.forEach(clearTimeout);
        };
    }, []);

    const hydratedScheduleIdRef = useRef<number | null>(null);
    const hasLoadedAccountsRef = useRef(false);
    const selectedAccountIdRef = useRef(selectedAccountId);
    useEffect(() => {
        selectedAccountIdRef.current = selectedAccountId;
    }, [selectedAccountId]);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadFormData = async () => {
                try {
                    const [rawAccounts, fetchedCategories, loadedSchedule] = await Promise.all([
                        getAccounts(),
                        getCategoriesOrdered(),
                        scheduleIdParam && hydratedScheduleIdRef.current !== scheduleIdParam
                            ? getScheduledPaymentById(scheduleIdParam)
                            : Promise.resolve(null),
                    ]);
                    const fetchedAccounts = rawAccounts.filter(a => a.type !== 'IOU');
                    
                    if (isActive) {
                        hasLoadedAccountsRef.current = true;
                        setAccounts(fetchedAccounts);
                        setCategories(fetchedCategories);
                        if (loadedSchedule) {
                            hydratedScheduleIdRef.current = loadedSchedule.id;
                            setEditingItem(loadedSchedule);
                            setTitle(loadedSchedule.title);
                            setAmount(loadedSchedule.amount.toString());
                            setType(loadedSchedule.type);
                            setFrequency(loadedSchedule.frequency as FrequencyType);
                            setSelectedAccountId(loadedSchedule.account_id);
                            setSelectedCategoryId(loadedSchedule.category_id ?? null);
                            setStartDate(new Date(loadedSchedule.next_due_date));
                        } else if (fetchedAccounts.length > 0 && !selectedAccountIdRef.current && !scheduleIdParam) {
                            setSelectedAccountId(fetchedAccounts[0].id);
                        }
                    }
                } finally {
                    if (isActive) setIsLoading(false);
                }
            };
            loadFormData();
            return () => { isActive = false; };
        }, [scheduleIdParam])
    );

    const handleSave = async () => {
        Keyboard.dismiss();
        if (savingRef.current || isSaving) {
            showActionFeedback('Saving schedule, please wait...');
            return;
        }
        if (!title.trim() || !amount || !selectedAccountId) {
            Alert.alert('Error', 'Please fill in Title, Amount, and Account.');
            return;
        }

        const numericAmount = parseFloat(amount);
        if (isNaN(numericAmount) || numericAmount <= 0) {
            Alert.alert('Error', 'Please enter a valid amount.');
            return;
        }

        savingRef.current = true;
        setIsSaving(true);
        try {
            let savedScheduleId: number | undefined = undefined;
            if (editingItem) {
                await updateScheduledPayment(
                    editingItem.id, numericAmount, type, selectedAccountId, title.trim(), frequency, startDate.toISOString(), null, editingItem.is_active, selectedCategoryId
                );
                savedScheduleId = editingItem.id;
            } else {
                savedScheduleId = await addScheduledPayment(
                    numericAmount, type, selectedAccountId, title.trim(), frequency, startDate.toISOString(), selectedCategoryId
                );
            }
            
            if (!isMounted.current) return;

            // Check native notifications
            const { status: existingStatus } = await Notifications.getPermissionsAsync();
            let finalStatus = existingStatus;
            
            if (existingStatus !== 'granted') {
                const { status } = await Notifications.requestPermissionsAsync();
                finalStatus = status;
            }

            if (!isMounted.current) return;

            if (finalStatus !== 'granted') {
                savingRef.current = false;
                setIsSaving(false);
                Alert.alert(
                    "Schedule Saved!",
                    "Your notifications are disabled. You will NOT receive an alarm for this payment unless you enable them.",
                    [
                        { text: "Skip", onPress: () => { if (isMounted.current) router.back(); } },
                        { text: "Fix in Settings", onPress: () => {
                            Linking.openSettings();
                            if (isMounted.current) router.back();
                        }}
                    ]
                );
            } else {
                const isEditedInactive = Boolean(editingItem && editingItem.is_active === 0);
                if (isEditedInactive && savedScheduleId !== undefined) {
                    await cancelNotificationsForSchedule(savedScheduleId);
                } else {
                    await schedulePaymentNotification(
                        title.trim(),
                        numericAmount,
                        startDate,
                        frequency,
                        {
                            scheduleId: savedScheduleId,
                            accountId: selectedAccountId,
                            categoryId: selectedCategoryId,
                            paymentType: type,
                        },
                        { allowImmediatePastGrace: true }
                    );
                    await syncScheduledPaymentNotifications();
                }

                if (!isMounted.current) return;
                
                const navDelay = setTimeout(() => { 
                    if (isMounted.current) router.back(); 
                }, 100);
                
                timeoutRefs.current.push(navDelay);
            }
        } catch (error: any) {
            savingRef.current = false;
            if (isMounted.current) {
                console.error(error);
                setIsSaving(false);
                Alert.alert('Error', error.message || 'Failed to save schedule.');
            }
        }
    };

    const formattedDate = startDate.toLocaleDateString();
    const formattedTime = startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    if (isLoading) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color={colors.primary} />
            </View>
        );
    }

    return (
        <>
            <KeyboardAwareScrollView 
                style={styles.container} 
                contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) + 64 }}
                keyboardShouldPersistTaps="handled"
                bottomOffset={68}
            >
            <NativeSegmentedControl
                value={type}
                onValueChange={(val) => {
                    setType(val);
                    setSelectedCategoryId(null);
                }}
                options={[
                    { value: 'INCOME', label: t('common.income'), disabled: isSaving },
                    { value: 'EXPENSE', label: t('common.expense'), disabled: isSaving },
                ]}
                style={styles.segmented}
            />

            <PaperInput
                label={t('schedules.scheduleNamePlaceholder')}
                defaultValue={title}
                onChangeText={setTitle}
                mode="outlined"
                autoCorrect={false}
                spellCheck={false}
                style={styles.input}
                disabled={isSaving}
                textColor={colors.text}
                outlineColor={colors.border}
                activeOutlineColor={colors.primary}
            />

            <PaperInput
                label={`${t('schedules.amountPerCycle')} (${currencySymbol})`}
                defaultValue={amount}
                onChangeText={setAmount}
                keyboardType="numeric"
                mode="outlined"
                autoCorrect={false}
                spellCheck={false}
                left={<PaperInput.Affix text={currencySymbol} />}
                style={styles.input}
                disabled={isSaving}
                textColor={colors.text}
                outlineColor={colors.border}
                activeOutlineColor={colors.primary}
            />

            <Text variant="titleMedium" style={styles.label}>{t('schedules.frequency')}:</Text>
            <NativeSegmentedControl
                value={frequency}
                onValueChange={setFrequency}
                options={[
                    { value: 'ONCE', label: t('schedules.once'), disabled: isSaving },
                    { value: 'WEEKLY', label: t('schedules.weekly'), disabled: isSaving },
                    { value: 'MONTHLY', label: t('schedules.monthly'), disabled: isSaving },
                ]}
                style={styles.segmented}
            />

            <Text variant="titleMedium" style={[styles.label, { marginTop: 12 }]}>{t('schedules.firstAlertDateTime')}</Text>
            <View style={styles.dateTimeRow}>
                <Button 
                    mode="outlined" 
                    icon="calendar" 
                    onPress={() => !isSaving && setShowDatePicker(true)} 
                    style={[styles.dateTimeBtn, { borderColor: colors.border }]} 
                    textColor={colors.text}
                    disabled={isSaving}
                >
                    {formattedDate}
                </Button>
                <Button 
                    mode="outlined" 
                    icon="clock-outline" 
                    onPress={() => !isSaving && setShowTimePicker(true)} 
                    style={[styles.dateTimeBtn, { borderColor: colors.border }]} 
                    textColor={colors.text}
                    disabled={isSaving}
                >
                    {formattedTime}
                </Button>
            </View>

            {showDatePicker && (
                <NativeDateTimePicker
                    value={startDate}
                    mode="date"
                    display="default"
                    onValueChange={(_event, selectedDate) => {
                        setShowDatePicker(false);
                        if (selectedDate) {
                            const newDate = new Date(startDate);
                            newDate.setFullYear(selectedDate.getFullYear(), selectedDate.getMonth(), selectedDate.getDate());
                            setStartDate(newDate);
                        }
                    }}
                    onDismiss={() => setShowDatePicker(false)}
                />
            )}

            {showTimePicker && (
                <NativeDateTimePicker
                    value={startDate}
                    mode="time"
                    display="default"
                    onValueChange={(_event, selectedDate) => {
                        setShowTimePicker(false);
                        if (selectedDate) {
                            const newDate = new Date(startDate);
                            newDate.setHours(selectedDate.getHours(), selectedDate.getMinutes(), 0, 0);
                            setStartDate(newDate);
                        }
                    }}
                    onDismiss={() => setShowTimePicker(false)}
                />
            )}

            <Text variant="titleMedium" style={[styles.label, { marginTop: 12 }]}>{t('schedules.destinationAccount')}</Text>
            
            {accounts.length === 0 ? (
                <Text style={{ fontStyle: 'italic', color: colors.textSecondary, marginBottom: 16 }}>
                    No accounts found. Please add an account first.
                </Text>
            ) : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
                    {accounts.map(acc => {
                        const isSelected = selectedAccountId === acc.id;
                        return (
                            <Chip
                                key={acc.id}
                                selected={isSelected}
                                onPress={() => { Keyboard.dismiss(); setSelectedAccountId(acc.id); }}
                                style={[
                                    { backgroundColor: colors.chipBg },
                                    isSelected && {
                                        backgroundColor: isDark ? '#6366f1' : colors.primary,
                                        borderColor: isDark ? '#818cf8' : colors.primary,
                                        borderWidth: 1,
                                    }
                                ]}
                                showSelectedOverlay
                                disabled={isSaving}
                                icon={() => <MaterialCommunityIcons name={acc.type === 'BANK' ? 'bank' : acc.type === 'CREDIT' ? 'credit-card' : acc.type === 'IOU' ? 'handshake-outline' : 'cash'} size={16} color={isSelected ? '#ffffff' : colors.textSecondary} />}
                                textStyle={isSelected ? { color: '#ffffff', fontWeight: 'bold' } : { color: colors.chipText }}
                            >
                                {acc.name}
                            </Chip>
                        );
                    })}
                </View>
            )}

            <Text variant="titleMedium" style={styles.label}>{t('schedules.categoryOptional')}</Text>
            
            {categories.length === 0 ? (
                <Text style={{ fontStyle: 'italic', color: colors.textSecondary, marginBottom: 16 }}>
                    No categories found. Create one to organize your spending.
                </Text>
            ) : (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
                    <Chip
                        selected={selectedCategoryId === null}
                        onPress={() => { Keyboard.dismiss(); setSelectedCategoryId(null); }}
                        style={[{ backgroundColor: colors.chipBg }, selectedCategoryId === null && { backgroundColor: colors.primary }]}
                        showSelectedOverlay
                        disabled={isSaving}
                        textStyle={selectedCategoryId === null ? { color: colors.onPrimary, fontWeight: 'bold' } : { color: colors.chipText }}
                    >
                        {t('common.none')}
                    </Chip>
                    
                    {categories.map(cat => {
                        const isSelected = selectedCategoryId === cat.id;
                        return (
                            <Chip
                                key={cat.id}
                                selected={isSelected}
                                onPress={() => { Keyboard.dismiss(); setSelectedCategoryId(isSelected ? null : cat.id); }}
                                style={[{ backgroundColor: colors.chipBg }, isSelected && { backgroundColor: colors.primary }]}
                                showSelectedOverlay
                                disabled={isSaving}
                                icon={() => (
                                    <CategoryIcon
                                        icon={cat.icon || 'folder'}
                                        size={16}
                                        color={isSelected ? colors.onPrimary : colors.textSecondary}
                                    />
                                )}
                                textStyle={isSelected ? { color: colors.onPrimary, fontWeight: 'bold' } : { color: colors.chipText }}
                            >
                                {cat.name}
                            </Chip>
                        );
                    })}
                </View>
            )}

            <Button 
                mode="contained" 
                buttonColor={colors.primary}
                textColor={colors.onPrimary}
                onPress={handleSave} 
                style={styles.button} 
                loading={isSaving} 
                disabled={isSaving}
            >
                {isSaving ? t('common.loading') : editingItem ? t('schedules.updateSchedule') : t('schedules.addSchedule')}
            </Button>
            <RelatedScreenLink
                testID="add-schedule-notifications-link"
                icon="bell-cog-outline"
                prompt="Reminder & payday alert settings?"
                actionLabel="Notifications"
                onPress={() => router.push(APP_ROUTES.NOTIFICATION_SETTINGS)}
                style={{ marginTop: 14 }}
            />
            <View style={[styles.bottomPadding, { height: Math.max(insets.bottom, 16) + 40 }]} />
            </KeyboardAwareScrollView>
            {Platform.OS !== 'web' && <KeyboardToolbar insets={insets} />}
        </>
    );
}

const createStyles = (colors: AppColors, _isDark: boolean) => StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: colors.background },
    segmented: { marginBottom: 16 },
    input: { marginBottom: 16, backgroundColor: colors.surfaceVariant },
    label: { marginBottom: 8, color: colors.text },
    dateTimeRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
    dateTimeBtn: { flex: 1, backgroundColor: colors.surfaceVariant },
    scrollWrapper: { marginBottom: 16 },
    chipContainer: { gap: 8, paddingVertical: 4 },
    chip: { marginRight: 8, backgroundColor: colors.chipBg },
    button: { marginTop: 10, paddingVertical: 6, borderRadius: 8 },
    bottomPadding: { height: 40 }
});