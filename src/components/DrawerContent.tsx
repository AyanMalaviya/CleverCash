import React, { Suspense, useState, useEffect } from 'react';
import {
    View,
    Text,
    Image,
    TouchableOpacity,
    StyleSheet,
    Modal,
    Pressable,
    Alert,
    ActivityIndicator,
    Platform,
    StatusBar,
    ScrollView,
} from 'react-native';
import { DrawerContentScrollView, type DrawerContentComponentProps } from 'expo-router/drawer';
import { router, type Href } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Application from 'expo-application';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { checkAppUpdate, VersionInfo } from '../services/UpdateService';
import { AppIcon3D, Icon3DName } from './AppIcon3D';
import { APP_ROUTES } from '../navigation/routes';
import { cancelIdleTask, scheduleIdleTask } from '../utils/idleTask';
import { GlassSheenOverlay, getGlassCardStyle } from './ui';

const LazyExportStatementModal = React.lazy(() =>
    import('./ExportStatementModal').then((m) => ({ default: m.ExportStatementModal }))
);

const DrawerItemRow = React.memo(function DrawerItemRow({
    icon3d,
    title,
    subtitle,
    badge,
    badgeColor,
    badgeBg,
    onPress,
    showDivider = true,
}: {
    icon3d: Icon3DName;
    title: string;
    subtitle?: string;
    badge?: string;
    badgeColor?: string;
    badgeBg?: string;
    onPress: () => void;
    showDivider?: boolean;
}) {
    const { colors, isDark } = useAppTheme();
    return (
        <View>
            <TouchableOpacity activeOpacity={0.7} onPress={onPress} style={styles.drawerItemRow}>
                <View style={styles.drawerIconBox}>
                    <AppIcon3D name={icon3d} size={36} shape="squircle" />
                </View>
                <View style={styles.drawerItemTextContainer}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={[styles.drawerItemTitle, { color: colors.text }]} numberOfLines={1}>
                            {title}
                        </Text>
                        {badge && (
                            <View style={[styles.itemBadge, badgeBg ? { backgroundColor: badgeBg, borderColor: 'transparent' } : null]}>
                                <Text style={[styles.itemBadgeText, badgeColor ? { color: badgeColor } : null]}>{badge}</Text>
                            </View>
                        )}
                    </View>
                    {subtitle && (
                        <Text style={[styles.drawerItemSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
                            {subtitle}
                        </Text>
                    )}
                </View>
                <MaterialCommunityIcons name="chevron-right" size={16} color={colors.textMuted} style={{ flexShrink: 0, opacity: 0.5 }} />
            </TouchableOpacity>
            {showDivider && (
                <View
                    style={[
                        styles.drawerItemInnerDivider,
                        { backgroundColor: isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.05)' },
                    ]}
                />
            )}
        </View>
    );
});

export function DrawerContent(props: DrawerContentComponentProps) {
    const { navigation } = props;
    const { colors, isDark, frostedGlass } = useAppTheme();
    const { t, currentLanguage, setLanguage } = useLanguage();
    const insets = useSafeAreaInsets();
    const { user, signOut, switchAccount, isSigningIn, signIn } = useAuth();
    const [profileModalVisible, setProfileModalVisible] = useState(false);
    const [exportModalVisible, setExportModalVisible] = useState(false);
    const [availableUpdate, setAvailableUpdate] = useState<VersionInfo | null>(null);
    const drawerCardGlass = React.useMemo(
        () => getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 18, elevated: 'medium' }),
        [colors, isDark, frostedGlass]
    );
    const drawerModalGlass = React.useMemo(
        () => getGlassCardStyle(colors, isDark, frostedGlass, { borderRadius: 22, elevated: 'high' }),
        [colors, isDark, frostedGlass]
    );

    useEffect(() => {
        let active = true;
        const handle = scheduleIdleTask(() => {
            checkAppUpdate(false)
                .then((res) => {
                    if (active && res.updateAvailable) {
                        setAvailableUpdate(res.info || { latestVersion: 'OTA', downloadUrl: '', releaseNotes: 'Quick improvements are ready to apply' });
                    }
                })
                .catch(() => {});
        }, { timeout: 2500 });
        return () => {
            active = false;
            cancelIdleTask(handle);
        };
    }, []);

    const navigateFromDrawer = (href: Href) => {
        navigation.closeDrawer();
        router.push(href);
    };

    const handleChangeGoogleAccount = () => {
        setProfileModalVisible(false);
        setTimeout(async () => {
            try {
                const prevEmail = user?.email;
                const newProfile = await switchAccount();
                if (newProfile && newProfile.email && newProfile.email !== prevEmail) {
                    Alert.alert('Account Switched', `Signed in as ${newProfile.email}`);
                }
            } catch (e: any) {
                if (e?.code !== 'SIGN_IN_CANCELLED' && e?.code !== '12501') {
                    Alert.alert('Sign In', e.message || 'Could not change Google account');
                }
            }
        }, 150);
    };

    const topInset = Platform.OS === 'android' ? Math.max(insets.top, StatusBar.currentHeight || 0) : insets.top;
    const safeTopPadding = Math.max(topInset, 16) + 8;

    return (
        <DrawerContentScrollView
            {...props}
            contentContainerStyle={[
                styles.drawerScrollContainer,
                {
                    backgroundColor: isDark ? '#121212' : '#f8fafc',
                    paddingTop: safeTopPadding,
                    paddingBottom: Math.max(insets.bottom, 16) + 20,
                },
            ]}
            showsVerticalScrollIndicator={false}
        >
            {user ? (
                <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => setProfileModalVisible(true)}
                    style={[
                        styles.drawerProfileHeaderCard,
                        drawerCardGlass,
                    ]}
                >
                    <GlassSheenOverlay borderRadius={18} variant="subtle" />
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        {user.photoURL ? (
                            <Image source={{ uri: user.photoURL }} style={styles.drawerAvatarImage} resizeMode="cover" />
                        ) : (
                            <View style={[styles.drawerAvatarFallback, { backgroundColor: colors.primary }]}>
                                <Text style={[styles.drawerAvatarInitial, { color: colors.onPrimary }]}>
                                    {(user.displayName || user.email || 'U')[0].toUpperCase()}
                                </Text>
                            </View>
                        )}
                        <View style={{ flex: 1, marginLeft: 12 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                                <Text style={[styles.drawerProfileName, { color: colors.text }]} numberOfLines={1}>
                                    {user.displayName || 'Google Account'}
                                </Text>
                                <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textMuted} />
                            </View>
                            <Text style={[styles.drawerProfileEmail, { color: colors.textSecondary }]} numberOfLines={1}>
                                {user.email}
                            </Text>
                        </View>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 10, justifyContent: 'space-between' }}>
                        <View
                            style={[
                                styles.securityBadge,
                                { backgroundColor: isDark ? colors.successLight : '#ecfdf5', borderColor: isDark ? colors.success : '#d1fae5' },
                            ]}
                        >
                            <MaterialCommunityIcons name="google" size={12} color={colors.success} />
                            <Text style={[styles.securityBadgeText, { color: colors.success }]}>Connected</Text>
                        </View>
                        <TouchableOpacity
                            activeOpacity={0.7}
                            onPress={(e) => {
                                e.stopPropagation?.();
                                handleChangeGoogleAccount();
                            }}
                            style={[
                                styles.changeAccountPill,
                                {
                                    backgroundColor: isDark ? colors.surfaceElevated : '#f0e6ff',
                                    borderColor: isDark ? colors.border : '#d8b4fe',
                                },
                            ]}
                        >
                            <MaterialCommunityIcons name="account-switch-outline" size={13} color={isDark ? colors.text : colors.primary} />
                            <Text style={[styles.changeAccountPillText, { color: isDark ? colors.text : colors.primary }]}>Change Account</Text>
                        </TouchableOpacity>
                    </View>
                </TouchableOpacity>
            ) : (
                <View style={[styles.drawerHeader, drawerCardGlass]}>
                    <GlassSheenOverlay borderRadius={18} variant="subtle" />
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <View
                            style={[
                                styles.drawerLogoWrapper,
                                { backgroundColor: colors.logoBg, borderColor: colors.logoBorder, marginBottom: 0, justifyContent: 'center', alignItems: 'center' },
                            ]}
                        >
                            <Image source={require('../assets/images/logo-navbar.png')} style={{ width: '92%', height: '92%' }} resizeMode="contain" />
                        </View>
                        <View style={[styles.drawerHeaderText, { marginLeft: 12, marginBottom: 0, flex: 1 }]}>
                            <Text style={[styles.drawerAppTitle, { color: colors.text }]}>CleverCash</Text>
                            <Text style={[styles.drawerAppSubtitle, { color: colors.textSecondary }]}>Smart Finance & Splits</Text>
                        </View>
                    </View>
                    <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={async () => {
                            try {
                                const profile = await signIn();
                                if (profile) {
                                    navigation.closeDrawer();
                                }
                            } catch (e: any) {
                                Alert.alert('Sign-In', e.message || 'Unable to sign in with Google');
                            }
                        }}
                        disabled={isSigningIn}
                        style={[styles.drawerSignInBtn, { backgroundColor: isDark ? colors.surfaceVariant : '#f3f4f6', borderColor: colors.border }]}
                    >
                        {isSigningIn ? (
                            <ActivityIndicator size="small" color={colors.primary} />
                        ) : (
                            <>
                                <MaterialCommunityIcons name="google" size={16} color="#ea4335" style={{ marginRight: 8 }} />
                                <Text style={[styles.drawerSignInBtnText, { color: colors.text }]}>Sign in with Google</Text>
                            </>
                        )}
                    </TouchableOpacity>
                </View>
            )}

            {currentLanguage !== 'en' && (
                <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={async () => {
                        await setLanguage('en');
                    }}
                    style={[
                        styles.drawerEnglishCard,
                        {
                            backgroundColor: isDark ? '#1e1b4b' : '#eff6ff',
                            borderColor: isDark ? '#4338ca' : '#93c5fd',
                        },
                    ]}
                >
                    <Text style={{ fontSize: 22, marginRight: 10 }}>🇬🇧</Text>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.drawerEnglishTitle, { color: isDark ? '#c7d2fe' : '#1d4ed8' }]}>Change to English</Text>
                        <Text style={[styles.drawerEnglishSubtitle, { color: colors.textSecondary }]}>Tap to switch app language back to English</Text>
                    </View>
                    <MaterialCommunityIcons name="arrow-right-circle" size={20} color={isDark ? '#a5b4fc' : '#2563eb'} />
                </TouchableOpacity>
            )}

            <View style={styles.drawerSectionContainer}>
                <View style={styles.drawerSectionHeaderRow}>
                    <MaterialCommunityIcons name="wallet-outline" size={13} color={colors.textSecondary} />
                    <Text style={[styles.drawerSectionHeader, { color: colors.textSecondary }]}>{t('drawer.financialData')}</Text>
                </View>
                <View style={[styles.drawerSectionCard, drawerCardGlass]}>
                    <GlassSheenOverlay borderRadius={18} variant="subtle" />
                    <DrawerItemRow
                        icon3d="bank"
                        title={t('drawer.accounts')}
                        subtitle={t('drawer.accountsSub')}
                        onPress={() => navigateFromDrawer(APP_ROUTES.MANAGE_ACCOUNTS)}
                    />
                    <DrawerItemRow
                        icon3d="budget"
                        title={t('drawer.categoryBudgets')}
                        subtitle={t('drawer.categoryBudgetsSub')}
                        onPress={() => navigateFromDrawer(APP_ROUTES.MANAGE_BUDGETS)}
                    />
                    <DrawerItemRow
                        icon3d="schedules"
                        title={t('drawer.scheduledPayments')}
                        subtitle={t('drawer.scheduledPaymentsSub')}
                        onPress={() => navigateFromDrawer(APP_ROUTES.MANAGE_SCHEDULES)}
                    />
                    <DrawerItemRow
                        icon3d="iou"
                        title="IOU & Peer Debts"
                        subtitle="Lend & borrow ledger"
                        onPress={() => navigateFromDrawer(APP_ROUTES.IOU_ACCOUNTS)}
                    />
                    <DrawerItemRow
                        icon3d="categories"
                        title={t('drawer.categories')}
                        subtitle={t('drawer.categoriesSub')}
                        onPress={() => navigateFromDrawer(APP_ROUTES.MANAGE_CATEGORIES)}
                    />
                    <DrawerItemRow
                        icon3d="history"
                        title={t('tabs.activity')}
                        subtitle="Account, balance & notification logs"
                        onPress={() => navigateFromDrawer(APP_ROUTES.ACTIVITY)}
                    />
                    <DrawerItemRow
                        icon3d="transfer"
                        title="Export Statements"
                        subtitle="PDF & Excel reports"
                        onPress={() => {
                            navigation.closeDrawer();
                            setExportModalVisible(true);
                        }}
                    />
                    <DrawerItemRow
                        icon3d="trash"
                        title="Recycle Bin"
                        subtitle="Restore or permanently delete items"
                        onPress={() => navigateFromDrawer(APP_ROUTES.RECYCLE_BIN)}
                    />
                    <DrawerItemRow
                        icon3d="wallet"
                        title="Fix Balances & History"
                        subtitle="Edit adjustments & resolve gaps"
                        showDivider={false}
                        onPress={() => navigateFromDrawer(APP_ROUTES.BALANCE_FIX)}
                    />
                </View>
            </View>

            <View style={styles.drawerSectionContainer}>
                <View style={styles.drawerSectionHeaderRow}>
                    <MaterialCommunityIcons name="cog-outline" size={13} color={colors.textSecondary} />
                    <Text style={[styles.drawerSectionHeader, { color: colors.textSecondary }]}>{t('settings.title')}</Text>
                </View>
                <View style={[styles.drawerSectionCard, drawerCardGlass]}>
                    <GlassSheenOverlay borderRadius={18} variant="subtle" />
                    <DrawerItemRow
                        icon3d="settings"
                        title={t('drawer.settings')}
                        subtitle="Account, security, backup, themes & preferences"
                        badge={availableUpdate ? 'UPDATE READY' : undefined}
                        badgeBg={isDark ? '#064e3b' : '#ecfdf5'}
                        badgeColor={colors.success}
                        onPress={() => navigateFromDrawer(APP_ROUTES.SETTINGS)}
                    />
                    <DrawerItemRow
                        icon3d="help"
                        title={t('help.title')}
                        subtitle="Guides, FAQs & smart help assistant"
                        showDivider={false}
                        onPress={() => navigateFromDrawer(APP_ROUTES.HELP)}
                    />
                </View>
            </View>

            <Modal visible={profileModalVisible} transparent animationType="fade" onRequestClose={() => setProfileModalVisible(false)}>
                <View style={styles.modalOverlayContainer}>
                    <Pressable style={StyleSheet.absoluteFill} onPress={() => setProfileModalVisible(false)} />
                    <View style={[styles.profileModalContent, drawerModalGlass]}>
                        <GlassSheenOverlay borderRadius={22} />
                        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 4 }}>
                            <View style={{ alignItems: 'center', marginBottom: 16 }}>
                                {user?.photoURL ? (
                                    <Image source={{ uri: user.photoURL }} style={styles.profileModalAvatar} resizeMode="cover" />
                                ) : (
                                    <View style={[styles.profileModalAvatarFallback, { backgroundColor: colors.primary }]}>
                                        <Text style={{ fontSize: 32, fontWeight: '900', color: colors.onPrimary }}>
                                            {(user?.displayName || user?.email || 'U')[0].toUpperCase()}
                                        </Text>
                                    </View>
                                )}
                                <Text style={[styles.profileModalName, { color: colors.text }]}>{user?.displayName || 'Google Account'}</Text>
                                <Text style={[styles.profileModalEmail, { color: colors.textSecondary }]}>{user?.email}</Text>
                            </View>

                            <View style={[styles.profileInfoBox, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}>
                                <View style={styles.profileInfoRow}>
                                    <MaterialCommunityIcons name="account-group" size={20} color={colors.primary} style={{ marginRight: 10 }} />
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.profileInfoTitle, { color: colors.text }]}>Split Groups</Text>
                                        <Text style={[styles.profileInfoSubtitle, { color: colors.textSecondary }]}>Enabled & Real-time synced</Text>
                                    </View>
                                    <MaterialCommunityIcons name="check-circle" size={18} color={colors.success} />
                                </View>
                                <View style={[styles.infoDivider, { backgroundColor: colors.divider }]} />
                                <TouchableOpacity
                                    activeOpacity={0.7}
                                    style={styles.profileInfoRow}
                                    onPress={() => {
                                        setProfileModalVisible(false);
                                        navigateFromDrawer(APP_ROUTES.BACKUP_SETTINGS);
                                    }}
                                >
                                    <MaterialCommunityIcons name="google-drive" size={20} color="#0f9d58" style={{ marginRight: 10 }} />
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.profileInfoTitle, { color: colors.text }]}>Google Drive Backups</Text>
                                        <Text style={[styles.profileInfoSubtitle, { color: colors.textSecondary }]}>Auto-sync & restore available</Text>
                                    </View>
                                    <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textSecondary} />
                                </TouchableOpacity>
                            </View>

                            <TouchableOpacity
                                activeOpacity={0.8}
                                style={[
                                    styles.profileBackupBtn,
                                    {
                                        backgroundColor: isDark ? '#064e3b' : '#ecfdf5',
                                        borderColor: isDark ? '#059669' : '#a7f3d0',
                                    },
                                ]}
                                onPress={() => {
                                    setProfileModalVisible(false);
                                    navigateFromDrawer(APP_ROUTES.BACKUP_SETTINGS);
                                }}
                            >
                                <MaterialCommunityIcons name="cloud-sync-outline" size={18} color={colors.success} style={{ marginRight: 8 }} />
                                <Text style={[styles.profileBackupBtnText, { color: colors.success }]}>Backup & Restore Data ☁️</Text>
                                <MaterialCommunityIcons name="chevron-right" size={18} color={colors.success} style={{ marginLeft: 'auto' }} />
                            </TouchableOpacity>

                            <TouchableOpacity
                                activeOpacity={0.8}
                                style={[styles.switchAccountBtn, { backgroundColor: isDark ? '#6366f1' : colors.primary }]}
                                onPress={handleChangeGoogleAccount}
                                disabled={isSigningIn}
                            >
                                {isSigningIn ? (
                                    <ActivityIndicator size="small" color="#ffffff" />
                                ) : (
                                    <>
                                        <MaterialCommunityIcons name="account-switch" size={18} color="#ffffff" style={{ marginRight: 8 }} />
                                        <Text style={[styles.switchAccountBtnText, { color: '#ffffff' }]}>Change Google Account</Text>
                                    </>
                                )}
                            </TouchableOpacity>

                            <TouchableOpacity
                                activeOpacity={0.7}
                                style={[
                                    styles.signOutBtn,
                                    {
                                        backgroundColor: isDark ? '#450a0a' : '#fef2f2',
                                        borderColor: isDark ? '#7f1d1d' : '#fecaca',
                                    },
                                ]}
                                onPress={() => {
                                    Alert.alert(
                                        'Sign Out',
                                        'Are you sure you want to sign out? You will need to sign in again to access Split Groups.',
                                        [
                                            { text: 'Cancel', style: 'cancel' },
                                            {
                                                text: 'Sign Out',
                                                style: 'destructive',
                                                onPress: async () => {
                                                    setProfileModalVisible(false);
                                                    await signOut();
                                                },
                                            },
                                        ]
                                    );
                                }}
                            >
                                <MaterialCommunityIcons name="logout" size={18} color={isDark ? '#f87171' : colors.error} style={{ marginRight: 8 }} />
                                <Text style={[styles.signOutText, { color: isDark ? '#f87171' : colors.error }]}>Sign Out</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                activeOpacity={0.7}
                                style={[
                                    styles.closeModalBtn,
                                    {
                                        backgroundColor: isDark ? colors.surfaceElevated : colors.surfaceVariant,
                                        borderColor: colors.border,
                                    },
                                ]}
                                onPress={() => setProfileModalVisible(false)}
                            >
                                <Text style={[styles.closeModalBtnText, { color: colors.text }]}>Close</Text>
                            </TouchableOpacity>
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            {exportModalVisible && (
                <Suspense fallback={null}>
                    <LazyExportStatementModal visible={exportModalVisible} onClose={() => setExportModalVisible(false)} />
                </Suspense>
            )}

            <View style={[styles.drawerFooter, { borderTopColor: colors.divider }]}>
                <Text style={[styles.drawerFooterVersion, { color: colors.textSecondary }]}>
                    CleverCash v{Application.nativeApplicationVersion || '1.1.0'}
                </Text>
                <Text style={[styles.drawerFooterTagline, { color: colors.textMuted }]}>Crafted for smart money management</Text>
            </View>
        </DrawerContentScrollView>
    );
}

