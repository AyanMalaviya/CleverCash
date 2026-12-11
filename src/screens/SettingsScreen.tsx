// src/screens/SettingsScreen.tsx
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { StyleSheet, View, ScrollView, TouchableOpacity, Alert, Linking, Image, Platform, useWindowDimensions } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { APP_ROUTES } from '../navigation/routes';
import { KeyboardAwareScrollView } from 'react-native-keyboard-aware-scroll-view';
import { Text, Dialog, Portal, Button, TextInput as PaperInput } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';

import { useAppTheme, AppColors, IconTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useCurrency } from '../context/CurrencyContext';
import { useLanguage } from '../context/LanguageContext';
import { useAsyncAction } from '../hooks/useAsyncAction';
import { showActionFeedback } from '../services/FeedbackToastService';
import { AppIcon3D, Icon3DName } from '../components/AppIcon3D';
import { GlassSheenOverlay, NativeBottomSheet, getGlassCardStyle } from '../components/ui';
import { isAppLockEnabled } from '../services/SecurityLockService';
import { isBudgetAlertsEnabled } from '../services/BudgetAlertService';
import { checkAppUpdate } from '../services/UpdateService';
import { getUserUpiId, saveUserUpiId, getSavedUserProfile, UserProfile } from '../services/AuthService';
import { updateUserUpiInAllGroups } from '../services/GroupService';

interface SettingRowProps {
    icon?: keyof typeof MaterialCommunityIcons.glyphMap;
    icon3d?: Icon3DName;
    iconColor?: string;
    iconBg?: string;
    title: string;
    subtitle?: string;
    statusBadge?: string;
    statusBadgeBg?: string;
    statusBadgeColor?: string;
    secondaryBadge?: string;
    secondaryBadgeBg?: string;
    secondaryBadgeColor?: string;
    secondaryBadgeIcon?: keyof typeof MaterialCommunityIcons.glyphMap;
    onPress: () => void;
    showDivider?: boolean;
    colors: AppColors;
    isDark: boolean;
    styles: ReturnType<typeof createStyles>;
}

