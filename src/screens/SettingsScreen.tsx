// src/screens/SettingsScreen.tsx
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View, ScrollView, TouchableOpacity, Alert, Linking, Image, Platform } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Card, Text, Dialog, Portal, Button, TextInput as PaperInput } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';

import { useAppTheme, AppColors } from '../context/ThemeContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { AppIcon3D, Icon3DName } from '../components/AppIcon3D';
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
        Alert.alert(t('settings.upiSavedTitle') || "UPI ID Saved", t('settings.upiSavedMessage') || "Your primary settlement UPI ID has been updated.");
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
                        { text: t('common.cancel') || "Cancel", style: "cancel" },
                        { text: t('settings.download') || "Download", onPress: () => Linking.openURL(res.info!.downloadUrl) }
                    ]
                );
            } else {
                Alert.alert(t('settings.upToDate') || "Up to Date", `You are running the latest version (v${Application.nativeApplicationVersion || '1.1.0'}).`);
            }
        } catch {
            Alert.alert(t('settings.updateCheckFailed') || "Update Check Failed", t('settings.updateCheckFailedMessage') || "Unable to connect to GitHub releases. Please check your internet connection.");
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

    const renderSettingRow = ({
        icon,
        icon3d,
        iconColor,
        iconBg,
        title,
        subtitle,
        statusBadge,
        statusBadgeBg,
        statusBadgeColor,
        onPress,
        showDivider = true,
    }: {
        icon?: keyof typeof MaterialCommunityIcons.glyphMap;
        icon3d?: Icon3DName;
        iconColor?: string;
        iconBg?: string;
        title: string;
        subtitle?: string;
        statusBadge?: string;
        statusBadgeBg?: string;
        statusBadgeColor?: string;
        onPress: () => void;
        showDivider?: boolean;
    }) => (
        <View key={title}>
            <TouchableOpacity
                activeOpacity={0.7}
                onPress={onPress}
                style={styles.settingRowItem}
            >
                {icon3d ? (
                    <View style={styles.iconBox3D}>
                        <AppIcon3D name={icon3d} size="small" shape="squircle" />
                    </View>
                ) : (
                    <View style={[styles.iconBox, { backgroundColor: iconBg || (isDark ? colors.surfaceVariant : '#eff6ff') }]}>
                        <MaterialCommunityIcons name={icon || 'cog'} size={20} color={iconColor || colors.primary} />
                    </View>
                )}
                <View style={styles.settingTextCol}>
                    <Text style={[styles.settingTitle, { color: colors.text }]} numberOfLines={1}>
                        {title}
                    </Text>
                    {subtitle ? (
                        <Text style={[styles.settingSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                            {subtitle}
                        </Text>
                    ) : null}
                </View>
                {statusBadge ? (
                    <View style={[styles.statusBadge, { backgroundColor: statusBadgeBg || (isDark ? colors.surfaceVariant : '#f1f5f9') }]}>
                        <Text style={[styles.statusBadgeText, { color: statusBadgeColor || colors.primary }]}>
                            {statusBadge}
                        </Text>
                    </View>
                ) : null}
                <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textMuted} style={{ opacity: 0.6 }} />
            </TouchableOpacity>
            {showDivider && (
                <View
                    style={[
                        styles.settingRowDivider,
                        { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)' },
                    ]}
                />
            )}
        </View>
    );

    return (
        <KeyboardAwareScrollView
            enableOnAndroid={true}
            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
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
                    <View style={{ flex: 1, marginLeft: 14, minWidth: 0, justifyContent: 'center' }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <Text style={[styles.profileName, { color: colors.text }]} numberOfLines={1}>
                                {userProfile?.displayName || 'Personal Account'}
                            </Text>
                            {userProfile?.email && (
                                <View style={[styles.connectedPill, { backgroundColor: isDark ? colors.successLight : '#ecfdf5', borderColor: isDark ? colors.success : '#d1fae5' }]}>
                                    <MaterialCommunityIcons name="check" size={10} color={colors.success} />
                                    <Text style={[styles.connectedPillText, { color: colors.success }]}>Connected</Text>
                                </View>
                            )}
                        </View>
                        <Text style={[styles.profileEmail, { color: colors.textSecondary }]} numberOfLines={1} ellipsizeMode="tail">
                            {userProfile?.email || 'Offline Guest Profile'}
                        </Text>
                    </View>
                </View>

                {/* Dedicated Action Bar below Profile Info: No collision with email or name */}
                <View style={styles.profileActionsRow}>
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => {
                            setTempUpiId(upiId);
                            setShowUpiDialog(true);
                        }}
                        style={[styles.upiPill, { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff', borderColor: isDark ? colors.border : '#e9d5ff' }]}
                    >
                        <MaterialCommunityIcons name="qrcode-scan" size={13} color={colors.primary} />
                        <Text style={[styles.upiPillText, { color: colors.primary }]} numberOfLines={1}>
                            {upiId ? `UPI: ${upiId}` : t('settings.addUpi')}
                        </Text>
                        <MaterialCommunityIcons name="pencil-outline" size={12} color={colors.primary} style={{ marginLeft: 2 }} />
                    </TouchableOpacity>
                </View>
            </Card>

            {/* ── Category 1: Account & Cloud Backup ── */}
            <View style={styles.sectionHeaderArea}>
                <MaterialCommunityIcons name="cloud-sync-outline" size={14} color={colors.textSecondary} style={{ marginRight: 6 }} />
                <Text style={styles.sectionHeaderText}>{t('settings.accountCloud')}</Text>
            </View>
            <View style={[styles.categoryCard, { backgroundColor: colors.surface, borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                {renderSettingRow({
                    icon: "qrcode-scan",
                    iconBg: isDark ? colors.surfaceVariant : '#f0e6ff',
                    iconColor: colors.primary,
                    title: t('settings.primaryUpiId'),
                    subtitle: upiId || t('settings.upiPlaceholder'),
                    statusBadge: upiId ? t('settings.upiActive') : t('settings.addUpi'),
                    statusBadgeBg: isDark ? colors.surfaceVariant : '#f0e6ff',
                    statusBadgeColor: colors.primary,
                    showDivider: true,
                    onPress: () => {
                        setTempUpiId(upiId);
                        setShowUpiDialog(true);
                    },
                })}
                {renderSettingRow({
                    icon3d: "backup",
                    title: t('settings.backupCloudSync'),
                    subtitle: t('settings.backupCloudSyncSub'),
                    statusBadge: googleDriveEmail ? t('settings.googleDrive') : t('settings.offline'),
                    statusBadgeBg: isDark ? colors.surfaceVariant : '#e0f2fe',
                    statusBadgeColor: '#0284c7',
                    showDivider: true,
                    onPress: () => navigation.navigate('BackupSettings'),
                })}
                {renderSettingRow({
                    icon: "delete-restore",
                    iconBg: isDark ? colors.surfaceVariant : '#fef2f2',
                    iconColor: colors.error,
                    title: "Recycle Bin",
                    subtitle: "Restore or permanently delete binned items (7-day safety net)",
                    showDivider: false,
                    onPress: () => navigation.navigate('RecycleBin'),
                })}
            </View>

            {/* ── Category 2: Security & Privacy ── */}
            <View style={styles.sectionHeaderArea}>
                <MaterialCommunityIcons name="shield-lock-outline" size={14} color={colors.textSecondary} style={{ marginRight: 6 }} />
                <Text style={styles.sectionHeaderText}>{t('settings.securityPrivacySection')}</Text>
            </View>
            <View style={[styles.categoryCard, { backgroundColor: colors.surface, borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                {renderSettingRow({
                    icon3d: "security",
                    title: t('settings.securityPrivacy'),
                    subtitle: t('settings.securityPrivacySub'),
                    statusBadge: isLockActive ? t('settings.protected') : t('settings.off'),
                    statusBadgeBg: isLockActive ? (isDark ? colors.surfaceVariant : '#d1fae5') : (isDark ? colors.surfaceVariant : '#f1f5f9'),
                    statusBadgeColor: isLockActive ? colors.success : colors.textMuted,
                    showDivider: true,
                    onPress: () => navigation.navigate('SecuritySettings'),
                })}
                {renderSettingRow({
                    icon: "shield-check-outline",
                    iconBg: isDark ? colors.surfaceVariant : '#ecfdf5',
                    iconColor: colors.success,
                    title: t('settings.privacyTerms'),
                    subtitle: t('settings.privacyTermsSub'),
                    showDivider: false,
                    onPress: () => navigation.navigate('PrivacyTerms'),
                })}
            </View>

            {/* ── Category 3: Preferences & Display ── */}
            <View style={styles.sectionHeaderArea}>
                <MaterialCommunityIcons name="palette-outline" size={14} color={colors.textSecondary} style={{ marginRight: 6 }} />
                <Text style={styles.sectionHeaderText}>{t('settings.preferencesDisplay')}</Text>
            </View>
            <View style={[styles.categoryCard, { backgroundColor: colors.surface, borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                {renderSettingRow({
                    icon: "translate",
                    iconBg: isDark ? colors.surfaceVariant : '#e0f2fe',
                    iconColor: colors.primary,
                    title: t('settings.language'),
                    subtitle: t('settings.languageSub'),
                    statusBadge: `${activeLanguage.flag} ${activeLanguage.nativeName}`,
                    statusBadgeBg: isDark ? colors.surfaceVariant : '#f0e6ff',
                    statusBadgeColor: colors.primary,
                    showDivider: true,
                    onPress: () => setShowLanguageDialog(true),
                })}
                {renderSettingRow({
                    icon3d: "tune",
                    title: t('settings.appearanceTheme'),
                    subtitle: t('settings.appearanceThemeSub'),
                    statusBadge: themeMode === 'MIDNIGHT' ? t('settings.oled') : themeMode === 'LIGHT' ? t('settings.light') : themeMode === 'DARK' ? t('settings.dark') : t('settings.system'),
                    statusBadgeBg: isDark ? colors.surfaceVariant : '#f1f5f9',
                    statusBadgeColor: colors.primary,
                    showDivider: true,
                    onPress: () => navigation.navigate('AppearanceSettings'),
                })}
                {renderSettingRow({
                    icon3d: "coins",
                    title: t('settings.currencyFormats'),
                    subtitle: t('settings.currencyFormatsSub'),
                    statusBadge: `${currencySymbol} • ${numberFormat === 'INDIAN' ? t('settings.lakhs') : t('settings.millions')}`,
                    statusBadgeBg: isDark ? colors.surfaceVariant : '#e8f5e9',
                    statusBadgeColor: colors.success,
                    showDivider: false,
                    onPress: () => navigation.navigate('CurrencySettings'),
                })}
            </View>

            {/* ── Category 4: Notifications & Reminders ── */}
            <View style={styles.sectionHeaderArea}>
                <MaterialCommunityIcons name="bell-ring-outline" size={14} color={colors.textSecondary} style={{ marginRight: 6 }} />
                <Text style={styles.sectionHeaderText}>{t('settings.notificationsReminders')}</Text>
            </View>
            <View style={[styles.categoryCard, { backgroundColor: colors.surface, borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                {renderSettingRow({
                    icon3d: "bell",
                    title: t('settings.notificationsAlerts'),
                    subtitle: t('settings.notificationsAlertsSub'),
                    statusBadge: isBudgetAlertActive ? t('settings.alertsOn') : t('settings.muted'),
                    statusBadgeBg: isDark ? colors.surfaceVariant : '#fef3c7',
                    statusBadgeColor: '#d97706',
                    showDivider: false,
                    onPress: () => navigation.navigate('NotificationSettings'),
                })}
            </View>

            {/* ── Category 5: About & Support ── */}
            <View style={styles.sectionHeaderArea}>
                <MaterialCommunityIcons name="information-outline" size={14} color={colors.textSecondary} style={{ marginRight: 6 }} />
                <Text style={styles.sectionHeaderText}>{t('settings.aboutSupport')}</Text>
            </View>
            <View style={[styles.categoryCard, { backgroundColor: colors.surface, borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                {renderSettingRow({
                    icon3d: "help",
                    title: t('settings.helpCenterGuides'),
                    subtitle: t('settings.helpCenterGuidesSub'),
                    showDivider: true,
                    onPress: () => navigation.navigate('Help'),
                })}
                {renderSettingRow({
                    icon: "cellphone-arrow-down",
                    iconBg: isDark ? colors.surfaceVariant : '#eff6ff',
                    iconColor: colors.primary,
                    title: t('settings.checkUpdates'),
                    subtitle: `v${Application.nativeApplicationVersion || '1.1.0'} • Build ${Application.nativeBuildVersion || '1'}`,
                    statusBadge: isCheckingUpdate ? 'Checking...' : undefined,
                    showDivider: true,
                    onPress: handleCheckUpdate,
                })}
                {renderSettingRow({
                    icon: "email-outline",
                    iconBg: isDark ? colors.surfaceVariant : '#fdf2f8',
                    iconColor: "#db2777",
                    title: t('settings.contactSupport'),
                    subtitle: t('settings.contactSupportSub'),
                    showDivider: false,
                    onPress: handleContactSupport,
                })}
            </View>

            {/* Polished Footer */}
            <View style={styles.settingsFooterArea}>
                <Text style={[styles.settingsFooterVersion, { color: colors.textSecondary }]}>
                    CleverCash v{Application.nativeApplicationVersion || '1.1.0'}
                </Text>
                <Text style={[styles.settingsFooterTagline, { color: colors.textMuted }]}>
                    Smart money management • 100% Offline & Private
                </Text>
            </View>

            {/* Language Selection Dialog */}
            <Portal>
                <Dialog visible={showLanguageDialog} onDismiss={() => setShowLanguageDialog(false)} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>{t('settings.selectLanguage')}</Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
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
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setShowLanguageDialog(false)}>{t('common.cancel')}</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>

            {/* Edit UPI Dialog */}
            <Portal>
                <Dialog visible={showUpiDialog} onDismiss={() => setShowUpiDialog(false)} style={styles.dialog}>
                    <Dialog.Title style={styles.dialogTitle}>{t('settings.primaryUpiId')}</Dialog.Title>
                    <Dialog.ScrollArea style={{ paddingHorizontal: 0 }}>
                        <KeyboardAwareScrollView
                            enableOnAndroid={true}
                            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
                            keyboardShouldPersistTaps="handled"
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingHorizontal: 24, paddingVertical: 12 }}
                        >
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
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button onPress={() => setShowUpiDialog(false)}>{t('common.cancel')}</Button>
                        <Button mode="contained" buttonColor={colors.primary} textColor={colors.onPrimary} onPress={handleSaveUpi} style={{ marginLeft: 8 }}>{t('settings.saveUpi')}</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </KeyboardAwareScrollView>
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
    profileActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginTop: 12,
        paddingTop: 10,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: isDark ? colors.border : '#e2e8f0',
    },
    profileName: {
        fontSize: 16,
        fontWeight: '800',
        flexShrink: 1,
    },
    profileEmail: {
        fontSize: 12,
        marginTop: 3,
        flexShrink: 1,
    },
    connectedPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 8,
        borderWidth: 1,
        flexShrink: 0,
    },
    connectedPillText: {
        fontSize: 9.5,
        fontWeight: '800',
    },
    upiPill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 14,
        borderWidth: 1,
        gap: 6,
        flexShrink: 1,
    },
    upiPillText: {
        fontSize: 11,
        fontWeight: '800',
        flexShrink: 1,
    },
    sectionHeaderArea: {
        flexDirection: 'row',
        alignItems: 'center',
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
    categoryCard: {
        marginHorizontal: 16,
        borderRadius: 18,
        borderWidth: 1,
        elevation: 1,
        overflow: 'hidden',
    },
    settingRowItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 11,
        paddingHorizontal: 14,
    },
    iconBox3D: {
        width: 38,
        height: 38,
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconBox: {
        width: 38,
        height: 38,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    settingTextCol: {
        flex: 1,
        marginLeft: 12,
        marginRight: 6,
    },
    settingTitle: {
        fontSize: 14,
        fontWeight: '700',
        letterSpacing: -0.2,
    },
    settingSubtitle: {
        fontSize: 11.5,
        marginTop: 2,
        letterSpacing: -0.1,
    },
    settingRowDivider: {
        height: 1,
        marginLeft: 64,
    },
    statusBadge: {
        paddingHorizontal: 8,
        paddingVertical: 3.5,
        borderRadius: 8,
        marginRight: 6,
    },
    statusBadgeText: {
        fontSize: 10.5,
        fontWeight: '800',
    },
    settingsFooterArea: {
        paddingHorizontal: 20,
        paddingTop: 24,
        paddingBottom: 12,
        alignItems: 'center',
    },
    settingsFooterVersion: {
        fontSize: 12,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    settingsFooterTagline: {
        fontSize: 11,
        marginTop: 3,
        textAlign: 'center',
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
