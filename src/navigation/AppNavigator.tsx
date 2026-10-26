import React, { useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet, Modal, Pressable, Alert, ActivityIndicator, Platform, StatusBar } from 'react-native';
import { NavigationContainer, getFocusedRouteNameFromRoute, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createDrawerNavigator, DrawerContentScrollView } from '@react-navigation/drawer';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { IconButton } from 'react-native-paper';
import { PostHogProvider } from 'posthog-react-native';
import * as Application from 'expo-application';
import { posthog } from '../config/posthog';
import { useAppTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { checkAppUpdate, openAppDownloadUrl, VersionInfo } from '../services/UpdateService';
import AppIcon3D, { Icon3DName } from '../components/AppIcon3D';

// Screen Imports
import DashboardScreen from '../screens/DashboardScreen';
import AnalyticsScreen from '../screens/AnalyticsScreen';
import GroupsScreen from '../screens/GroupsScreen';
import AddTransactionScreen from '../screens/AddTransactionScreen';
import SettingsScreen from '../screens/SettingsScreen';
import SecuritySettingsScreen from '../screens/SecuritySettingsScreen';
import BackupSettingsScreen from '../screens/BackupSettingsScreen';
import AppearanceSettingsScreen from '../screens/AppearanceSettingsScreen';
import CurrencySettingsScreen from '../screens/CurrencySettingsScreen';
import NotificationSettingsScreen from '../screens/NotificationSettingsScreen';
import AddAccountScreen from '../screens/AddAccountScreen';
import AddCategoryScreen from '../screens/AddCategoryScreen';
import AddScheduleScreen from '../screens/AddScheduleScreen';
import ManageSchedulesScreen from '../screens/ManageSchedulesScreen';
import ManageCategoriesScreen from '../screens/ManageCategoriesScreen';
import ManageAccountsScreen from '../screens/ManageAccountsScreen';
import AddTransferScreen from '../screens/AddTransferScreen';
import HelpScreen from '../screens/HelpScreen';
import PrivacyTermsScreen from '../screens/PrivacyTermsScreen';
import ManageBudgetsScreen from '../screens/ManageBudgetsScreen';
import IouAccountsScreen from '../screens/IouAccountsScreen';
import PersonLedgerScreen from '../screens/PersonLedgerScreen';
import { ExportStatementModal } from '../components/ExportStatementModal';
import { CleverQueryModal } from '../components/CleverQueryModal';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const Drawer = createDrawerNavigator();

// ─── 1. BOTTOM TABS (3 main screens) ─────────────────────────────
function BottomTabs() {
    const { colors } = useAppTheme();
    const { t } = useLanguage();
    const insets = useSafeAreaInsets();
    const bottomPadding = Math.max(insets.bottom, 8);
    const tabHeight = 60 + insets.bottom;

    return (
        <Tab.Navigator
            screenOptions={{
                headerShown: false,
                tabBarHideOnKeyboard: true,
                tabBarActiveTintColor: colors.tabBarActive,
                tabBarInactiveTintColor: colors.tabBarInactive,
                tabBarStyle: {
                    height: tabHeight,
                    paddingBottom: bottomPadding,
                    paddingTop: 8,
                    elevation: 10,
                    borderTopWidth: StyleSheet.hairlineWidth,
                    borderTopColor: colors.tabBarBorder,
                    backgroundColor: colors.tabBarBg,
                },
                tabBarLabelStyle: { fontSize: 11, fontWeight: 'bold' },
            }}
        >
            <Tab.Screen
                name="Dashboard"
                component={DashboardScreen}
                options={{ tabBarLabel: t('tabs.dashboard'), tabBarIcon: ({ color }) => <MaterialCommunityIcons name="home-variant-outline" size={26} color={color} /> }}
            />
            <Tab.Screen
                name="Analytics"
                component={AnalyticsScreen}
                options={{ tabBarLabel: t('tabs.analytics'), tabBarIcon: ({ color }) => <MaterialCommunityIcons name="chart-pie" size={24} color={color} /> }}
            />
            <Tab.Screen
                name="Groups"
                component={GroupsScreen}
                options={{ 
                    tabBarLabel: t('tabs.cleverSplit'),
                    tabBarIcon: ({ color }) => <MaterialCommunityIcons name="account-group-outline" size={26} color={color} />,
                }}
            />
        </Tab.Navigator>
    );
}

// ─── 2. CUSTOM DRAWER CONTENT ─────────────────────────────────────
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
            <TouchableOpacity
                activeOpacity={0.7}
                onPress={onPress}
                style={styles.drawerItemRow}
            >
                <View style={styles.drawerIconBox}>
                    <AppIcon3D name={icon3d} size={36} shape="squircle" />
                </View>
                <View style={styles.drawerItemTextContainer}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={[styles.drawerItemTitle, { color: colors.text }]} numberOfLines={1}>{title}</Text>
                        {badge && (
                            <View style={[styles.itemBadge, badgeBg ? { backgroundColor: badgeBg, borderColor: 'transparent' } : null]}>
                                <Text style={[styles.itemBadgeText, badgeColor ? { color: badgeColor } : null]}>{badge}</Text>
                            </View>
                        )}
                    </View>
                    {subtitle && <Text style={[styles.drawerItemSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>{subtitle}</Text>}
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

function CustomDrawerContent(props: any) {
    const { navigation } = props;
    const { colors, isDark } = useAppTheme();
    const { t, currentLanguage, setLanguage } = useLanguage();
    const insets = useSafeAreaInsets();
    const { user, signIn, signOut, switchAccount, isSigningIn } = useAuth();
    const [profileModalVisible, setProfileModalVisible] = useState(false);
    const [exportModalVisible, setExportModalVisible] = useState(false);
    const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
    const [availableUpdate, setAvailableUpdate] = useState<VersionInfo | null>(null);

    const handleCheckForUpdates = async () => {
        setIsCheckingUpdate(true);
        try {
            const res = await checkAppUpdate(true);
            if (res.updateAvailable && res.info) {
                setAvailableUpdate(res.info);
            }
        } finally {
            setIsCheckingUpdate(false);
        }
    };

    const handleChangeGoogleAccount = () => {
        setProfileModalVisible(false);
        // Small delay to let Android native modal window dismiss cleanly before launching Google Play Services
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
            {/* ── Top Header / Profile Card ── */}
            {user ? (
                <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => setProfileModalVisible(true)}
                    style={[styles.drawerProfileHeaderCard, { backgroundColor: isDark ? colors.surface : '#ffffff', borderColor: isDark ? colors.border : '#e2e8f0' }]}
                >
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        {user.photoURL ? (
                            <Image
                                source={{ uri: user.photoURL }}
                                style={styles.drawerAvatarImage}
                                resizeMode="cover"
                            />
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
                        <View style={[styles.securityBadge, { backgroundColor: isDark ? colors.successLight : '#ecfdf5', borderColor: isDark ? colors.success : '#d1fae5' }]}>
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
                <View style={[styles.drawerHeader, { backgroundColor: isDark ? colors.surface : '#ffffff', borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <View style={[styles.drawerLogoWrapper, { backgroundColor: colors.logoBg, borderColor: colors.logoBorder, marginBottom: 0, justifyContent: 'center', alignItems: 'center' }]}>
                            <Image
                                source={require('../assets/images/logo-navbar.png')}
                                style={{ width: '92%', height: '92%' }}
                                resizeMode="contain"
                            />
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
                                await signIn();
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

            {/* ── Change to English Banner (only if current language is not English) ── */}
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
                        }
                    ]}
                >
                    <Text style={{ fontSize: 22, marginRight: 10 }}>🇬🇧</Text>
                    <View style={{ flex: 1 }}>
                        <Text style={[styles.drawerEnglishTitle, { color: isDark ? '#c7d2fe' : '#1d4ed8' }]}>
                            Change to English
                        </Text>
                        <Text style={[styles.drawerEnglishSubtitle, { color: colors.textSecondary }]}>
                            Tap to switch app language back to English
                        </Text>
                    </View>
                    <MaterialCommunityIcons name="arrow-right-circle" size={20} color={isDark ? '#a5b4fc' : '#2563eb'} />
                </TouchableOpacity>
            )}

            {/* ── Section 1: Main Views ── */}
            <View style={styles.drawerSectionContainer}>
                <View style={styles.drawerSectionHeaderRow}>
                    <MaterialCommunityIcons name="compass-outline" size={13} color={colors.textSecondary} />
                    <Text style={[styles.drawerSectionHeader, { color: colors.textSecondary }]}>{t('drawer.explore')}</Text>
                </View>
                <View style={[styles.drawerSectionCard, { backgroundColor: isDark ? colors.surface : '#ffffff', borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                    <DrawerItemRow
                        icon3d="dashboard"
                        title={t('drawer.dashboard')}
                        subtitle={t('drawer.dashboardSub')}
                        onPress={() => navigation.navigate('MainTabs', { screen: 'Dashboard' })}
                    />
                    <DrawerItemRow
                        icon3d="analytics"
                        title={t('drawer.analytics')}
                        subtitle={t('drawer.analyticsSub')}
                        onPress={() => navigation.navigate('MainTabs', { screen: 'Analytics' })}
                    />
                    <DrawerItemRow
                        icon3d="groups"
                        title={t('drawer.splitGroups')}
                        subtitle={t('drawer.splitGroupsSub')}
                        badge="SYNC"
                        badgeBg={isDark ? colors.primaryLight : '#f0e6ff'}
                        badgeColor={colors.primary}
                        showDivider={true}
                        onPress={() => navigation.navigate('MainTabs', { screen: 'Groups' })}
                    />
                    <DrawerItemRow
                        icon3d="sparkles"
                        title="Ask CleverCash"
                        subtitle="Offline AI financial intelligence"
                        badge="AI OFFLINE"
                        badgeBg={isDark ? '#2e1065' : '#ede9fe'}
                        badgeColor="#8b5cf6"
                        showDivider={false}
                        onPress={() => {
                            navigation.closeDrawer();
                            props.onOpenCleverQuery?.();
                        }}
                    />
                </View>
            </View>

            {/* ── Section 2: Financial Data ── */}
            <View style={styles.drawerSectionContainer}>
                <View style={styles.drawerSectionHeaderRow}>
                    <MaterialCommunityIcons name="wallet-outline" size={13} color={colors.textSecondary} />
                    <Text style={[styles.drawerSectionHeader, { color: colors.textSecondary }]}>{t('drawer.financialData')}</Text>
                </View>
                <View style={[styles.drawerSectionCard, { backgroundColor: isDark ? colors.surface : '#ffffff', borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                    <DrawerItemRow
                        icon3d="bank"
                        title={t('drawer.accounts')}
                        subtitle={t('drawer.accountsSub')}
                        onPress={() => navigation.navigate('ManageAccounts')}
                    />
                    <DrawerItemRow
                        icon3d="categories"
                        title={t('drawer.categories')}
                        subtitle={t('drawer.categoriesSub')}
                        onPress={() => navigation.navigate('ManageCategories')}
                    />
                    <DrawerItemRow
                        icon3d="schedules"
                        title={t('drawer.scheduledPayments')}
                        subtitle={t('drawer.scheduledPaymentsSub')}
                        onPress={() => navigation.navigate('ManageSchedules')}
                    />
                    <DrawerItemRow
                        icon3d="budget"
                        title={t('drawer.categoryBudgets')}
                        subtitle={t('drawer.categoryBudgetsSub')}
                        onPress={() => navigation.navigate('ManageBudgets')}
                    />
                    <DrawerItemRow
                        icon3d="iou"
                        title="IOU & Peer Debts"
                        subtitle="Lend & borrow ledger"
                        onPress={() => navigation.navigate('IouAccounts')}
                    />
                    <DrawerItemRow
                        icon3d="transfer"
                        title="Export Statements"
                        subtitle="PDF & Excel reports"
                        showDivider={false}
                        onPress={() => {
                            navigation.closeDrawer();
                            setExportModalVisible(true);
                        }}
                    />
                </View>
            </View>

            {/* ── Section 3: System & Settings ── */}
            <View style={styles.drawerSectionContainer}>
                <View style={styles.drawerSectionHeaderRow}>
                    <MaterialCommunityIcons name="cog-outline" size={13} color={colors.textSecondary} />
                    <Text style={[styles.drawerSectionHeader, { color: colors.textSecondary }]}>{t('drawer.preferencesSupport')}</Text>
                </View>
                <View style={[styles.drawerSectionCard, { backgroundColor: isDark ? colors.surface : '#ffffff', borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                    <DrawerItemRow
                        icon3d="settings"
                        title={t('drawer.settings')}
                        subtitle={t('drawer.settingsSub')}
                        onPress={() => navigation.navigate('Settings')}
                    />
                    <DrawerItemRow
                        icon3d="security"
                        title={t('drawer.securityPrivacy')}
                        subtitle={t('drawer.securityPrivacySub')}
                        onPress={() => navigation.navigate('SecuritySettings')}
                    />
                    <DrawerItemRow
                        icon3d="backup"
                        title={t('drawer.backupSync')}
                        subtitle={t('drawer.backupSyncSub')}
                        onPress={() => navigation.navigate('BackupSettings')}
                    />
                    <DrawerItemRow
                        icon3d="help"
                        title={t('drawer.helpCenter')}
                        subtitle={t('drawer.helpCenterSub')}
                        showDivider={false}
                        onPress={() => navigation.navigate('Help')}
                    />
                </View>
            </View>

            {/* ── Section 4: App Updates ── */}
            <View style={styles.drawerSectionContainer}>
                <View style={styles.drawerSectionHeaderRow}>
                    <MaterialCommunityIcons name="cellphone-arrow-down" size={13} color={colors.textSecondary} />
                    <Text style={[styles.drawerSectionHeader, { color: colors.textSecondary }]}>{t('drawer.appUpdates')}</Text>
                </View>
                <View style={[styles.drawerSectionCard, { backgroundColor: isDark ? colors.surface : '#ffffff', borderColor: isDark ? colors.border : '#e2e8f0' }]}>
                    {availableUpdate ? (
                        <View style={[styles.updateAvailableBanner, { backgroundColor: isDark ? '#1e293b' : '#eff6ff', borderColor: colors.primary }]}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                                <MaterialCommunityIcons name="rocket-launch" size={18} color={colors.primary} style={{ marginRight: 6 }} />
                                <Text style={[styles.updateBannerTitle, { color: colors.text }]}>
                                    Version {availableUpdate.latestVersion} Ready!
                                </Text>
                            </View>
                            <Text style={[styles.updateBannerNotes, { color: colors.textSecondary }]} numberOfLines={3}>
                                {availableUpdate.releaseNotes}
                            </Text>
                            <TouchableOpacity
                                activeOpacity={0.8}
                                style={[styles.installUpdateBtn, { backgroundColor: colors.primary }]}
                                onPress={() => openAppDownloadUrl(availableUpdate.downloadUrl)}
                            >
                                <MaterialCommunityIcons name="download" size={16} color={colors.onPrimary} style={{ marginRight: 6 }} />
                                <Text style={[styles.installUpdateBtnText, { color: colors.onPrimary }]}>Download & Install APK</Text>
                            </TouchableOpacity>
                        </View>
                    ) : (
                        <DrawerItemRow
                            icon3d="update"
                            title={t('drawer.checkForUpdates')}
                            subtitle={isCheckingUpdate ? 'Connecting to GitHub...' : `v${Application.nativeApplicationVersion || '1.1.0'} • Tap to check`}
                            badge={isCheckingUpdate ? 'Checking...' : undefined}
                            showDivider={false}
                            onPress={handleCheckForUpdates}
                        />
                    )}
                </View>
            </View>

            {/* Profile Modal */}
            <Modal visible={profileModalVisible} transparent animationType="fade" onRequestClose={() => setProfileModalVisible(false)}>
                <Pressable style={styles.modalBackdrop} onPress={() => setProfileModalVisible(false)} />
                <View style={[styles.profileModalContent, { backgroundColor: colors.surface, borderColor: colors.border }]}>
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
                        <View style={styles.profileInfoRow}>
                            <MaterialCommunityIcons name="google-drive" size={20} color="#0f9d58" style={{ marginRight: 10 }} />
                            <View style={{ flex: 1 }}>
                                <Text style={[styles.profileInfoTitle, { color: colors.text }]}>Google Drive Backups</Text>
                                <Text style={[styles.profileInfoSubtitle, { color: colors.textSecondary }]}>Auto-sync & restore available</Text>
                            </View>
                            <MaterialCommunityIcons name="check-circle" size={18} color={colors.success} />
                        </View>
                    </View>

                    <TouchableOpacity
                        activeOpacity={0.8}
                        style={[
                            styles.switchAccountBtn,
                            {
                                backgroundColor: isDark ? '#6366f1' : colors.primary,
                            }
                        ]}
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
                            }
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
                            }
                        ]}
                        onPress={() => setProfileModalVisible(false)}
                    >
                        <Text style={[styles.closeModalBtnText, { color: colors.text }]}>Close</Text>
                    </TouchableOpacity>
                </View>
            </Modal>

            {/* Export Statement Modal */}
            <ExportStatementModal
                visible={exportModalVisible}
                onClose={() => setExportModalVisible(false)}
            />

            {/* ── Polished Footer ── */}
            <View style={[styles.drawerFooter, { borderTopColor: colors.divider }]}>
                <Text style={[styles.drawerFooterVersion, { color: colors.textSecondary }]}>
                    CleverCash v{Application.nativeApplicationVersion || '1.1.0'}
                </Text>
                <Text style={[styles.drawerFooterTagline, { color: colors.textMuted }]}>Crafted for smart money management</Text>
            </View>
        </DrawerContentScrollView>
    );
}

// ─── 3. DRAWER NAVIGATOR ─────────────────────────────────────────
function DrawerNavigator() {
    const { colors, isDark, themeMode } = useAppTheme();
    const [cleverQueryVisible, setCleverQueryVisible] = useState(false);
    const { t, currentLanguage, setLanguage } = useLanguage();
    return (
        <>
            <Drawer.Navigator
            drawerContent={(props) => <CustomDrawerContent {...props} onOpenCleverQuery={() => setCleverQueryVisible(true)} />}
            screenOptions={({ navigation, route }) => {
                const routeName = getFocusedRouteNameFromRoute(route) ?? 'Dashboard';
                const screenTitle = routeName === 'Analytics' ? t('tabs.analytics') : routeName === 'Groups' ? t('tabs.cleverSplit') : t('tabs.dashboard');

                return {
                    headerStyle: { backgroundColor: colors.headerBg },
                    headerShadowVisible: false,
                    headerTintColor: colors.headerText,
                    // Branded left: hamburger + logo + title
                    headerLeft: () => (
                        <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingLeft: 16 }}>
                            <TouchableOpacity onPress={() => navigation.toggleDrawer()} style={{ marginRight: 12 }}>
                                <MaterialCommunityIcons name="menu" size={28} color={colors.headerText} />
                            </TouchableOpacity>
                            <View style={{ width: 44, height: 44, borderRadius: 14, marginRight: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.logoBorder, backgroundColor: colors.logoBg, elevation: themeMode === 'MIDNIGHT' ? 0 : 2, shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: themeMode === 'MIDNIGHT' ? 0 : 0.15, shadowRadius: 3, justifyContent: 'center', alignItems: 'center' }}>
                                <Image source={require('../assets/images/logo-navbar.png')} style={{ width: '92%', height: '92%' }} resizeMode="contain" />
                            </View>
                            <View>
                                <Text style={{ fontSize: 11, color: colors.textMuted, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' }}>CleverCash</Text>
                                <Text style={{ fontSize: 24, color: colors.headerText, fontWeight: '900', letterSpacing: -0.5, marginTop: -2 }}>{screenTitle}</Text>
                            </View>
                        </View>
                    ),
                    headerTitle: () => null,
                    headerRight: () => (
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: 4, gap: 4 }}>
                            <TouchableOpacity
                                activeOpacity={0.75}
                                onPress={() => setCleverQueryVisible(true)}
                                style={[
                                    styles.headerAiQueryBtn,
                                    {
                                        backgroundColor: isDark ? '#2e1065' : '#ede9fe',
                                        borderColor: isDark ? '#6b21a8' : '#c4b5fd',
                                    }
                                ]}
                            >
                                <MaterialCommunityIcons name="auto-fix" size={14} color="#8b5cf6" />
                                <Text style={[styles.headerAiQueryBtnText, { color: isDark ? '#c4b5fd' : '#6d28d9' }]}>
                                    Ask AI
                                </Text>
                            </TouchableOpacity>
                            {currentLanguage !== 'en' && (
                                <TouchableOpacity
                                    activeOpacity={0.7}
                                    onPress={async () => {
                                        await setLanguage('en');
                                    }}
                                    style={[
                                        styles.headerEnglishBtn,
                                        {
                                            backgroundColor: isDark ? '#1e1b4b' : '#eff6ff',
                                            borderColor: isDark ? '#4338ca' : '#bfdbfe',
                                        }
                                    ]}
                                >
                                    <Text style={{ fontSize: 13, marginRight: 4 }}>🇬🇧</Text>
                                    <Text style={[styles.headerEnglishBtnText, { color: isDark ? '#c7d2fe' : '#1d4ed8' }]}>
                                        English
                                    </Text>
                                </TouchableOpacity>
                            )}
                            <IconButton icon="help-circle-outline" iconColor={colors.textSecondary} size={24} onPress={() => navigation.navigate('Help')} style={{ margin: 0 }} />
                        </View>
                    ),
                    drawerStyle: { width: '80%', backgroundColor: isDark ? '#121212' : '#f8fafc' },
                };
            }}
        >
            {/* Main tabs screen — no separate header needed */}
            <Drawer.Screen name="MainTabs" component={BottomTabs} />

            {/* Management screens accessible via drawer */}
            <Drawer.Screen
                name="Settings"
                component={SettingsScreen}
                options={({ navigation }) => ({
                    headerTitle: t('settings.title'),
                    headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.headerText },
                    headerLeft: () => (
                        <TouchableOpacity style={{ paddingHorizontal: 16 }} onPress={() => navigation.goBack()}>
                            <MaterialCommunityIcons name="arrow-left" size={26} color={colors.headerText} />
                        </TouchableOpacity>
                    ),
                    headerRight: () => null,
                })}
            />
            <Drawer.Screen
                name="ManageAccounts"
                component={ManageAccountsScreen}
                options={({ navigation }) => ({
                    headerTitle: t('manageAccounts.title'),
                    headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.headerText },
                    headerLeft: () => (
                        <TouchableOpacity style={{ paddingHorizontal: 16 }} onPress={() => navigation.goBack()}>
                            <MaterialCommunityIcons name="arrow-left" size={26} color={colors.headerText} />
                        </TouchableOpacity>
                    ),
                    headerRight: () => null,
                })}
            />
            <Drawer.Screen
                name="ManageCategories"
                component={ManageCategoriesScreen}
                options={({ navigation }) => ({
                    headerTitle: t('manageCategories.title'),
                    headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.headerText },
                    headerLeft: () => (
                        <TouchableOpacity style={{ paddingHorizontal: 16 }} onPress={() => navigation.goBack()}>
                            <MaterialCommunityIcons name="arrow-left" size={26} color={colors.headerText} />
                        </TouchableOpacity>
                    ),
                    headerRight: () => null,
                })}
            />
            <Drawer.Screen
                name="ManageSchedules"
                component={ManageSchedulesScreen}
                options={({ navigation }) => ({
                    headerTitle: t('schedules.title'),
                    headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.headerText },
                    headerLeft: () => (
                        <TouchableOpacity style={{ paddingHorizontal: 16 }} onPress={() => navigation.goBack()}>
                            <MaterialCommunityIcons name="arrow-left" size={26} color={colors.headerText} />
                        </TouchableOpacity>
                    ),
                    headerRight: () => null,
                })}
            />
            <Drawer.Screen
                name="ManageBudgets"
                component={ManageBudgetsScreen}
                options={({ navigation }) => ({
                    headerTitle: t('manageBudgets.title'),
                    headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.headerText },
                    headerLeft: () => (
                        <TouchableOpacity style={{ paddingHorizontal: 16 }} onPress={() => navigation.goBack()}>
                            <MaterialCommunityIcons name="arrow-left" size={26} color={colors.headerText} />
                        </TouchableOpacity>
                    ),
                    headerRight: () => null,
                })}
            />
            <Drawer.Screen
                name="Help"
                component={HelpScreen}
                options={({ navigation }) => ({
                    headerTitle: t('help.title'),
                    headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.headerText },
                    headerLeft: () => (
                        <TouchableOpacity style={{ paddingHorizontal: 16 }} onPress={() => navigation.goBack()}>
                            <MaterialCommunityIcons name="arrow-left" size={26} color={colors.headerText} />
                        </TouchableOpacity>
                    ),
                    headerRight: () => null,
                })}
            />
        </Drawer.Navigator>
            <CleverQueryModal
                visible={cleverQueryVisible}
                onClose={() => setCleverQueryVisible(false)}
            />
        </>
    );
}

export const globalNavigationRef = createNavigationContainerRef<any>();

let pendingNavigation: { name: string; params?: any } | null = null;

export function navigate(name: string, params?: any) {
    if (globalNavigationRef.isReady()) {
        globalNavigationRef.navigate(name, params);
    } else {
        pendingNavigation = { name, params };
    }
}

// ─── 4. ROOT STACK (modals + PostHog) ────────────────────────────
export default function AppNavigator() {
    const { colors, navTheme } = useAppTheme();
    const { t } = useLanguage();

    const navigator = (
        <Stack.Navigator
            screenOptions={{
                headerStyle: { backgroundColor: colors.surface },
                headerShadowVisible: false,
                headerTintColor: colors.text,
                headerTitleStyle: { fontWeight: '800', fontSize: 18, color: colors.text },
                animation: 'slide_from_right',
            }}
        >
            {/* Drawer (which contains tabs) is the root */}
            <Stack.Screen name="Root" component={DrawerNavigator} options={{ headerShown: false }} />

            {/* Modal overlays */}
            <Stack.Screen name="AddTransaction" component={AddTransactionScreen} options={{ title: t('addTransaction.title'), presentation: 'modal' }} />
            <Stack.Screen name="AddAccount" component={AddAccountScreen} options={{ title: t('manageAccounts.addAccount'), presentation: 'modal' }} />
            <Stack.Screen name="AddCategory" component={AddCategoryScreen} options={{ title: t('manageCategories.addCategory'), presentation: 'modal' }} />
            <Stack.Screen name="AddSchedule" component={AddScheduleScreen} options={{ title: t('schedules.addSchedule'), presentation: 'modal' }} />
            <Stack.Screen name="AddTransfer" component={AddTransferScreen} options={{ title: t('transfer.title') }} />
            <Stack.Screen name="ManageBudgets" component={ManageBudgetsScreen} options={{ title: t('manageBudgets.title') }} />
            <Stack.Screen name="IouAccounts" component={IouAccountsScreen} options={{ headerShown: false }} />
            <Stack.Screen name="PersonLedger" component={PersonLedgerScreen} options={{ headerShown: false }} />

            {/* Modular Settings screens */}
            <Stack.Screen name="AppearanceSettings" component={AppearanceSettingsScreen} options={{ title: t('appearance.title') }} />
            <Stack.Screen name="CurrencySettings" component={CurrencySettingsScreen} options={{ title: t('currency.title') }} />
            <Stack.Screen name="SecuritySettings" component={SecuritySettingsScreen} options={{ title: t('security.title') }} />
            <Stack.Screen name="BackupSettings" component={BackupSettingsScreen} options={{ title: t('backup.title') }} />
            <Stack.Screen name="NotificationSettings" component={NotificationSettingsScreen} options={{ title: t('notifications.title') }} />
            <Stack.Screen name="PrivacyTerms" component={PrivacyTermsScreen} options={{ title: t('settings.privacyTerms') }} />
        </Stack.Navigator>
    );

    return (
        <NavigationContainer
            ref={globalNavigationRef}
            theme={navTheme}
            onReady={() => {
                if (pendingNavigation) {
                    globalNavigationRef.navigate(pendingNavigation.name, pendingNavigation.params);
                    pendingNavigation = null;
                }
            }}
        >
            {posthog ? (
                <PostHogProvider client={posthog} autocapture={{ captureScreens: false, captureTouches: false }}>
                    {navigator}
                </PostHogProvider>
            ) : navigator}
        </NavigationContainer>
    );
}

const styles = StyleSheet.create({
    drawerScrollContainer: {
        flexGrow: 1,
    },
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
    drawerLogoImage: {
        width: '100%',
        height: '100%',
    },
    drawerHeaderText: {
        marginBottom: 8,
    },
    drawerAppTitle: {
        fontSize: 20,
        fontWeight: '900',
        letterSpacing: -0.5,
    },
    drawerAppSubtitle: {
        fontSize: 12,
        fontWeight: '600',
        marginTop: 1,
    },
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
    securityBadgeText: {
        fontSize: 11,
        fontWeight: '700',
        color: '#15803d',
    },
    drawerSectionContainer: {
        marginHorizontal: 14,
        marginBottom: 14,
    },
    drawerSectionHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 4,
        marginBottom: 6,
    },
    drawerSectionHeader: {
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 1.1,
    },
    drawerSectionCard: {
        borderRadius: 18,
        borderWidth: 1,
        overflow: 'hidden',
        elevation: 1,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.04,
        shadowRadius: 3,
    },
    drawerItemRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
        paddingHorizontal: 12,
    },
    drawerIconBox: {
        width: 38,
        height: 38,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    drawerItemTextContainer: {
        flex: 1,
        marginRight: 6,
    },
    drawerItemTitle: {
        fontSize: 14,
        fontWeight: '700',
        letterSpacing: -0.2,
    },
    drawerItemSubtitle: {
        fontSize: 11,
        marginTop: 1.5,
        letterSpacing: -0.1,
    },
    drawerItemInnerDivider: {
        height: 1,
        marginLeft: 62,
    },
    itemBadge: {
        backgroundColor: '#fef3c7',
        paddingHorizontal: 6,
        paddingVertical: 1.5,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: '#fde68a',
    },
    itemBadgeText: {
        fontSize: 9,
        fontWeight: '900',
        color: '#b45309',
        letterSpacing: 0.5,
    },
    drawerFooter: {
        paddingHorizontal: 20,
        paddingTop: 16,
        marginTop: 'auto',
        borderTopWidth: 1,
        borderTopColor: '#f3f4f6',
        alignItems: 'center',
    },
    drawerFooterVersion: {
        fontSize: 12,
        fontWeight: '800',
        color: '#6b7280',
        letterSpacing: 0.5,
    },
    drawerFooterTagline: {
        fontSize: 11,
        color: '#9ca3af',
        marginTop: 2,
    },

    // Profile header
    drawerProfileHeaderCard: {
        marginHorizontal: 14,
        marginTop: 6,
        marginBottom: 14,
        padding: 14,
        borderRadius: 18,
        borderWidth: 1,
        elevation: 1,
    },
    drawerAvatarImage: {
        width: 44,
        height: 44,
        borderRadius: 22,
    },
    drawerAvatarFallback: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
    },
    drawerAvatarInitial: {
        fontSize: 18,
        fontWeight: '900',
        color: '#ffffff',
    },
    drawerProfileName: {
        fontSize: 15,
        fontWeight: '800',
    },
    drawerProfileEmail: {
        fontSize: 11,
        marginTop: 1,
    },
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
    drawerSignInBtnText: {
        fontSize: 13,
        fontWeight: '700',
    },

    // Profile Modal
    modalBackdrop: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0,0,0,0.6)',
    },
    profileModalContent: {
        margin: 24,
        marginTop: 'auto',
        marginBottom: 'auto',
        borderRadius: 20,
        padding: 24,
        elevation: 6,
        borderWidth: 1,
    },
    profileModalAvatar: {
        width: 72,
        height: 72,
        borderRadius: 36,
        marginBottom: 10,
    },
    profileModalAvatarFallback: {
        width: 72,
        height: 72,
        borderRadius: 36,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 10,
    },
    profileModalName: {
        fontSize: 18,
        fontWeight: '900',
        marginBottom: 2,
    },
    profileModalEmail: {
        fontSize: 13,
    },
    profileInfoBox: {
        borderRadius: 14,
        borderWidth: 1,
        padding: 14,
        marginBottom: 16,
    },
    profileInfoRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    profileInfoTitle: {
        fontSize: 13,
        fontWeight: '700',
    },
    profileInfoSubtitle: {
        fontSize: 11,
        marginTop: 1,
    },
    infoDivider: {
        height: 1,
        marginVertical: 10,
    },
    signOutBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1,
        marginBottom: 10,
    },
    signOutText: {
        fontSize: 14,
        fontWeight: '800',
    },
    changeAccountPill: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 12,
        borderWidth: 1,
        gap: 4,
    },
    changeAccountPillText: {
        fontSize: 11,
        fontWeight: '800',
    },
    switchAccountBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 12,
        marginBottom: 10,
    },
    switchAccountBtnText: {
        fontSize: 14,
        fontWeight: '800',
        color: '#ffffff',
    },
    closeModalBtn: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    closeModalBtnText: {
        fontSize: 14,
        fontWeight: '700',
    },
    updateAvailableBanner: {
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        margin: 6,
    },
    updateBannerTitle: {
        fontSize: 13,
        fontWeight: '800',
    },
    updateBannerNotes: {
        fontSize: 11,
        lineHeight: 16,
        marginBottom: 8,
    },
    installUpdateBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 9,
        paddingHorizontal: 12,
        borderRadius: 10,
    },
    installUpdateBtnText: {
        color: '#ffffff',
        fontSize: 12,
        fontWeight: '800',
    },
    headerAiQueryBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 10,
        borderWidth: 1,
        marginRight: 2,
        gap: 4,
    },
    headerAiQueryBtnText: {
        fontSize: 12,
        fontWeight: '800',
    },
    headerEnglishBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 10,
        borderWidth: 1,
        marginRight: 2,
    },
    headerEnglishBtnText: {
        fontSize: 12,
        fontWeight: '700',
    },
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
    drawerEnglishTitle: {
        fontSize: 14,
        fontWeight: '800',
    },
    drawerEnglishSubtitle: {
        fontSize: 11,
        marginTop: 1,
    },
});