const styles = StyleSheet.create({
    drawerScrollContainer: { flexGrow: 1 },
    drawerHeader: {
        marginHorizontal: 14,
        marginTop: 6,
        marginBottom: 14,
        padding: 14,
        borderRadius: 18,
        borderWidth: 1,
        elevation: 1,
    },
    drawerLogoWrapper: {
        width: 50,
        height: 50,
        borderRadius: 15,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: '#e5e7eb',
        elevation: 2,
        marginBottom: 12,
    },
    drawerHeaderText: { marginBottom: 8 },
    drawerAppTitle: { fontSize: 20, fontWeight: '900', letterSpacing: -0.5 },
    drawerAppSubtitle: { fontSize: 12, fontWeight: '600', marginTop: 1 },
    securityBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        backgroundColor: '#ecfdf5',
        paddingHorizontal: 9,
        paddingVertical: 3,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: '#d1fae5',
        gap: 5,
    },
    securityBadgeText: { fontSize: 11, fontWeight: '700', color: '#15803d' },
    drawerSectionContainer: { marginHorizontal: 14, marginBottom: 14 },
    drawerSectionHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4, marginBottom: 6 },
    drawerSectionHeader: { fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
    drawerSectionCard: {
        borderRadius: 18,
    },
    drawerItemRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12 },
    drawerIconBox: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
    drawerItemTextContainer: { flex: 1, marginRight: 6 },
    drawerItemTitle: { fontSize: 14, fontWeight: '700', letterSpacing: -0.2 },
    drawerItemSubtitle: { fontSize: 11, marginTop: 1.5, letterSpacing: -0.1 },
    drawerItemInnerDivider: { height: 1, marginLeft: 62 },
    itemBadge: {
        backgroundColor: '#fef3c7',
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: '#fde68a',
    },
    itemBadgeText: { fontSize: 9, fontWeight: '900', color: '#b45309', letterSpacing: 0.5 },
    drawerFooter: {
        paddingHorizontal: 20,
        paddingTop: 16,
        marginTop: 'auto',
        borderTopWidth: 1,
        borderTopColor: '#f3f4f6',
        alignItems: 'center',
    },
    drawerFooterVersion: { fontSize: 12, fontWeight: '800', color: '#6b7280', letterSpacing: 0.5 },
    drawerFooterTagline: { fontSize: 11, color: '#9ca3af', marginTop: 2 },
    drawerProfileHeaderCard: {
        marginHorizontal: 14,
        marginTop: 6,
        marginBottom: 14,
        padding: 14,
        borderRadius: 18,
        borderWidth: 1,
        elevation: 1,
    },
    drawerAvatarImage: { width: 44, height: 44, borderRadius: 22 },
    drawerAvatarFallback: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
    drawerAvatarInitial: { fontSize: 18, fontWeight: '900', color: '#ffffff' },
    drawerProfileName: { fontSize: 15, fontWeight: '800' },
    drawerProfileEmail: { fontSize: 11, marginTop: 1 },
    drawerSignInBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 12,
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 12,
        borderWidth: 1,
    },
    drawerSignInBtnText: { fontSize: 13, fontWeight: '700' },
    modalOverlayContainer: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    profileModalContent: {
        width: '100%',
        maxWidth: 420,
        borderRadius: 22,
        padding: 20,
        elevation: 8,
        borderWidth: 1,
        maxHeight: '90%',
    },
    profileBackupBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 14,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 10,
    },
    profileBackupBtnText: { fontSize: 14, fontWeight: '800' },
    profileModalAvatar: { width: 72, height: 72, borderRadius: 36, marginBottom: 10 },
    profileModalAvatarFallback: {
        width: 72,
        height: 72,
        borderRadius: 36,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 10,
    },
    profileModalName: { fontSize: 18, fontWeight: '900', marginBottom: 2 },
    profileModalEmail: { fontSize: 13 },
    profileInfoBox: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 16 },
    profileInfoRow: { flexDirection: 'row', alignItems: 'center' },
    profileInfoTitle: { fontSize: 13, fontWeight: '700' },
    profileInfoSubtitle: { fontSize: 11, marginTop: 1 },
    infoDivider: { height: 1, marginVertical: 10 },
    signOutBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 10,
    },
    signOutText: { fontSize: 14, fontWeight: '800' },
    changeAccountPill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 12,
        borderWidth: 1,
        gap: 4,
    },
    changeAccountPillText: { fontSize: 11, fontWeight: '800' },
    switchAccountBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 12,
        marginBottom: 10,
    },
    switchAccountBtnText: { fontSize: 14, fontWeight: '800', color: '#ffffff' },
    closeModalBtn: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    closeModalBtnText: { fontSize: 14, fontWeight: '700' },
    drawerEnglishCard: {
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: 16,
        marginTop: 4,
        marginBottom: 12,
        padding: 12,
        borderRadius: 14,
        borderWidth: 1.5,
    },
    drawerEnglishTitle: { fontSize: 14, fontWeight: '800' },
    drawerEnglishSubtitle: { fontSize: 11, marginTop: 1 },
});