const SettingRow = React.memo(function SettingRow({
    icon,
    icon3d,
    iconColor,
    iconBg,
    title,
    subtitle,
    statusBadge,
    statusBadgeBg,
    statusBadgeColor,
    secondaryBadge,
    secondaryBadgeBg,
    secondaryBadgeColor,
    secondaryBadgeIcon,
    onPress,
    showDivider = true,
    colors,
    isDark,
    styles,
}: SettingRowProps) {
    return (
        <View>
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
                {(statusBadge || secondaryBadge) ? (
                    <View style={styles.statusBadgesGroup}>
                        {statusBadge ? (
                            <View style={[styles.statusBadge, { backgroundColor: statusBadgeBg || (isDark ? colors.surfaceVariant : '#f1f5f9') }]}>
                                <Text style={[styles.statusBadgeText, { color: statusBadgeColor || colors.primary }]} numberOfLines={1} ellipsizeMode="tail">
                                    {statusBadge}
                                </Text>
                            </View>
                        ) : null}
                        {secondaryBadge ? (
                            <View style={[styles.statusBadge, styles.secondaryStatusBadge, { backgroundColor: secondaryBadgeBg || (isDark ? colors.surfaceVariant : '#eef2ff') }]}>
                                {secondaryBadgeIcon ? (
                                    <MaterialCommunityIcons name={secondaryBadgeIcon} size={11} color={secondaryBadgeColor || colors.primary} />
                                ) : null}
                                <Text style={[styles.statusBadgeText, { color: secondaryBadgeColor || colors.primary }]} numberOfLines={1} ellipsizeMode="tail">
                                    {secondaryBadge}
                                </Text>
                            </View>
                        ) : null}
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
});

export default function SettingsScreen() {
    const router = useRouter();
    const isMounted = useRef(true);
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const { colors, isDark, themeMode, iconTheme, frostedGlass } = useAppTheme();
    const { user: authUser, refreshAuth, signIn, isSigningIn } = useAuth();
    const { currencySymbol, numberFormat } = useCurrency();
    const { t, currentLanguage, setLanguage, languageOptions } = useLanguage();
    const styles = useMemo(() => createStyles(colors, isDark), [colors, isDark]);
    const profileGlassStyle = useMemo(
        () => getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 20, elevated: 'high' }),
        [colors, isDark, frostedGlass]
    );
    const categoryGlassStyle = useMemo(
        () => getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 18, elevated: 'medium' }),
        [colors, isDark, frostedGlass]
    );

    const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
    const [upiId, setUpiId] = useState<string>('');
    const [manualUpiOverride, setManualUpiOverride] = useState<{ value: string; uid: string | null } | null>(null);
    const [tempUpiId, setTempUpiId] = useState<string>('');
    const [showUpiDialog, setShowUpiDialog] = useState(false);
    const [showLanguageDialog, setShowLanguageDialog] = useState(false);

    // Live summary status badges
    const [isOverviewLoaded, setIsOverviewLoaded] = useState(false);
    const [isLockActive, setIsLockActive] = useState(false);
    const [isBudgetAlertActive, setIsBudgetAlertActive] = useState(true);
    const [googleDriveEmail, setGoogleDriveEmail] = useState<string | null>(null);
    const showUpiDialogRef = useRef(showUpiDialog);
    useEffect(() => {
        showUpiDialogRef.current = showUpiDialog;
    }, [showUpiDialog]);

    const { isRunning: isCheckingUpdate, run: runCheckUpdate } = useAsyncAction({
        busyMessage: 'Checking for updates...',
    });
    const { isRunning: isSavingUpi, run: runSaveUpi } = useAsyncAction({
        busyMessage: 'Saving UPI ID...',
    });
    const { isRunning: isLinkingGoogle, run: runLinkGoogle } = useAsyncAction({
        busyMessage: 'Signing in with Google...',
    });
    const { isRunning: isChangingLanguage, run: runChangeLanguage } = useAsyncAction({
        busyMessage: 'Updating language...',
    });

    const activeLanguage = useMemo(
        () => languageOptions.find((l) => l.code === currentLanguage) || languageOptions[0],
        [languageOptions, currentLanguage]
    );

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    useFocusEffect(
        useCallback(() => {
            let active = true;
            const loadOverviewData = async () => {
                try {
                    const [profile, savedUpi, locked, budgetAlerts, driveEmail] = await Promise.all([
                        getSavedUserProfile(),
                        getUserUpiId(),
                        isAppLockEnabled(),
                        isBudgetAlertsEnabled(),
                        AsyncStorage.getItem('@google_drive_email'),
                    ]);
                    if (active && isMounted.current) {
                        if (profile) setUserProfile(profile);
                        const resolvedUpi = savedUpi || profile?.upiId || '';
                        setUpiId(resolvedUpi);
                        setManualUpiOverride(null);
                        if (!showUpiDialogRef.current) {
                            setTempUpiId(resolvedUpi);
                        }
                        setIsLockActive(locked);
                        setIsBudgetAlertActive(budgetAlerts);
                        setGoogleDriveEmail(driveEmail);
                    }
                } catch {
                    // Preserve defaults on storage read failure
                } finally {
                    if (active && isMounted.current) {
                        setIsOverviewLoaded(true);
                    }
                }
            };
            loadOverviewData();
            return () => {
                active = false;
            };
        }, [])
    );

    const activeProfile = authUser || userProfile;
    const isGoogleLinked = Boolean(activeProfile?.email);
    const currentUpiOwnerUid = authUser?.uid ?? userProfile?.uid ?? null;
    const effectiveUpiId =
        manualUpiOverride && manualUpiOverride.uid === currentUpiOwnerUid
            ? manualUpiOverride.value
            : (authUser?.upiId || upiId || '');

    const handleSaveUpi = useCallback(() => {
        void runSaveUpi(async () => {
            const clean = tempUpiId.trim();
            await saveUserUpiId(clean);
            if (!isMounted.current) return;
            setUpiId(clean);
            setManualUpiOverride({ value: clean, uid: currentUpiOwnerUid });
            setShowUpiDialog(false);
            const targetUid = authUser?.uid || userProfile?.uid;
            if (clean && targetUid) {
                updateUserUpiInAllGroups(targetUid, clean).catch(() => {});
            }
            await refreshAuth().catch(() => {});
            if (!isMounted.current) return;
            Alert.alert(t('settings.upiSavedTitle') || "UPI ID Saved", t('settings.upiSavedMessage') || "Your primary settlement UPI ID has been updated.");
        });
    }, [runSaveUpi, tempUpiId, currentUpiOwnerUid, authUser?.uid, userProfile?.uid, refreshAuth, t]);

    const getIconThemeLabel = (theme: IconTheme): string => {
        switch (theme) {
            case 'VIBRANT_3D':
                return t('appearance.vibrant3d');
            case 'MONOCHROME':
                return t('appearance.monochrome');
            case 'NEON_CYBER':
                return t('appearance.neonCyber');
            case 'PASTEL_SOFT':
                return t('appearance.pastelSoft');
            case 'MODERN_CLEAN':
            default:
                return t('appearance.modernClean');
        }
    };

    const activeThemeLabel =
        themeMode === 'MIDNIGHT'
            ? t('settings.oled')
            : themeMode === 'LIGHT'
                ? t('settings.light')
                : themeMode === 'DARK'
                    ? t('settings.dark')
                    : t('settings.system');
    const activeIconLabel = getIconThemeLabel(iconTheme);

    const handleCheckUpdate = useCallback(() => {
        void runCheckUpdate(async () => {
            try {
                await checkAppUpdate(true);
            } catch {
                if (!isMounted.current) return;
                Alert.alert(
                    t('settings.updateCheckFailed') || "Update Check Failed",
                    t('settings.updateCheckFailedMessage') || "Unable to check for updates. Please check your internet connection."
                );
            }
        });
    }, [runCheckUpdate, t]);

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
        <KeyboardAwareScrollView
            enableOnAndroid={true}
            extraScrollHeight={Platform.OS === 'ios' ? 20 : 40}
            style={styles.container}
            contentContainerStyle={[styles.contentContainer, { paddingBottom: insets.bottom + 40 }]}
            showsVerticalScrollIndicator={false}
        >
            {/* Top User Profile Card */}
            <View style={[styles.profileCard, profileGlassStyle]}>
                <GlassSheenOverlay borderRadius={20} />
                <View style={styles.profileRow}>
                    {activeProfile?.photoURL ? (
                        <Image source={{ uri: activeProfile.photoURL }} style={styles.avatarImg} />
                    ) : (
                        <View style={[styles.avatarFallback, { backgroundColor: colors.primary }]}>
                            <Text style={styles.avatarText}>
                                {(activeProfile?.displayName || activeProfile?.email || 'C')[0].toUpperCase()}
                            </Text>
                        </View>
                    )}
                    <View style={{ flex: 1, marginLeft: 14, minWidth: 0, justifyContent: 'center' }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <Text style={[styles.profileName, { color: colors.text }]} numberOfLines={1}>
                                {activeProfile?.displayName || 'Personal Account'}
                            </Text>
                            {activeProfile?.email && (
                                <View style={[styles.connectedPill, { backgroundColor: isDark ? colors.successLight : '#ecfdf5', borderColor: isDark ? colors.success : '#d1fae5' }]}>
                                    <MaterialCommunityIcons name="check" size={10} color={colors.success} />
                                    <Text style={[styles.connectedPillText, { color: colors.success }]}>Connected</Text>
                                </View>
                            )}
                        </View>
                        <Text style={[styles.profileEmail, { color: colors.textSecondary }]} numberOfLines={1} ellipsizeMode="tail">
                            {activeProfile?.email || 'Offline Guest Profile'}
                        </Text>
                    </View>
                </View>

                {/* Dedicated Action Bar below Profile Info: No collision with email or name */}
                <View style={[styles.profileActionsRow, { flexWrap: 'wrap', gap: 8 }]}>
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={() => {
                            setTempUpiId(effectiveUpiId);
                            setShowUpiDialog(true);
                        }}
                        style={[styles.upiPill, { backgroundColor: isDark ? colors.surfaceVariant : '#f0e6ff', borderColor: isDark ? colors.border : '#e9d5ff' }]}
                    >
                        <MaterialCommunityIcons name="qrcode-scan" size={13} color={colors.primary} />
                        <Text style={[styles.upiPillText, { color: colors.primary }]} numberOfLines={1}>
                            {effectiveUpiId ? `UPI: ${effectiveUpiId}` : t('settings.addUpi')}
                        </Text>
                        {isGoogleLinked && (
                            <MaterialCommunityIcons name="cloud-check-outline" size={13} color={colors.success} style={{ marginLeft: 2 }} />
                        )}
                        <MaterialCommunityIcons name="pencil-outline" size={12} color={colors.primary} style={{ marginLeft: 2 }} />
                    </TouchableOpacity>
                    {!isGoogleLinked && (
                        <TouchableOpacity
                            activeOpacity={0.75}
                            onPress={() => {
                                if (isSigningIn) {
                                    showActionFeedback('Signing in with Google...');
                                    return;
                                }
                                void runLinkGoogle(async () => {
                                    try {
                                        const signed = await signIn();
                                        if (signed && isMounted.current) {
                                            setUserProfile(signed);
                                            setManualUpiOverride(null);
                                            if (signed.upiId) {
                                                setUpiId(signed.upiId);
                                                setTempUpiId(signed.upiId);
                                            }
                                        }
                                    } catch (err: any) {
                                        if (!isMounted.current) return;
                                        Alert.alert('Google Sign-In', err?.message || 'Unable to sign in with Google right now.');
                                    }
                                });
                            }}
                            style={[
                                styles.upiPill,
                                {
                                    backgroundColor: isDark ? 'rgba(99, 102, 241, 0.16)' : '#eef2ff',
                                    borderColor: isDark ? 'rgba(165, 180, 252, 0.35)' : '#c7d2fe',
                                    opacity: (isSigningIn || isLinkingGoogle) ? 0.6 : 1,
                                },
                            ]}
                        >
                            <MaterialCommunityIcons name="google" size={13} color={colors.primary} />
                            <Text style={[styles.upiPillText, { color: colors.primary }]} numberOfLines={1}>
                                {(isSigningIn || isLinkingGoogle) ? 'Linking...' : 'Link Google'}
                            </Text>
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            {/* ── Category 1: Account & Cloud Backup ── */}
            <View style={styles.sectionHeaderArea}>
                <MaterialCommunityIcons name="cloud-sync-outline" size={14} color={colors.textSecondary} style={{ marginRight: 6 }} />
                <Text style={styles.sectionHeaderText}>{t('settings.accountCloud')}</Text>
            </View>
            <View style={[styles.categoryCard, categoryGlassStyle]}>
                <GlassSheenOverlay borderRadius={18} />
                <SettingRow
                    colors={colors}
                    isDark={isDark}
                    styles={styles}
                    icon="qrcode-scan"
                    iconBg={isDark ? colors.surfaceVariant : '#f0e6ff'}
                    iconColor={colors.primary}
                    title={t('settings.primaryUpiId')}
                    subtitle={
                        effectiveUpiId
                            ? `${effectiveUpiId}${isGoogleLinked ? ` • ${t('settings.upiCloudSyncedHint')}` : ''}`
                            : isGoogleLinked
                                ? `${t('settings.upiPlaceholder')} • ${t('settings.upiCloudSyncedHint')}`
                                : t('settings.upiPlaceholder')
                    }
                    statusBadge={effectiveUpiId ? t('settings.upiActive') : t('settings.addUpi')}
                    statusBadgeBg={isDark ? colors.surfaceVariant : '#f0e6ff'}
                    statusBadgeColor={colors.primary}
                    showDivider
                    onPress={() => {
                        setTempUpiId(effectiveUpiId);
                        setShowUpiDialog(true);
                    }}
                />
                <SettingRow
                    colors={colors}
                    isDark={isDark}
                    styles={styles}
                    icon3d="backup"
                    title={t('settings.backupCloudSync')}
                    subtitle={t('settings.backupCloudSyncSub')}
                    statusBadge={!isOverviewLoaded ? '...' : (googleDriveEmail ? t('settings.googleDrive') : t('settings.offline'))}
                    statusBadgeBg={isDark ? colors.surfaceVariant : '#e0f2fe'}
                    statusBadgeColor="#0284c7"
                    showDivider
                    onPress={() => router.push(APP_ROUTES.BACKUP_SETTINGS)}
                />
                <SettingRow
                    colors={colors}
                    isDark={isDark}
                    styles={styles}
                    icon="delete-restore"
                    iconBg={isDark ? colors.surfaceVariant : '#fef2f2'}
                    iconColor={colors.error}
                    title="Recycle Bin"
                    subtitle="Restore or permanently delete binned items"
                    showDivider={false}
                    onPress={() => router.push(APP_ROUTES.RECYCLE_BIN)}
                />
            </View>

            {/* ── Category 2: Security & Privacy ── */}
            <View style={styles.sectionHeaderArea}>
                <MaterialCommunityIcons name="shield-lock-outline" size={14} color={colors.textSecondary} style={{ marginRight: 6 }} />
                <Text style={styles.sectionHeaderText}>{t('settings.securityPrivacySection')}</Text>
            </View>
            <View style={[styles.categoryCard, categoryGlassStyle]}>
                <GlassSheenOverlay borderRadius={18} />
                <SettingRow
                    colors={colors}
                    isDark={isDark}
                    styles={styles}
                    icon3d="security"
                    title={t('settings.securityPrivacy')}
                    subtitle={t('settings.securityPrivacySub')}
                    statusBadge={!isOverviewLoaded ? '...' : (isLockActive ? t('settings.protected') : t('settings.off'))}
                    statusBadgeBg={isDark ? colors.surfaceVariant : '#d1fae5'}
                    statusBadgeColor={!isOverviewLoaded ? colors.textMuted : (isLockActive ? colors.success : colors.textMuted)}
                    showDivider
                    onPress={() => router.push(APP_ROUTES.SECURITY_SETTINGS)}
                />
                <SettingRow
                    colors={colors}
                    isDark={isDark}
                    styles={styles}
                    icon="shield-check-outline"
                    iconBg={isDark ? colors.surfaceVariant : '#ecfdf5'}
                    iconColor={colors.success}
                    title={t('settings.privacyTerms')}
                    subtitle={t('settings.privacyTermsSub')}
                    showDivider={false}
                    onPress={() => router.push(APP_ROUTES.PRIVACY_TERMS)}
                />
            </View>

            {/* ── Category 3: Preferences & Display ── */}
            <View style={styles.sectionHeaderArea}>
                <MaterialCommunityIcons name="palette-outline" size={14} color={colors.textSecondary} style={{ marginRight: 6 }} />
                <Text style={styles.sectionHeaderText}>{t('settings.preferencesDisplay')}</Text>
            </View>
            <View style={[styles.categoryCard, categoryGlassStyle]}>
                <GlassSheenOverlay borderRadius={18} />
                <SettingRow
                    colors={colors}
                    isDark={isDark}
                    styles={styles}
                    icon="translate"
                    iconBg={isDark ? colors.surfaceVariant : '#e0f2fe'}
                    iconColor={colors.primary}
                    title={t('settings.language')}
                    subtitle={t('settings.languageSub')}
                    statusBadge={`${activeLanguage.flag} ${activeLanguage.nativeName}`}
                    statusBadgeBg={isDark ? colors.surfaceVariant : '#f0e6ff'}
                    statusBadgeColor={colors.primary}
                    showDivider
                    onPress={() => setShowLanguageDialog(true)}
                />
                <SettingRow
                    colors={colors}
                    isDark={isDark}
                    styles={styles}
                    icon3d="tune"
                    title={t('settings.appearanceTheme')}
                    subtitle={`${activeIconLabel} • ${frostedGlass !== false ? t('settings.glassOn') : `${t('appearance.frostedGlassTitle')}: ${t('settings.off')}`}`}
                    statusBadge={activeThemeLabel}
                    statusBadgeBg={isDark ? colors.surfaceVariant : '#f1f5f9'}
                    statusBadgeColor={colors.primary}
                    secondaryBadge={activeIconLabel}
                    secondaryBadgeBg={isDark ? 'rgba(99, 102, 241, 0.18)' : '#eef2ff'}
                    secondaryBadgeColor={colors.primary}
                    secondaryBadgeIcon="shape-outline"
                    showDivider
                    onPress={() => router.push(APP_ROUTES.APPEARANCE_SETTINGS)}
                />
                <SettingRow
                    colors={colors}
                    isDark={isDark}
                    styles={styles}
                    icon3d="coins"
                    title={t('settings.currencyFormats')}
                    subtitle={t('settings.currencyFormatsSub')}
                    statusBadge={`${currencySymbol} • ${numberFormat === 'INDIAN' ? t('settings.lakhs') : t('settings.millions')}`}
                    statusBadgeBg={isDark ? colors.surfaceVariant : '#e8f5e9'}
                    statusBadgeColor={colors.success}
                    showDivider={false}
                    onPress={() => router.push(APP_ROUTES.CURRENCY_SETTINGS)}
                />
            </View>

            {/* ── Category 4: Notifications & Reminders ── */}
            <View style={styles.sectionHeaderArea}>
                <MaterialCommunityIcons name="bell-ring-outline" size={14} color={colors.textSecondary} style={{ marginRight: 6 }} />
                <Text style={styles.sectionHeaderText}>{t('settings.notificationsReminders')}</Text>
            </View>
            <View style={[styles.categoryCard, categoryGlassStyle]}>
                <GlassSheenOverlay borderRadius={18} />
                <SettingRow
                    colors={colors}
                    isDark={isDark}
                    styles={styles}
                    icon3d="bell"
                    title={t('settings.notificationsAlerts')}
                    subtitle={t('settings.notificationsAlertsSub')}
                    statusBadge={!isOverviewLoaded ? '...' : (isBudgetAlertActive ? t('settings.alertsOn') : t('settings.muted'))}
                    statusBadgeBg={isDark ? colors.surfaceVariant : '#fef3c7'}
                    statusBadgeColor="#d97706"
                    showDivider={false}
                    onPress={() => router.push(APP_ROUTES.NOTIFICATION_SETTINGS)}
                />
            </View>

            {/* ── Category 5: About & Support ── */}
            <View style={styles.sectionHeaderArea}>
                <MaterialCommunityIcons name="information-outline" size={14} color={colors.textSecondary} style={{ marginRight: 6 }} />
                <Text style={styles.sectionHeaderText}>{t('settings.aboutSupport')}</Text>
            </View>
            <View style={[styles.categoryCard, categoryGlassStyle]}>
                <GlassSheenOverlay borderRadius={18} />
                <SettingRow
                    colors={colors}
                    isDark={isDark}
                    styles={styles}
                    icon3d="help"
                    title={t('settings.helpCenterGuides')}
                    subtitle={t('settings.helpCenterGuidesSub')}
                    showDivider
                    onPress={() => router.push(APP_ROUTES.HELP)}
                />
                <SettingRow
                    colors={colors}
                    isDark={isDark}
                    styles={styles}
                    icon="cellphone-arrow-down"
                    iconBg={isDark ? colors.surfaceVariant : '#eff6ff'}
                    iconColor={colors.primary}
                    title={t('settings.checkUpdates')}
                    subtitle={`v${Application.nativeApplicationVersion || '1.1.0'} • Build ${Application.nativeBuildVersion || '1'}`}
                    statusBadge={isCheckingUpdate ? 'Checking...' : undefined}
                    showDivider
                    onPress={handleCheckUpdate}
                />
                <SettingRow
                    colors={colors}
                    isDark={isDark}
                    styles={styles}
                    icon="email-outline"
                    iconBg={isDark ? colors.surfaceVariant : '#fdf2f8'}
                    iconColor="#db2777"
                    title={t('settings.contactSupport')}
                    subtitle={t('settings.contactSupportSub')}
                    showDivider={false}
                    onPress={handleContactSupport}
                />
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

            {/* Language Selection Sheet */}
            <NativeBottomSheet
                isPresented={showLanguageDialog}
                onDismiss={() => { if (!isChangingLanguage) setShowLanguageDialog(false); }}
                snapPoints={['half', 'full']}
            >
                <View style={{ width: '100%' }}>
                    <Text style={[styles.dialogTitle, { marginBottom: 14 }]}>{t('settings.selectLanguage')}</Text>
                    <ScrollView
                        style={{ maxHeight: Math.min(460, windowHeight * 0.6) }}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                    >
                        <View style={{ gap: 10 }}>
                            {languageOptions.map((opt) => {
                                const isSelected = currentLanguage === opt.code;
                                return (
                                    <TouchableOpacity
                                        key={opt.code}
                                        activeOpacity={0.7}
                                        onPress={() => {
                                            void runChangeLanguage(async () => {
                                                await setLanguage(opt.code);
                                                if (isMounted.current) setShowLanguageDialog(false);
                                            });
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
                    </ScrollView>
                    <Button disabled={isChangingLanguage} onPress={() => setShowLanguageDialog(false)} style={{ marginTop: 8 }}>
                        {t('common.cancel')}
                    </Button>
                </View>
            </NativeBottomSheet>

            {/* Edit UPI Dialog */}
            <Portal>
                <Dialog visible={showUpiDialog} onDismiss={() => { if (!isSavingUpi) setShowUpiDialog(false); }} style={styles.dialog}>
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
                        <View
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 6,
                                paddingHorizontal: 10,
                                paddingVertical: 8,
                                borderRadius: 10,
                                marginBottom: 12,
                                backgroundColor: isGoogleLinked
                                    ? isDark ? 'rgba(16, 185, 129, 0.14)' : '#ecfdf5'
                                    : isDark ? 'rgba(245, 158, 11, 0.14)' : '#fffbeb',
                                borderWidth: 1,
                                borderColor: isGoogleLinked
                                    ? isDark ? 'rgba(16, 185, 129, 0.35)' : '#a7f3d0'
                                    : isDark ? 'rgba(245, 158, 11, 0.35)' : '#fde68a',
                            }}
                        >
                            <MaterialCommunityIcons
                                name={isGoogleLinked ? 'google' : 'cloud-off-outline'}
                                size={15}
                                color={isGoogleLinked ? colors.success : colors.warning}
                            />
                            <Text
                                style={{
                                    flex: 1,
                                    fontSize: 11.5,
                                    fontWeight: '600',
                                    color: isGoogleLinked ? colors.success : colors.warning,
                                }}
                            >
                                {isGoogleLinked
                                    ? `${t('settings.upiCloudSyncedHint')} (${activeProfile?.email})`
                                    : t('settings.upiGuestHint')}
                            </Text>
                        </View>
                        <PaperInput
                            key={showUpiDialog ? 'upi-input-open' : 'upi-input-closed'}
                            label={t('settings.upiIdLabel')}
                            placeholder={t('settings.upiPlaceholder')}
                            defaultValue={tempUpiId}
                            onChangeText={setTempUpiId}
                            autoCapitalize="none"
                            autoCorrect={false}
                            spellCheck={false}
                            mode="outlined"
                            style={styles.input}
                        />
                        </KeyboardAwareScrollView>
                    </Dialog.ScrollArea>
                    <Dialog.Actions>
                        <Button disabled={isSavingUpi} onPress={() => setShowUpiDialog(false)}>{t('common.cancel')}</Button>
                        <Button
                            mode="contained"
                            buttonColor={colors.primary}
                            textColor={colors.onPrimary}
                            loading={isSavingUpi}
                            disabled={isSavingUpi}
                            onPress={handleSaveUpi}
                            style={{ marginLeft: 8 }}
                        >
                            {isSavingUpi ? 'Saving...' : t('settings.saveUpi')}
                        </Button>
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
        minWidth: 0,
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
    statusBadgesGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        justifyContent: 'flex-end',
        gap: 4,
        maxWidth: '48%',
        marginRight: 6,
    },
    statusBadge: {
        paddingHorizontal: 8,
        paddingVertical: 3.5,
        borderRadius: 8,
        flexShrink: 0,
    },
    secondaryStatusBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 3,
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
