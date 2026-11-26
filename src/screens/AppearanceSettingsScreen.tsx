// src/screens/AppearanceSettingsScreen.tsx
import React, { useState, useEffect, useMemo } from 'react';
import { StyleSheet, View, ScrollView, TouchableOpacity, Alert, useWindowDimensions } from 'react-native';
import { Card, Text, Dialog, Portal, Button, Divider, RadioButton } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppTheme, AppColors, ThemeMode, IconTheme } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { TIMEZONE_OPTIONS, loadStoredTimezone, saveAppTimezone, DEFAULT_TIMEZONE } from '../utils/dateUtils';
import { AppIcon3D } from '../components/AppIcon3D';

export default function AppearanceSettingsScreen({ navigation }: any) {
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const { themeMode, setThemeMode, iconTheme, setIconTheme, colors, isDark } = useAppTheme();
    const { t } = useLanguage();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [selectedTimezone, setSelectedTimezone] = useState<string>(DEFAULT_TIMEZONE);
    const [showTimezoneDialog, setShowTimezoneDialog] = useState(false);

    const [balanceMode, setBalanceMode] = useState<'ACCOUNT' | 'TOTAL' | 'TYPE_TOTAL'>('ACCOUNT');
    const [accountSystemMode, setAccountSystemMode] = useState<'SINGLE' | 'MULTIPLE'>('MULTIPLE');
    const [multipleAccountDisplay, setMultipleAccountDisplay] = useState<'COMBINED_TYPE' | 'SEPARATE'>('COMBINED_TYPE');

    useEffect(() => {
        const load = async () => {
            const [savedTz, savedBalanceMode, savedAccMode, savedMultiDisplay] = await Promise.all([
                loadStoredTimezone(),
                AsyncStorage.getItem('@transaction_balance_mode'),
                AsyncStorage.getItem('@account_system_mode'),
                AsyncStorage.getItem('@multiple_account_display'),
            ]);
            if (savedTz) setSelectedTimezone(savedTz);
            if (savedBalanceMode === 'ACCOUNT' || savedBalanceMode === 'TOTAL' || savedBalanceMode === 'TYPE_TOTAL') {
                setBalanceMode(savedBalanceMode);
            }
            if (savedAccMode === 'SINGLE' || savedAccMode === 'MULTIPLE') {
                setAccountSystemMode(savedAccMode);
            }
            if (savedMultiDisplay === 'COMBINED_TYPE' || savedMultiDisplay === 'SEPARATE') {
                setMultipleAccountDisplay(savedMultiDisplay);
            }
        };
        load();
    }, []);

    const handleBalanceModeChange = async (mode: 'ACCOUNT' | 'TOTAL' | 'TYPE_TOTAL') => {
        setBalanceMode(mode);
        await AsyncStorage.setItem('@transaction_balance_mode', mode);
    };

    const handleAccountLayoutChange = async (option: 'SINGLE' | 'MULTIPLE_COMBINED' | 'MULTIPLE_SEPARATE') => {
        if (option === 'SINGLE') {
            setAccountSystemMode('SINGLE');
            await AsyncStorage.setItem('@account_system_mode', 'SINGLE');
        } else if (option === 'MULTIPLE_COMBINED') {
            setAccountSystemMode('MULTIPLE');
            setMultipleAccountDisplay('COMBINED_TYPE');
            await AsyncStorage.setItem('@account_system_mode', 'MULTIPLE');
            await AsyncStorage.setItem('@multiple_account_display', 'COMBINED_TYPE');
        } else {
            setAccountSystemMode('MULTIPLE');
            setMultipleAccountDisplay('SEPARATE');
            await AsyncStorage.setItem('@account_system_mode', 'MULTIPLE');
            await AsyncStorage.setItem('@multiple_account_display', 'SEPARATE');
        }
    };

    const handleTimezoneSelect = async (tz: string) => {
        setSelectedTimezone(tz);
        await saveAppTimezone(tz);
        setShowTimezoneDialog(false);
    };

    return (
        <ScrollView
            style={styles.container}
            contentContainerStyle={[styles.contentContainer, { paddingBottom: insets.bottom + 40 }]}
            showsVerticalScrollIndicator={false}
        >
            {/* App Theme Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('appearance.themeMode')}</Text>
            </View>

            <Card style={styles.card}>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setThemeMode('SYSTEM')}
                >
                    <AppIcon3D name="tune" size="small" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.systemTheme')}</Text>
                        <Text style={styles.settingSubtitle}>Match your device appearance</Text>
                    </View>
                    <RadioButton
                        value="SYSTEM"
                        status={themeMode === 'SYSTEM' ? 'checked' : 'unchecked'}
                        onPress={() => setThemeMode('SYSTEM')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setThemeMode('LIGHT')}
                >
                    <AppIcon3D name="sun" size="small" customIcon="white-balance-sunny" customGradient={['#fbbf24', '#f59e0b', '#d97706']} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.lightTheme')}</Text>
                        <Text style={styles.settingSubtitle}>Crisp & clean light surface</Text>
                    </View>
                    <RadioButton
                        value="LIGHT"
                        status={themeMode === 'LIGHT' ? 'checked' : 'unchecked'}
                        onPress={() => setThemeMode('LIGHT')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setThemeMode('DARK')}
                >
                    <AppIcon3D name="moon" size="small" customIcon="moon-waning-crescent" customGradient={['#818cf8', '#6366f1', '#4338ca']} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.darkTheme')}</Text>
                        <Text style={styles.settingSubtitle}>Deep navy dark mode</Text>
                    </View>
                    <RadioButton
                        value="DARK"
                        status={themeMode === 'DARK' ? 'checked' : 'unchecked'}
                        onPress={() => setThemeMode('DARK')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setThemeMode('MIDNIGHT')}
                >
                    <AppIcon3D name="circle-slice-8" size="small" customIcon="circle-slice-8" customGradient={['#27272a', '#18181b', '#09090b']} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.oledTheme')}</Text>
                        <Text style={styles.settingSubtitle}>Pure black battery-saver theme</Text>
                    </View>
                    <RadioButton
                        value="MIDNIGHT"
                        status={themeMode === 'MIDNIGHT' ? 'checked' : 'unchecked'}
                        onPress={() => setThemeMode('MIDNIGHT')}
                        color={colors.primary}
                    />
                </TouchableOpacity>
            </Card>

            {/* Icon Style Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('appearance.iconTheme')}</Text>
            </View>

            <Card style={styles.card}>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setIconTheme('VIBRANT_3D')}
                >
                    <AppIcon3D name="sparkles" size="small" overrideTheme="VIBRANT_3D" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.vibrant3d')}</Text>
                        <Text style={styles.settingSubtitle}>Rich dimensional gradients with glossy highlights</Text>
                    </View>
                    <RadioButton
                        value="VIBRANT_3D"
                        status={iconTheme === 'VIBRANT_3D' ? 'checked' : 'unchecked'}
                        onPress={() => setIconTheme('VIBRANT_3D')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setIconTheme('MODERN_CLEAN')}
                >
                    <AppIcon3D name="sparkles" size="small" overrideTheme="MODERN_CLEAN" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.modernClean')}</Text>
                        <Text style={styles.settingSubtitle}>Modern minimalist fintech aesthetic</Text>
                    </View>
                    <RadioButton
                        value="MODERN_CLEAN"
                        status={iconTheme === 'MODERN_CLEAN' ? 'checked' : 'unchecked'}
                        onPress={() => setIconTheme('MODERN_CLEAN')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setIconTheme('MONOCHROME')}
                >
                    <AppIcon3D name="sparkles" size="small" overrideTheme="MONOCHROME" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.monochrome')}</Text>
                        <Text style={styles.settingSubtitle}>High contrast dark aesthetic</Text>
                    </View>
                    <RadioButton
                        value="MONOCHROME"
                        status={iconTheme === 'MONOCHROME' ? 'checked' : 'unchecked'}
                        onPress={() => setIconTheme('MONOCHROME')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setIconTheme('NEON_CYBER')}
                >
                    <AppIcon3D name="sparkles" size="small" overrideTheme="NEON_CYBER" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.neonCyber')}</Text>
                        <Text style={styles.settingSubtitle}>Electric neon glow with cyan & violet</Text>
                    </View>
                    <RadioButton
                        value="NEON_CYBER"
                        status={iconTheme === 'NEON_CYBER' ? 'checked' : 'unchecked'}
                        onPress={() => setIconTheme('NEON_CYBER')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setIconTheme('PASTEL_SOFT')}
                >
                    <AppIcon3D name="sparkles" size="small" overrideTheme="PASTEL_SOFT" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>Pastel Minimal (Soft & Calming)</Text>
                        <Text style={styles.settingSubtitle}>Subtle pastel tones and warm highlights</Text>
                    </View>
                    <RadioButton
                        value="PASTEL_SOFT"
                        status={iconTheme === 'PASTEL_SOFT' ? 'checked' : 'unchecked'}
                        onPress={() => setIconTheme('PASTEL_SOFT')}
                        color={colors.primary}
                    />
                </TouchableOpacity>
            </Card>

            {/* Dashboard Accounts Layout */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>DASHBOARD ACCOUNTS DISPLAY</Text>
            </View>

            <Card style={styles.card}>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => handleAccountLayoutChange('MULTIPLE_COMBINED')}
                >
                    <AppIcon3D name="categories" size="small" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>Bank & Cash Cards (Default)</Text>
                        <Text style={styles.settingSubtitle}>Combine all bank and cash balances into two main cards</Text>
                    </View>
                    <RadioButton
                        value="MULTIPLE_COMBINED"
                        status={accountSystemMode === 'MULTIPLE' && multipleAccountDisplay === 'COMBINED_TYPE' ? 'checked' : 'unchecked'}
                        onPress={() => handleAccountLayoutChange('MULTIPLE_COMBINED')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => handleAccountLayoutChange('MULTIPLE_SEPARATE')}
                >
                    <AppIcon3D name="dashboard" size="small" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>Separate Individual Cards</Text>
                        <Text style={styles.settingSubtitle}>Display each bank/cash account as a distinct balance card</Text>
                    </View>
                    <RadioButton
                        value="MULTIPLE_SEPARATE"
                        status={accountSystemMode === 'MULTIPLE' && multipleAccountDisplay === 'SEPARATE' ? 'checked' : 'unchecked'}
                        onPress={() => handleAccountLayoutChange('MULTIPLE_SEPARATE')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => handleAccountLayoutChange('SINGLE')}
                >
                    <AppIcon3D name="wallet" size="small" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>Single Total Balance Card</Text>
                        <Text style={styles.settingSubtitle}>Show one unified personal balance card without separation</Text>
                    </View>
                    <RadioButton
                        value="SINGLE"
                        status={accountSystemMode === 'SINGLE' ? 'checked' : 'unchecked'}
                        onPress={() => handleAccountLayoutChange('SINGLE')}
                        color={colors.primary}
                    />
                </TouchableOpacity>
            </Card>

            {/* Transaction Ledger Balance Mode */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>TRANSACTION BALANCE HINT</Text>
            </View>

            <Card style={styles.card}>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => handleBalanceModeChange('ACCOUNT')}
                >
                    <View style={{ flex: 1, marginRight: 12 }}>
                        <Text style={styles.settingTitle}>Account Balance (e.g. HDFC: ₹12,500)</Text>
                        <Text style={styles.settingSubtitle}>Shows the balance of the specific account used</Text>
                    </View>
                    <RadioButton
                        value="ACCOUNT"
                        status={balanceMode === 'ACCOUNT' ? 'checked' : 'unchecked'}
                        onPress={() => handleBalanceModeChange('ACCOUNT')}
                        color={colors.primary}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => handleBalanceModeChange('TOTAL')}
                >
                    <View style={{ flex: 1, marginRight: 12 }}>
                        <Text style={styles.settingTitle}>Total Net Balance (e.g. Total: ₹45,200)</Text>
                        <Text style={styles.settingSubtitle}>Shows overall total liquid cash & bank combined</Text>
                    </View>
                    <RadioButton
                        value="TOTAL"
                        status={balanceMode === 'TOTAL' ? 'checked' : 'unchecked'}
                        onPress={() => handleBalanceModeChange('TOTAL')}
                        color={colors.primary}
                    />
                </TouchableOpacity>
            </Card>

            {/* Timezone Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>TIMEZONE & REGION</Text>
            </View>

            <Card style={styles.card}>
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setShowTimezoneDialog(true)}
                >
                    <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9' }]}>
                        <MaterialCommunityIcons name="clock-outline" size={22} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>Display Timezone</Text>
                        <Text style={styles.settingSubtitle}>
                            {TIMEZONE_OPTIONS.find((t) => t.value === selectedTimezone)?.label || selectedTimezone}
                        </Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                </TouchableOpacity>
            </Card>

            {/* Timezone Dialog */}
            <Portal>
                <Dialog visible={showTimezoneDialog} onDismiss={() => setShowTimezoneDialog(false)} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>Select Timezone</Dialog.Title>
                    <Dialog.ScrollArea style={{ maxHeight: Math.min(340, windowHeight * 0.48), paddingHorizontal: 0 }}>
                        <ScrollView>
                            {TIMEZONE_OPTIONS.map((tz) => (
                                <TouchableOpacity
                                    key={tz.value}
                                    style={[
                                        styles.tzItem,
                                        selectedTimezone === tz.value && { backgroundColor: isDark ? colors.surfaceVariant : '#eef2ff' }
                                    ]}
                                    onPress={() => handleTimezoneSelect(tz.value)}
                                >
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.tzText, selectedTimezone === tz.value && { color: colors.primary, fontWeight: 'bold' }]}>
                                            {tz.label}
                                        </Text>
                                        <Text style={{ fontSize: 12, color: colors.textSecondary }}>{tz.offset}</Text>
                                    </View>
                                    {selectedTimezone === tz.value && (
                                        <MaterialCommunityIcons name="check" size={18} color={colors.primary} />
                                    )}
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setShowTimezoneDialog(false)}>Cancel</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </ScrollView>
    );
}

