// src/screens/AddAccountScreen.tsx
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { StyleSheet, Alert, Keyboard, Platform, View, TouchableOpacity } from 'react-native';
import { TextInput, Button, Text } from 'react-native-paper';
import { NativeSegmentedControl, RelatedScreenLink } from '../components/ui';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { APP_ROUTES } from '../navigation/routes';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { addAccount } from '../database/services';
import { AccountType } from '../types/database';
import { KeyboardAwareScrollView, KeyboardToolbar } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { showActionFeedback } from '../services/FeedbackToastService';
import { playMajorFeedback } from '../services/FeedbackEffectsService';

export default function AddAccountScreen({ navigation, route }: any = {}) {
    const router = useRouter();
    const localParams = useLocalSearchParams<{ initialType?: string }>();
    const { colors, isDark } = useAppTheme();
    const { currencySymbol } = useCurrency();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const resolvedInitialType = (localParams.initialType || route?.params?.initialType || 'CASH') as AccountType;

    const [name, setName] = useState('');
    const [balance, setBalance] = useState('');
    const [type, setType] = useState<AccountType>(resolvedInitialType);
    const [iouDirection, setIouDirection] = useState<'THEY_OWE' | 'YOU_OWE'>('THEY_OWE');
    const [isSaving, setIsSaving] = useState(false);

    // --- TS FIX: Safely types the timeout regardless of environment ---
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

    const handleSave = async () => {
        Keyboard.dismiss();
        if (savingRef.current || isSaving) {
            showActionFeedback('Adding account, please wait...');
            return;
        }

        if (!name.trim()) {
            Alert.alert('Missing Info', 'Please enter an account name.');
            return;
        }

        const parsedBalance = parseFloat(balance);
        const numericBalance = isNaN(parsedBalance) ? 0 : parsedBalance;
        const absBalance = Math.abs(numericBalance);
        const safeBalance =
            type === 'IOU' && absBalance > 0
                ? (iouDirection === 'YOU_OWE' ? -absBalance : absBalance)
                : numericBalance;

        savingRef.current = true;
        setIsSaving(true);

        // Track this timeout so we can cancel it if the user leaves the screen
        const dbDelay = setTimeout(async () => {
            if (!isMounted.current) {
                savingRef.current = false;
                return; // Prevent executing if unmounted
            }

            try {
                await addAccount(name.trim(), type, safeBalance);
                void playMajorFeedback('account');
                
                if (!isMounted.current) return;

                // Track navigation timeout
                const navDelay = setTimeout(() => {
                    if (isMounted.current) {
                        if (navigation?.goBack) navigation.goBack();
                        else router.back();
                    }
                }, 100);
                timeoutRefs.current.push(navDelay);
                
            } catch (error: any) {
                savingRef.current = false;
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
        <>
            <KeyboardAwareScrollView 
                style={styles.container}
                contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 24) + 64 }}
                keyboardShouldPersistTaps="handled"
                bottomOffset={68}
            >
            <NativeSegmentedControl
                value={type}
                onValueChange={setType}
                options={[
                    { value: 'CASH', label: t('manageAccounts.cashAccount'), disabled: isSaving },
                    { value: 'BANK', label: t('manageAccounts.bankAccount'), disabled: isSaving },
                    { value: 'CREDIT', label: t('manageAccounts.creditCard'), disabled: isSaving },
                    { value: 'IOU', label: t('manageAccounts.iouAccount'), disabled: isSaving },
                ]}
                style={styles.segmented}
            />

            <TextInput
                testID="account-name-input"
                accessibilityLabel={t('manageAccounts.accountNamePlaceholder')}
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
                testID="opening-balance-input"
                accessibilityLabel={t('manageAccounts.openingBalance')}
                label={t('manageAccounts.openingBalance')}
                defaultValue=""
                onChangeText={(txt) => {
                    setBalance(txt);
                    if (type === 'IOU' && txt.trim().startsWith('-')) {
                        setIouDirection('YOU_OWE');
                    }
                }}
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

            {type === 'IOU' && (
                <View style={styles.iouDirectionContainer}>
                    <Text style={[styles.iouDirectionLabel, { color: colors.textSecondary }]}>
                        Who owes whom for this opening balance?
                    </Text>
                    <View style={styles.iouDirectionRow}>
                        <TouchableOpacity
                            testID="iou-direction-they-owe"
                            activeOpacity={0.75}
                            disabled={isSaving}
                            onPress={() => setIouDirection('THEY_OWE')}
                            style={[
                                styles.iouDirectionBtn,
                                {
                                    borderColor: iouDirection === 'THEY_OWE' ? '#10b981' : colors.border,
                                    backgroundColor:
                                        iouDirection === 'THEY_OWE'
                                            ? (isDark ? 'rgba(16,185,129,0.16)' : '#ecfdf5')
                                            : colors.surfaceVariant,
                                },
                            ]}
                        >
                            <MaterialCommunityIcons
                                name="arrow-bottom-left"
                                size={16}
                                color={iouDirection === 'THEY_OWE' ? '#10b981' : colors.textSecondary}
                            />
                            <Text
                                style={[
                                    styles.iouDirectionBtnText,
                                    { color: iouDirection === 'THEY_OWE' ? '#10b981' : colors.text },
                                ]}
                            >
                                They owe you
                            </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                            testID="iou-direction-you-owe"
                            activeOpacity={0.75}
                            disabled={isSaving}
                            onPress={() => setIouDirection('YOU_OWE')}
                            style={[
                                styles.iouDirectionBtn,
                                {
                                    borderColor: iouDirection === 'YOU_OWE' ? colors.error : colors.border,
                                    backgroundColor:
                                        iouDirection === 'YOU_OWE'
                                            ? (isDark ? 'rgba(239,68,68,0.16)' : '#fef2f2')
                                            : colors.surfaceVariant,
                                },
                            ]}
                        >
                            <MaterialCommunityIcons
                                name="arrow-top-right"
                                size={16}
                                color={iouDirection === 'YOU_OWE' ? colors.error : colors.textSecondary}
                            />
                            <Text
                                style={[
                                    styles.iouDirectionBtnText,
                                    { color: iouDirection === 'YOU_OWE' ? colors.error : colors.text },
                                ]}
                            >
                                You owe them
                            </Text>
                        </TouchableOpacity>
                    </View>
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
                {isSaving ? t('common.loading') : t('manageAccounts.addAccount')}
            </Button>
            <RelatedScreenLink
                testID="add-account-fix-balance-link"
                icon="scale-balance"
                prompt="Updating an existing balance?"
                actionLabel="Fix Balances"
                onPress={() => router.push(APP_ROUTES.BALANCE_FIX)}
                style={{ marginTop: 14 }}
            />
            </KeyboardAwareScrollView>
            {Platform.OS !== 'web' && <KeyboardToolbar insets={insets} />}
        </>
    );
}

const createStyles = (colors: AppColors, _isDark: boolean) => StyleSheet.create({
    container: { flex: 1, padding: 16, backgroundColor: colors.background },
    segmented: { marginBottom: 16 },
    input: { marginBottom: 16, backgroundColor: colors.surfaceVariant },
    iouDirectionContainer: { marginTop: -4, marginBottom: 16 },
    iouDirectionLabel: { fontSize: 12, fontWeight: '600', marginBottom: 8 },
    iouDirectionRow: { flexDirection: 'row', gap: 10 },
    iouDirectionBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: 10,
        paddingHorizontal: 10,
        borderRadius: 10,
        borderWidth: 1.5,
    },
    iouDirectionBtnText: { fontSize: 13, fontWeight: '700' },
    button: { marginTop: 8, paddingVertical: 6, borderRadius: 8 }
});