// src/screens/AppearanceSettingsScreen.tsx
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { StyleSheet, View, ScrollView, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Text, Button, Divider } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { TIMEZONE_OPTIONS, loadStoredTimezone, saveAppTimezone, DEFAULT_TIMEZONE } from '../utils/dateUtils';
import { AppIcon3D } from '../components/AppIcon3D';
import { GlassSheenOverlay, NativeBottomSheet, NativeRadio, NativeSwitch, getGlassCardStyle } from '../components/ui';

export default function AppearanceSettingsScreen() {
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const { themeMode, setThemeMode, iconTheme, setIconTheme, frostedGlass, setFrostedGlass, colors, isDark } = useAppTheme();
    const { t } = useLanguage();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const cardGlassStyle = useMemo(
        () => getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 18 }),
        [colors, isDark, frostedGlass]
    );
    const previewCardGlassStyle = useMemo(
        () => getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 20, elevated: 'high' }),
        [colors, isDark, frostedGlass]
    );

    const [hasLoadedPrefs, setHasLoadedPrefs] = useState(false);
    const [selectedTimezone, setSelectedTimezone] = useState<string>(DEFAULT_TIMEZONE);
    const [showTimezoneDialog, setShowTimezoneDialog] = useState(false);

    const [balanceMode, setBalanceMode] = useState<'ACCOUNT' | 'TOTAL' | 'TYPE_TOTAL'>('ACCOUNT');
    const [accountSystemMode, setAccountSystemMode] = useState<'SINGLE' | 'MULTIPLE'>('MULTIPLE');
    const [multipleAccountDisplay, setMultipleAccountDisplay] = useState<'COMBINED_TYPE' | 'SEPARATE'>('COMBINED_TYPE');

    useEffect(() => {
        let isActive = true;
        const load = async () => {
            try {
                const [savedTz, savedBalanceMode, savedAccMode, savedMultiDisplay] = await Promise.all([
                    loadStoredTimezone(),
                    AsyncStorage.getItem('@transaction_balance_mode'),
                    AsyncStorage.getItem('@account_system_mode'),
                    AsyncStorage.getItem('@multiple_account_display'),
                ]);
                if (!isActive) return;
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
            } catch {
                // Keep defaults on storage failure
            } finally {
                if (isActive) setHasLoadedPrefs(true);
            }
        };
        load();
        return () => {
            isActive = false;
        };
    }, []);

    const handleBalanceModeChange = useCallback(async (mode: 'ACCOUNT' | 'TOTAL' | 'TYPE_TOTAL') => {
        setBalanceMode(mode);
        await AsyncStorage.setItem('@transaction_balance_mode', mode);
    }, []);

    const handleAccountLayoutChange = useCallback(async (option: 'SINGLE' | 'MULTIPLE_COMBINED' | 'MULTIPLE_SEPARATE') => {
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
    }, []);

    const handleTimezoneSelect = useCallback(async (tz: string) => {
        setSelectedTimezone(tz);
        await saveAppTimezone(tz);
        setShowTimezoneDialog(false);
    }, []);

    const selectedTimezoneLabel = useMemo(
        () => TIMEZONE_OPTIONS.find((item) => item.value === selectedTimezone)?.label || selectedTimezone,
        [selectedTimezone]
    );

    return (
        <ScrollView
            style={styles.container}
            contentContainerStyle={[styles.contentContainer, { paddingBottom: insets.bottom + 40 }]}
            showsVerticalScrollIndicator={false}
        >
            {/* Live Preview Card */}
            <View
                style={[
                    styles.card,
                    previewCardGlassStyle,
                    { padding: 16, marginBottom: 4 },
                ]}
            >
                <GlassSheenOverlay borderRadius={20} />
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <AppIcon3D name="wallet" size="small" />
                        <View>
                            <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 0.9, color: colors.textSecondary, textTransform: 'uppercase' }}>
                                Live Card Preview
                            </Text>
                            <Text style={{ fontSize: 15, fontWeight: '900', color: colors.text, marginTop: 1 }}>
                                {themeMode === 'MIDNIGHT' ? 'Midnight OLED' : themeMode === 'LIGHT' ? 'Light' : themeMode === 'DARK' ? 'Dark' : 'System'} • {frostedGlass ? 'Edge Glass On' : 'Flat Card'}
                            </Text>
                        </View>
                    </View>
                    <AppIcon3D name="sparkles" size="small" />
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, borderRadius: 12, backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#f8fafc', borderWidth: 1, borderColor: colors.border }}>
                        <AppIcon3D name="bank" size="xsmall" />
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.text }} numberOfLines={1}>Bank</Text>
                    </View>
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, borderRadius: 12, backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#f8fafc', borderWidth: 1, borderColor: colors.border }}>
                        <AppIcon3D name="cash" size="xsmall" />
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.text }} numberOfLines={1}>Cash</Text>
                    </View>
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, padding: 8, borderRadius: 12, backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#f8fafc', borderWidth: 1, borderColor: colors.border }}>
                        <AppIcon3D name="budget" size="xsmall" />
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.text }} numberOfLines={1}>Budgets</Text>
                    </View>
                </View>
            </View>

            {/* App Theme Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('appearance.themeMode')}</Text>
            </View>

            <View style={[styles.card, cardGlassStyle]}>
                <GlassSheenOverlay borderRadius={18} />
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setThemeMode('MIDNIGHT')}
                >
                    <AppIcon3D name="tune" size="small" customIcon="circle-slice-8" customGradient={['#27272a', '#18181b', '#09090b']} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.oledTheme')} (Default)</Text>
                        <Text style={styles.settingSubtitle}>Pure black battery-saver theme</Text>
                    </View>
                    <NativeRadio
                        selected={themeMode === 'MIDNIGHT'}
                        onPress={() => setThemeMode('MIDNIGHT')}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setThemeMode('DARK')}
                >
                    <AppIcon3D name="tune" size="small" customIcon="moon-waning-crescent" customGradient={['#818cf8', '#6366f1', '#4338ca']} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.darkTheme')}</Text>
                        <Text style={styles.settingSubtitle}>Deep navy dark mode</Text>
                    </View>
                    <NativeRadio
                        selected={themeMode === 'DARK'}
                        onPress={() => setThemeMode('DARK')}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setThemeMode('LIGHT')}
                >
                    <AppIcon3D name="tune" size="small" customIcon="white-balance-sunny" customGradient={['#fbbf24', '#f59e0b', '#d97706']} />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.lightTheme')}</Text>
                        <Text style={styles.settingSubtitle}>Crisp & clean light surface</Text>
                    </View>
                    <NativeRadio
                        selected={themeMode === 'LIGHT'}
                        onPress={() => setThemeMode('LIGHT')}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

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
                    <NativeRadio
                        selected={themeMode === 'SYSTEM'}
                        onPress={() => setThemeMode('SYSTEM')}
                    />
                </TouchableOpacity>
            </View>

            {/* Glass & Card Depth Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('appearance.frostedGlassSection')}</Text>
            </View>

            <View style={[styles.card, cardGlassStyle]}>
                <GlassSheenOverlay borderRadius={18} />
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setFrostedGlass(!frostedGlass)}
                >
                    <View
                        style={[
                            styles.iconBox,
                            {
                                backgroundColor: isDark ? 'rgba(99, 102, 241, 0.2)' : '#eef2ff',
                                borderWidth: 1,
                                borderColor: isDark ? 'rgba(165, 180, 252, 0.35)' : '#c7d2fe',
                            },
                        ]}
                    >
                        <MaterialCommunityIcons name="layers-triple-outline" size={22} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.frostedGlassTitle')}</Text>
                        <Text style={styles.settingSubtitle}>{t('appearance.frostedGlassDesc')}</Text>
                    </View>
                    <NativeSwitch
                        value={frostedGlass}
                        onValueChange={setFrostedGlass}
                        testID="frosted-glass-switch"
                    />
                </TouchableOpacity>
            </View>

            {/* Icon Style Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('appearance.iconTheme')}</Text>
            </View>

            <View style={[styles.card, cardGlassStyle]}>
                <GlassSheenOverlay borderRadius={18} />
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => setIconTheme('MODERN_CLEAN')}
                >
                    <AppIcon3D name="sparkles" size="small" overrideTheme="MODERN_CLEAN" />
                    <View style={{ flex: 1, marginHorizontal: 12 }}>
                        <Text style={styles.settingTitle}>{t('appearance.modernClean')} (Default)</Text>
                        <Text style={styles.settingSubtitle}>Modern minimalist fintech aesthetic</Text>
                    </View>
                    <NativeRadio
                        selected={iconTheme === 'MODERN_CLEAN'}
                        onPress={() => setIconTheme('MODERN_CLEAN')}
                    />
                </TouchableOpacity>

                <Divider style={styles.divider} />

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
                    <NativeRadio
                        selected={iconTheme === 'VIBRANT_3D'}
                        onPress={() => setIconTheme('VIBRANT_3D')}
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
                    <NativeRadio
                        selected={iconTheme === 'MONOCHROME'}
                        onPress={() => setIconTheme('MONOCHROME')}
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
                    <NativeRadio
                        selected={iconTheme === 'NEON_CYBER'}
                        onPress={() => setIconTheme('NEON_CYBER')}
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
                        <Text style={styles.settingTitle}>{t('appearance.pastelSoft')}</Text>
                        <Text style={styles.settingSubtitle}>Subtle pastel tones and warm highlights</Text>
                    </View>
                    <NativeRadio
                        selected={iconTheme === 'PASTEL_SOFT'}
                        onPress={() => setIconTheme('PASTEL_SOFT')}
                    />
                </TouchableOpacity>
            </View>

            {/* Dashboard Accounts Layout */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>DASHBOARD ACCOUNTS DISPLAY</Text>
            </View>

            <View style={[styles.card, cardGlassStyle]}>
                <GlassSheenOverlay borderRadius={18} />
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
                    <NativeRadio
                        selected={accountSystemMode === 'MULTIPLE' && multipleAccountDisplay === 'COMBINED_TYPE'}
                        onPress={() => handleAccountLayoutChange('MULTIPLE_COMBINED')}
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
                    <NativeRadio
                        selected={accountSystemMode === 'MULTIPLE' && multipleAccountDisplay === 'SEPARATE'}
                        onPress={() => handleAccountLayoutChange('MULTIPLE_SEPARATE')}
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
                    <NativeRadio
                        selected={accountSystemMode === 'SINGLE'}
                        onPress={() => handleAccountLayoutChange('SINGLE')}
                    />
                </TouchableOpacity>
            </View>

            {/* Transaction Ledger Balance Mode */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>TRANSACTION BALANCE HINT</Text>
            </View>

            <View style={[styles.card, cardGlassStyle]}>
                <GlassSheenOverlay borderRadius={18} />
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.settingItemRow}
                    onPress={() => handleBalanceModeChange('ACCOUNT')}
                >
                    <View style={{ flex: 1, marginRight: 12 }}>
                        <Text style={styles.settingTitle}>Account Balance (e.g. HDFC: ₹12,500)</Text>
                        <Text style={styles.settingSubtitle}>Shows the balance of the specific account used</Text>
                    </View>
                    <NativeRadio
                        selected={balanceMode === 'ACCOUNT'}
                        onPress={() => handleBalanceModeChange('ACCOUNT')}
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
                    <NativeRadio
                        selected={balanceMode === 'TOTAL'}
                        onPress={() => handleBalanceModeChange('TOTAL')}
                    />
                </TouchableOpacity>
            </View>

            {/* Timezone Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>TIMEZONE & REGION</Text>
            </View>

            <View style={[styles.card, cardGlassStyle]}>
                <GlassSheenOverlay borderRadius={18} />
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
                            {hasLoadedPrefs ? selectedTimezoneLabel : 'Loading timezone...'}
                        </Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                </TouchableOpacity>
            </View>

            {/* Timezone Sheet */}
            <NativeBottomSheet
                isPresented={showTimezoneDialog}
                onDismiss={() => setShowTimezoneDialog(false)}
                snapPoints={['half', 'full']}
            >
                <View style={{ width: '100%' }}>
                    <Text style={[styles.dialogTitle, { marginBottom: 12 }]}>Select Timezone</Text>
                    <ScrollView style={{ maxHeight: Math.min(380, windowHeight * 0.55) }} showsVerticalScrollIndicator={false}>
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
                    <Button onPress={() => setShowTimezoneDialog(false)} style={{ marginTop: 8 }}>Cancel</Button>
                </View>
            </NativeBottomSheet>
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