const createStyles = (colors: AppColors, isDark: boolean) => StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    contentContainer: {
        paddingTop: 12,
    },
    sectionHeaderArea: {
        paddingHorizontal: 20,
        paddingTop: 18,
        paddingBottom: 8,
    },
    sectionHeaderText: {
        color: colors.textSecondary,
        fontWeight: 'bold',
        fontSize: 11,
        textTransform: 'uppercase',
        letterSpacing: 1,
    },
    card: {
        marginHorizontal: 16,
        borderRadius: 18,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: isDark ? colors.border : '#e2e8f0',
        elevation: 1,
        overflow: 'hidden',
    },
    settingItemRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    iconBox: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    settingTitle: {
        fontSize: 14,
        fontWeight: '700',
        color: colors.text,
    },
    settingSubtitle: {
        fontSize: 11.5,
        color: colors.textSecondary,
        marginTop: 2,
        lineHeight: 15,
    },
    divider: {
        marginHorizontal: 16,
        backgroundColor: isDark ? colors.border : '#f1f5f9',
    },
    dialog: {
        borderRadius: 20,
        backgroundColor: colors.surface,
    },
    dialogTitle: {
        fontSize: 17,
        fontWeight: '800',
        color: colors.text,
    },
    tzItem: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 20,
        paddingVertical: 12,
    },
    tzText: {
        fontSize: 14,
        color: colors.text,
    },
});
