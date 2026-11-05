// src/screens/AddAccountScreen.tsx
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { StyleSheet, Alert, Keyboard, Platform } from 'react-native';
import { TextInput, Button, SegmentedButtons } from 'react-native-paper';
import { addAccount } from '../database/services';
import { AccountType } from '../types/database';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';

export default function AddAccountScreen({ navigation, route }: any) {
    const { colors, isDark } = useAppTheme();
    const { currencySymbol } = useCurrency();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [name, setName] = useState('');
    const [balance, setBalance] = useState('');
    const [type, setType] = useState<AccountType>(route?.params?.initialType || 'CASH');
    const [isSaving, setIsSaving] = useState(false);

    // --- TS FIX: Safely types the timeout regardless of environment ---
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
            Alert.alert('Missing Info', 'Please enter an account name.');
            return;
        }

        const parsedBalance = parseFloat(balance);
        const safeBalance = isNaN(parsedBalance) ? 0 : parsedBalance;

        setIsSaving(true);

        // Track this timeout so we can cancel it if the user leaves the screen
        const dbDelay = setTimeout(async () => {
            if (!isMounted.current) return; // Prevent executing if unmounted

            try {
                await addAccount(name.trim(), type, safeBalance);
                
                if (!isMounted.current) return;

                // Track navigation timeout
                const navDelay = setTimeout(() => {
                    if (isMounted.current) navigation.goBack();
                }, 100);
                timeoutRefs.current.push(navDelay);
                
            } catch (error: any) {
                if (isMounted.current) {
                    setIsSaving(false);
                    Alert.alert(
                        'Database Busy', 
                        error.message || 'The database is currently busy. Please wait a second and press Save again.'
                    );
                }
            }
        }, 300);

        timeoutRefs.current.push(dbDelay);
    };

    return (
        <KeyboardAwareScrollView 
            style={styles.container}
            contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) + 40 }}
            keyboardShouldPersistTaps="handled"
            enableOnAndroid={true}
            extraScrollHeight={Platform.OS === 'ios' ? 20 : 60}
        >
            <SegmentedButtons
                value={type}
                onValueChange={(val) => setType(val as AccountType)}
                buttons={[
                    { value: 'CASH', label: t('manageAccounts.cashAccount'), disabled: isSaving },
                    { value: 'BANK', label: t('manageAccounts.bankAccount'), disabled: isSaving },
                    { value: 'CREDIT', label: t('manageAccounts.creditCard'), disabled: isSaving },
                    { value: 'IOU', label: t('manageAccounts.iouAccount'), disabled: isSaving } 
                ]}
                style={styles.segmented}
                density="small"
            />

            <TextInput
                label={t('manageAccounts.accountNamePlaceholder')}
                defaultValue=""
                onChangeText={setName}
                mode="outlined"
                style={styles.input}
                disabled={isSaving}
                autoCorrect={false}
                spellCheck={false}
                textColor={colors.text}
                outlineColor={colors.border}
                activeOutlineColor={colors.primary}
            />

            <TextInput
                label={t('manageAccounts.openingBalance')}
                defaultValue=""
                onChangeText={setBalance}
                keyboardType="numeric"
                mode="outlined"
                left={<TextInput.Affix text={currencySymbol} />}
                style={styles.input}
                disabled={isSaving}
                autoCorrect={false}
                spellCheck={false}
                textColor={colors.text}
                outlineColor={colors.border}
                activeOutlineColor={colors.primary}
            />

            <Button 
                mode="contained" 
                buttonColor={colors.primary}
                textColor={colors.onPrimary}
                onPress={handleSave} 
                style={styles.button}
                loading={isSaving}
                disabled={isSaving}
            >
                {isSaving ? t('common.loading') : t('manageAccounts.addAccount')}
            </Button>
        </KeyboardAwareScrollView>
    );
}

const createStyles = (colors: AppColors, _isDark: boolean) => StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: colors.background },
    segmented: { marginBottom: 16 },
    input: { marginBottom: 16, backgroundColor: colors.surfaceVariant },
    button: { marginTop: 8, paddingVertical: 6, borderRadius: 8 }
});