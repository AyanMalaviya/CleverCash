// src/screens/SettingsScreen.tsx
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View, ScrollView, TouchableOpacity, Alert, Linking, Image } from 'react-native';
import { Card, Text, Dialog, Portal, Button, TextInput as PaperInput, Divider } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';

import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { AppIcon3D } from '../components/AppIcon3D';
import { isAppLockEnabled } from '../services/SecurityLockService';
import { isBudgetAlertsEnabled } from '../services/BudgetAlertService';
import { checkAppUpdate } from '../services/UpdateService';
import { getUserUpiId, saveUserUpiId, getSavedUserProfile, UserProfile } from '../services/AuthService';
import { updateUserUpiInAllGroups } from '../services/GroupService';

export default function SettingsScreen({ navigation }: any) {
    const isMounted = useRef(true);
    const insets = useSafeAreaInsets();
    const { colors, isDark, themeMode } = useAppTheme();
    const { currencySymbol, numberFormat } = useCurrency();
    const { t, currentLanguage, setLanguage, languageOptions } = useLanguage();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);

    const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
    const [upiId, setUpiId] = useState<string>('');
    const [tempUpiId, setTempUpiId] = useState<string>('');
    const [showUpiDialog, setShowUpiDialog] = useState(false);
    const [showLanguageDialog, setShowLanguageDialog] = useState(false);

    // Live summary status badges
    const [isLockActive, setIsLockActive] = useState(false);
    const [isBudgetAlertActive, setIsBudgetAlertActive] = useState(true);
    const [googleDriveEmail, setGoogleDriveEmail] = useState<string | null>(null);

    // Update checker
    const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);

    const activeLanguage = useMemo(
        () => languageOptions.find((l) => l.code === currentLanguage) || languageOptions[0],
        [languageOptions, currentLanguage]
    );

    useEffect(() => {
        isMounted.current = true;
        const loadOverviewData = async () => {
            const [profile, savedUpi, locked, budgetAlerts, driveEmail] = await Promise.all([
                getSavedUserProfile(),
                getUserUpiId(),
                isAppLockEnabled(),
                isBudgetAlertsEnabled(),
                AsyncStorage.getItem('@google_drive_email'),
            ]);
            if (isMounted.current) {
                if (profile) setUserProfile(profile);
                if (savedUpi) {
                    setUpiId(savedUpi);
                    setTempUpiId(savedUpi);
                }
                setIsLockActive(locked);
                setIsBudgetAlertActive(budgetAlerts);
                if (driveEmail) setGoogleDriveEmail(driveEmail);
            }
        };

        const unsubscribe = navigation.addListener('focus', () => {
            loadOverviewData();
        });
        loadOverviewData();

        return () => {
            isMounted.current = false;
            unsubscribe();
        };
    }, [navigation]);

    const handleSaveUpi = async () => {
        const clean = tempUpiId.trim();
        await saveUserUpiId(clean);
        setUpiId(clean);
        setShowUpiDialog(false);
        if (clean && userProfile?.uid) {
            updateUserUpiInAllGroups(userProfile.uid, clean).catch(() => {});
        }
        Alert.alert("UPI ID Saved", "Your primary settlement UPI ID has been updated.");
    };

    const handleCheckUpdate = async () => {
        setIsCheckingUpdate(true);
        try {
            const res = await checkAppUpdate(true);
            if (res.updateAvailable && res.info) {
                Alert.alert(
                    `Update Ready: v${res.info.latestVersion}`,
                    `${res.info.releaseNotes}\n\nWould you like to download the latest APK?`,
                    [
                        { text: "Cancel", style: "cancel" },
                        { text: "Download", onPress: () => Linking.openURL(res.info!.downloadUrl) }
                    ]
                );
            } else {
                Alert.alert("Up to Date", `You are running the latest version (v${Application.nativeApplicationVersion || '1.0.2'}).`);
            }
        } catch {
            Alert.alert("Update Check Failed", "Unable to connect to GitHub releases. Please check your internet connection.");
        } finally {
            if (isMounted.current) setIsCheckingUpdate(false);
        }
    };

    const handleContactSupport = () => {
        const email = 'ayanmalaviya111@gmail.com';
        const subject = encodeURIComponent('CleverCash Support Request');
        const mailUrl = `mailto:${email}?subject=${subject}`;
        Linking.openURL(mailUrl).catch(() => {
            Alert.alert('Contact Support', 'Please email our support team at:\nayanmalaviya111@gmail.com');
        });
    };

    const handleSuggestLanguage = () => {
        const email = 'ayanmalaviya111@gmail.com';
        const subject = encodeURIComponent('Language Suggestion for CleverCash');
        const body = encodeURIComponent(
            'Hi Ayan,\n\nI would like to suggest adding a new language to CleverCash:\n\nLanguage Name: \nNative Script / Name: \nState / Country: \n\nThank you!'
        );
        const mailUrl = `mailto:${email}?subject=${subject}&body=${body}`;
        Linking.openURL(mailUrl).catch(() => {
            Alert.alert(t('settings.suggestLanguageBtn') || 'Suggest Language', `Please email the developer directly at:\n${email}`);
        });
    };

    return (
        <ScrollView
            style={styles.container}
            contentContainerStyle={[styles.contentContainer, { paddingBottom: insets.bottom + 40 }]}
            showsVerticalScrollIndicator={false}
        >
            {/* Top User Profile Card */}
            <Card style={styles.profileCard}>
                <View style={styles.profileRow}>
                    {userProfile?.photoURL ? (
                        <Image source={{ uri: userProfile.photoURL }} style={styles.avatarImg} />
                    ) : (
                        <View style={[styles.avatarFallback, { backgroundColor: colors.primary }]}>
                            <Text style={styles.avatarText}>
                                {(userProfile?.displayName || userProfile?.email || 'C')[0].toUpperCase()}
                            </Text>
                        </View>
                    )}
                    <View style={{ flex: 1, marginLeft: 14 }}>
                        <Text style={[styles.profileName, { color: colors.text }]} numberOfLines={1}>
                            {userProfile?.displayName || 'Personal Account'}
                        </Text>
                        <Text style={[styles.profileEmail, { color: colors.textSecondary }]} numberOfLines={1}>
                            {userProfile?.email || 'Personal Profile'}
                        </Text>
                    </View>
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => {
                            setTempUpiId(upiId);
                            setShowUpiDialog(true);
                        }}
                        style={[styles.upiPill, { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff', borderColor: isDark ? colors.border : '#e9d5ff' }]}
                    >
                        <MaterialCommunityIcons name="qrcode-scan" size={13} color={colors.primary} />
                        <Text style={[styles.upiPillText, { color: colors.primary }]}>
                            {upiId ? t('settings.upiActive') : t('settings.addUpi')}
                        </Text>
                    </TouchableOpacity>
                </View>
            </Card>

            {/* Categorized Settings Hub List */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('settings.settingsPreferences')}</Text>
            </View>

            <View style={styles.cardsContainer}>
                {/* 1. Language Switcher */}
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.menuCard}
                    onPress={() => setShowLanguageDialog(true)}
                >
                    <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#e0f2fe' }]}>
                        <MaterialCommunityIcons name="translate" size={22} color={colors.primary} />
                    </View>
                    <View style={styles.menuTextCol}>
                        <Text style={[styles.menuTitle, { color: colors.text }]}>{t('settings.language')}</Text>
                        <Text style={[styles.menuSub, { color: colors.textSecondary }]}>{t('settings.languageSub')}</Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff' }]}>
                        <Text style={[styles.statusBadgeText, { color: colors.primary }]}>
                            {activeLanguage.flag} {activeLanguage.nativeName}
                        </Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                </TouchableOpacity>

                {/* 2. Appearance & Display */}
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.menuCard}
                    onPress={() => navigation.navigate('AppearanceSettings')}
                >
                    <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff' }]}>
                        <AppIcon3D name="tune" size="small" />
                    </View>
                    <View style={styles.menuTextCol}>
                        <Text style={[styles.menuTitle, { color: colors.text }]}>{t('settings.appearanceTheme')}</Text>
                        <Text style={[styles.menuSub, { color: colors.textSecondary }]}>{t('settings.appearanceThemeSub')}</Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: isDark ? colors.surfaceVariant : '#f1f5f9' }]}>
                        <Text style={[styles.statusBadgeText, { color: colors.primary }]}>
                            {themeMode === 'MIDNIGHT' ? t('settings.oled') : themeMode === 'LIGHT' ? t('settings.light') : themeMode === 'DARK' ? t('settings.dark') : t('settings.system')}
                        </Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                </TouchableOpacity>

                {/* 3. Currency & Number Formats */}
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.menuCard}
                    onPress={() => navigation.navigate('CurrencySettings')}
                >
                    <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#ecfdf5' }]}>
                        <AppIcon3D name="coins" size="small" />
                    </View>
                    <View style={styles.menuTextCol}>
                        <Text style={[styles.menuTitle, { color: colors.text }]}>{t('settings.currencyFormats')}</Text>
                        <Text style={[styles.menuSub, { color: colors.textSecondary }]}>{t('settings.currencyFormatsSub')}</Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: isDark ? colors.surfaceVariant : '#e8f5e9' }]}>
                        <Text style={[styles.statusBadgeText, { color: colors.success }]}>
                            {currencySymbol} • {numberFormat === 'INDIAN' ? t('settings.lakhs') : t('settings.millions')}
                        </Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                </TouchableOpacity>

                {/* 4. Notifications & Alerts */}
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.menuCard}
                    onPress={() => navigation.navigate('NotificationSettings')}
                >
                    <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#fef3c7' }]}>
                        <AppIcon3D name="bell" size="small" />
                    </View>
                    <View style={styles.menuTextCol}>
                        <Text style={[styles.menuTitle, { color: colors.text }]}>{t('settings.notificationsAlerts')}</Text>
                        <Text style={[styles.menuSub, { color: colors.textSecondary }]}>{t('settings.notificationsAlertsSub')}</Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: isDark ? colors.surfaceVariant : '#fef3c7' }]}>
                        <Text style={[styles.statusBadgeText, { color: '#d97706' }]}>
                            {isBudgetAlertActive ? t('settings.alertsOn') : t('settings.muted')}
                        </Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                </TouchableOpacity>

                {/* 5. Security & Privacy */}
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.menuCard}
                    onPress={() => navigation.navigate('SecuritySettings')}
                >
                    <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#eff6ff' }]}>
                        <AppIcon3D name="security" size="small" />
                    </View>
                    <View style={styles.menuTextCol}>
                        <Text style={[styles.menuTitle, { color: colors.text }]}>{t('settings.securityPrivacy')}</Text>
                        <Text style={[styles.menuSub, { color: colors.textSecondary }]}>{t('settings.securityPrivacySub')}</Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: isLockActive ? (isDark ? colors.surfaceVariant : '#d1fae5') : (isDark ? colors.surfaceVariant : '#f1f5f9') }]}>
                        <Text style={[styles.statusBadgeText, { color: isLockActive ? colors.success : colors.textMuted }]}>
                            {isLockActive ? t('settings.protected') : t('settings.off')}
                        </Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                </TouchableOpacity>

                {/* 6. Backup & Cloud Sync */}
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.menuCard}
                    onPress={() => navigation.navigate('BackupSettings')}
                >
                    <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#e0f2fe' }]}>
                        <AppIcon3D name="backup" size="small" />
                    </View>
                    <View style={styles.menuTextCol}>
                        <Text style={[styles.menuTitle, { color: colors.text }]}>{t('settings.backupCloudSync')}</Text>
                        <Text style={[styles.menuSub, { color: colors.textSecondary }]}>{t('settings.backupCloudSyncSub')}</Text>
                    </View>
                    <View style={[styles.statusBadge, { backgroundColor: isDark ? colors.surfaceVariant : '#e0f2fe' }]}>
                        <Text style={[styles.statusBadgeText, { color: '#0284c7' }]}>
                            {googleDriveEmail ? t('settings.googleDrive') : t('settings.offline')}
                        </Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                </TouchableOpacity>

                {/* 7. Help & Support */}
                <TouchableOpacity
                    activeOpacity={0.7}
                    style={styles.menuCard}
                    onPress={() => navigation.navigate('Help')}
                >
                    <View style={[styles.iconBox, { backgroundColor: isDark ? colors.surfaceVariant : '#fbcfe8' }]}>
                        <AppIcon3D name="help" size="small" />
                    </View>
                    <View style={styles.menuTextCol}>
                        <Text style={[styles.menuTitle, { color: colors.text }]}>{t('settings.helpCenterGuides')}</Text>
                        <Text style={[styles.menuSub, { color: colors.textSecondary }]}>{t('settings.helpCenterGuidesSub')}</Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={20} color={colors.textMuted} />
                </TouchableOpacity>
            </View>

            {/* App Information & Version Section */}
            <View style={styles.sectionHeaderArea}>
                <Text style={styles.sectionHeaderText}>{t('settings.appInformation')}</Text>
            </View>

            <Card style={styles.infoCard}>
                <View style={styles.infoRow}>
                    <View>
                        <Text style={[styles.infoAppName, { color: colors.text }]}>CleverCash</Text>
                        <Text style={[styles.infoVersion, { color: colors.textSecondary }]}>
                            {t('settings.version')} {Application.nativeApplicationVersion || '1.0.2'} • {t('settings.build')} {Application.nativeBuildVersion || '1'}
                        </Text>
                    </View>
                    <Button
                        mode="outlined"
                        loading={isCheckingUpdate}
                        disabled={isCheckingUpdate}
                        onPress={handleCheckUpdate}
                        style={{ borderRadius: 10 }}
                    >
                        {t('settings.checkUpdates')}
                    </Button>
                </View>

                <Divider style={[styles.divider, { marginVertical: 12 }]} />

                <View style={styles.linksRow}>
                    <TouchableOpacity onPress={handleContactSupport}>
                        <Text style={[styles.linkText, { color: colors.primary }]}>{t('settings.contactSupport')}</Text>
                    </TouchableOpacity>
                    <Text style={{ color: colors.textMuted }}>•</Text>
                    <TouchableOpacity onPress={() => navigation.navigate('Help')}>
                        <Text style={[styles.linkText, { color: colors.primary }]}>{t('help.title')}</Text>
                    </TouchableOpacity>
                    <Text style={{ color: colors.textMuted }}>•</Text>
                    <TouchableOpacity onPress={() => navigation.navigate('PrivacyTerms')}>
                        <Text style={[styles.linkText, { color: colors.primary }]}>{t('settings.privacyTerms')}</Text>
                    </TouchableOpacity>
                </View>
            </Card>

            {/* Language Selection Dialog */}
            <Portal>
                <Dialog visible={showLanguageDialog} onDismiss={() => setShowLanguageDialog(false)} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>{t('settings.selectLanguage')}</Dialog.Title>
                    <Dialog.Content>
                        <View style={{ gap: 10 }}>
                            {languageOptions.map((opt) => {
                                const isSelected = currentLanguage === opt.code;
                                return (
                                    <TouchableOpacity
                                        key={opt.code}
                                        activeOpacity={0.7}
                                        onPress={async () => {
                                            await setLanguage(opt.code);
                                            setShowLanguageDialog(false);
                                        }}
                                        style={[
                                            styles.langOptionItem,
                                            {
                                                backgroundColor: isSelected ? (isDark ? colors.surfaceVariant : '#f0e6ff') : colors.surface,
                                                borderColor: isSelected ? colors.primary : (isDark ? colors.border : '#e2e8f0'),
                                            }
                                        ]}
                                    >
                                        <Text style={{ fontSize: 24, marginRight: 12 }}>{opt.flag}</Text>
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.langNativeName, { color: colors.text, fontWeight: isSelected ? '800' : '700' }]}>
                                                {opt.nativeName}
                                            </Text>
                                            <Text style={[styles.langEnglishName, { color: colors.textSecondary }]}>
                                                {opt.name}
                                            </Text>
                                        </View>
                                        {isSelected && (
                                            <MaterialCommunityIcons name="check-circle" size={22} color={colors.primary} />
                                        )}
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        {/* Suggest developer to add your language */}
                        <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border, alignItems: 'center' }}>
                            <Text style={{ fontSize: 11, color: colors.textSecondary, marginBottom: 4 }}>
                                {t('settings.missingLanguagePrompt')}
                            </Text>
                            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.text, marginBottom: 8 }}>
                                ayanmalaviya111@gmail.com
                            </Text>
                            <Button
                                mode="outlined"
                                icon="email-outline"
                                compact
                                textColor={colors.primary}
                                style={{ borderColor: colors.primary, borderRadius: 8 }}
                                onPress={handleSuggestLanguage}
                            >
                                {t('settings.suggestLanguageBtn')}
                            </Button>
                        </View>
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowLanguageDialog(false)}>{t('common.cancel')}</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>

            {/* Edit UPI Dialog */}
            <Portal>
                <Dialog visible={showUpiDialog} onDismiss={() => setShowUpiDialog(false)} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>{t('settings.primaryUpiId')}</Dialog.Title>
                    <Dialog.Content>
                        <Text style={[styles.dialogDesc, { color: colors.textSecondary }]}>
                            {t('settings.upiDescription')}
                        </Text>
                        <PaperInput
                            label={t('settings.upiIdLabel')}
                            placeholder={t('settings.upiPlaceholder')}
                            value={tempUpiId}
                            onChangeText={setTempUpiId}
                            autoCapitalize="none"
                            mode="outlined"
                            style={styles.input}
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowUpiDialog(false)}>{t('common.cancel')}</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={handleSaveUpi} style={{ marginLeft: 8 }}>{t('settings.saveUpi')}</Button>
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
    profileCard: {
        marginHorizontal: 16,
        padding: 16,
        borderRadius: 20,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: isDark ? colors.border : '#e2e8f0',
        elevation: 1,
    },
    profileRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    avatarImg: {
        width: 48,
        height: 48,
        borderRadius: 24,
    },
    avatarFallback: {
        width: 48,
        height: 48,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
    },
    avatarText: {
        color: colors.onPrimary,
        fontSize: 20,
        fontWeight: '900',
    },
    profileName: {
        fontSize: 16,
        fontWeight: '800',
    },
    profileEmail: {
        fontSize: 12,
        marginTop: 2,
    },
    upiPill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 14,
        borderWidth: 1,
        gap: 5,
    },
    upiPillText: {
        fontSize: 11,
        fontWeight: '800',
    },
    sectionHeaderArea: {
        paddingHorizontal: 20,
        paddingTop: 20,
        paddingBottom: 8,
    },
    sectionHeaderText: {
        color: colors.textSecondary,
        fontWeight: 'bold',
        fontSize: 11,
        textTransform: 'uppercase',
        letterSpacing: 1,
    },
    cardsContainer: {
        marginHorizontal: 16,
        gap: 10,
    },
    menuCard: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 14,
        borderRadius: 18,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: isDark ? colors.border : '#e2e8f0',
        elevation: 1,
    },
    iconBox: {
        width: 42,
        height: 42,
        borderRadius: 13,
        alignItems: 'center',
        justifyContent: 'center',
    },
    menuTextCol: {
        flex: 1,
        marginHorizontal: 12,
    },
    menuTitle: {
        fontSize: 14.5,
        fontWeight: '800',
    },
    menuSub: {
        fontSize: 11.5,
        marginTop: 2,
    },
    statusBadge: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        marginRight: 6,
    },
    statusBadgeText: {
        fontSize: 10.5,
        fontWeight: '800',
    },
    infoCard: {
        marginHorizontal: 16,
        padding: 16,
        borderRadius: 18,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: isDark ? colors.border : '#e2e8f0',
        elevation: 1,
    },
    infoRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    infoAppName: {
        fontSize: 15,
        fontWeight: '800',
    },
    infoVersion: {
        fontSize: 11.5,
        marginTop: 2,
    },
    linksRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
    },
    linkText: {
        fontSize: 12,
        fontWeight: '700',
    },
    divider: {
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
    dialogDesc: {
        fontSize: 13,
        marginBottom: 12,
        lineHeight: 18,
    },
    input: {
        backgroundColor: colors.surface,
    },
    langOptionItem: {
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        borderRadius: 14,
        borderWidth: 1.5,
    },
    langNativeName: {
        fontSize: 15,
        marginBottom: 2,
    },
    langEnglishName: {
        fontSize: 12,
    },
});