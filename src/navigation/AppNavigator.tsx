import React, { useRef, useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet, Modal, Pressable, Alert, ActivityIndicator } from 'react-native';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { checkAppUpdate, openAppDownloadUrl, VersionInfo } from '../services/UpdateService';

// Screen Imports
import DashboardScreen from '../screens/DashboardScreen';
import AnalyticsScreen from '../screens/AnalyticsScreen';
import GroupsScreen from '../screens/GroupsScreen';
import AddTransactionScreen from '../screens/AddTransactionScreen';
import SettingsScreen from '../screens/SettingsScreen';
import AddAccountScreen from '../screens/AddAccountScreen';
import AddCategoryScreen from '../screens/AddCategoryScreen';
import AddScheduleScreen from '../screens/AddScheduleScreen';
import ManageSchedulesScreen from '../screens/ManageSchedulesScreen';
import ManageCategoriesScreen from '../screens/ManageCategoriesScreen';
import ManageAccountsScreen from '../screens/ManageAccountsScreen';
import AddTransferScreen from '../screens/AddTransferScreen';
import HelpScreen from '../screens/HelpScreen';
import ManageBudgetsScreen from '../screens/ManageBudgetsScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const Drawer = createDrawerNavigator();

// ─── 1. BOTTOM TABS (3 main screens) ─────────────────────────────
function BottomTabs() {
    const { colors } = useAppTheme();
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
                options={{ tabBarIcon: ({ color }) => <MaterialCommunityIcons name="home-variant-outline" size={26} color={color} /> }}
            />
            <Tab.Screen
                name="Analytics"
                component={AnalyticsScreen}
                options={{ tabBarIcon: ({ color }) => <MaterialCommunityIcons name="chart-pie" size={24} color={color} /> }}
            />
            <Tab.Screen
                name="Groups"
                component={GroupsScreen}
                options={{ 
                    tabBarLabel: 'CleverSplit',
                    tabBarIcon: ({ color }) => <MaterialCommunityIcons name="account-group-outline" size={26} color={color} />,
                }}
            />
        </Tab.Navigator>
    );
}

// ─── 2. CUSTOM DRAWER CONTENT ─────────────────────────────────────
const DrawerItemRow = React.memo(function DrawerItemRow({
    icon,
    iconColor,
    iconBg,
    title,
    subtitle,
    badge,
    onPress,
}: {
    icon: any;
    iconColor: string;
    iconBg: string;
    title: string;
    subtitle?: string;
    badge?: string;
    onPress: () => void;
}) {
    const { colors } = useAppTheme();
    return (
        <TouchableOpacity
            activeOpacity={0.7}
            onPress={onPress}
            style={styles.drawerItemRow}
        >
            <View style={[styles.drawerIconBox, { backgroundColor: iconBg }]}>
                <MaterialCommunityIcons name={icon} size={20} color={iconColor} />
            </View>
            <View style={styles.drawerItemTextContainer}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[styles.drawerItemTitle, { color: colors.text }]}>{title}</Text>
                    {badge && (
                        <View style={styles.itemBadge}>
                            <Text style={styles.itemBadgeText}>{badge}</Text>
                        </View>
                    )}
                </View>
                {subtitle && <Text style={[styles.drawerItemSubtitle, { color: colors.textSecondary }]}>{subtitle}</Text>}
            </View>
            <MaterialCommunityIcons name="chevron-right" size={18} color={colors.textMuted} />
        </TouchableOpacity>
    );
});

function CustomDrawerContent(props: any) {
    const { navigation } = props;
    const { colors, isDark } = useAppTheme();
    const insets = useSafeAreaInsets();
    const { user, signIn, signOut, switchAccount, isSigningIn } = useAuth();
    const [profileModalVisible, setProfileModalVisible] = useState(false);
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
        Alert.alert(
            'Change Google Account',
            `Currently signed in as ${user?.email || 'Google Account'}.\n\nWould you like to switch to a different Google account?`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Switch Account',
                    onPress: async () => {
                        setProfileModalVisible(false);
                        try {
                            const newProfile = await switchAccount();
                            if (newProfile) {
                                Alert.alert('Account Switched', `Signed in as ${newProfile.email}`);
                            }
                        } catch (e: any) {
                            Alert.alert('Sign In', e.message || 'Could not change Google account');
                        }
                    },
                },
            ]
        );
    };

    return (
        <DrawerContentScrollView 
            {...props} 
            contentContainerStyle={[styles.drawerScrollContainer, { backgroundColor: colors.drawerBg, paddingBottom: Math.max(insets.bottom, 16) + 20 }]}
            showsVerticalScrollIndicator={false}
        >
            {/* ── Top Header / Profile Card ── */}
            {user ? (
                <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => setProfileModalVisible(true)}
                    style={[styles.drawerProfileHeaderCard, { backgroundColor: isDark ? colors.surface : '#f8fafc', borderColor: colors.border }]}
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
                                <Text style={styles.drawerAvatarInitial}>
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
                                    backgroundColor: isDark ? colors.primaryLight : '#f0e6ff',
                                    borderColor: isDark ? colors.primary : '#d8b4fe',
                                },
                            ]}
                        >
                            <MaterialCommunityIcons name="account-switch-outline" size={13} color={colors.primary} />
                            <Text style={[styles.changeAccountPillText, { color: colors.primary }]}>Change Account</Text>
                        </TouchableOpacity>
                    </View>
                </TouchableOpacity>
            ) : (
                <View style={[styles.drawerHeader, { backgroundColor: colors.drawerBg }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <View style={[styles.drawerLogoWrapper, { backgroundColor: colors.surface, borderColor: colors.border, marginBottom: 0 }]}>
                            <Image
                                source={require('../assets/images/icon.png')}
                                style={styles.drawerLogoImage}
                                resizeMode="cover"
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

            <View style={[styles.drawerDivider, { backgroundColor: colors.divider }]} />

            {/* ── Section: Main Views ── */}
            <View style={styles.drawerSection}>
                <Text style={[styles.drawerSectionHeader, { color: colors.textMuted }]}>EXPLORE</Text>
                <DrawerItemRow
                    icon="home-variant-outline"
                    iconColor={colors.primary}
                    iconBg={isDark ? colors.primaryLight : '#f0e6ff'}
                    title="Dashboard"
                    subtitle="Overview & quick ledger"
                    onPress={() => navigation.navigate('MainTabs', { screen: 'Dashboard' })}
                />
                <DrawerItemRow
                    icon="chart-pie"
                    iconColor={isDark ? '#60a5fa' : '#2563eb'}
                    iconBg={isDark ? '#172554' : '#eff6ff'}
                    title="Analytics"
                    subtitle="Spending insights & charts"
                    onPress={() => navigation.navigate('MainTabs', { screen: 'Analytics' })}
                />
                <DrawerItemRow
                    icon="account-group-outline"
                    iconColor={isDark ? '#fbbf24' : '#d97706'}
                    iconBg={isDark ? '#451a03' : '#fef3c7'}
                    title="Split Groups"
                    subtitle="Shared expenses with friends"
                    onPress={() => navigation.navigate('MainTabs', { screen: 'Groups' })}
                />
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
                                <Text style={{ fontSize: 32, fontWeight: '900', color: '#fff' }}>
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
                        style={[styles.switchAccountBtn, { backgroundColor: colors.primary }]}
                        onPress={handleChangeGoogleAccount}
                        disabled={isSigningIn}
                    >
                        {isSigningIn ? (
                            <ActivityIndicator size="small" color="#ffffff" />
                        ) : (
                            <>
                                <MaterialCommunityIcons name="account-switch" size={18} color="#ffffff" style={{ marginRight: 8 }} />
                                <Text style={styles.switchAccountBtnText}>Change Google Account</Text>
                            </>
                        )}
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={[styles.signOutBtn, { backgroundColor: isDark ? '#450a0a' : '#fef2f2', borderColor: isDark ? '#7f1d1d' : '#fecaca' }]}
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
                        <MaterialCommunityIcons name="logout" size={18} color={colors.error} style={{ marginRight: 8 }} />
                        <Text style={[styles.signOutText, { color: colors.error }]}>Sign Out</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={[styles.closeModalBtn, { backgroundColor: colors.surfaceVariant, borderColor: colors.border }]}
                        onPress={() => setProfileModalVisible(false)}
                    >
                        <Text style={[styles.closeModalBtnText, { color: colors.text }]}>Close</Text>
                    </TouchableOpacity>
                </View>
            </Modal>

            <View style={[styles.drawerDivider, { backgroundColor: colors.divider }]} />

            {/* ── Section: Data Management ── */}
            <View style={styles.drawerSection}>
                <Text style={[styles.drawerSectionHeader, { color: colors.textMuted }]}>FINANCIAL DATA</Text>
                <DrawerItemRow
                    icon="bank-outline"
                    iconColor={isDark ? '#34d399' : '#059669'}
                    iconBg={isDark ? '#064e3b' : '#ecfdf5'}
                    title="Accounts"
                    subtitle="Bank, Cash, Credit & IOU"
                    onPress={() => navigation.navigate('ManageAccounts')}
                />
                <DrawerItemRow
                    icon="shape-outline"
                    iconColor={isDark ? '#c084fc' : '#7c3aed'}
                    iconBg={isDark ? '#3b0764' : '#f5f3ff'}
                    title="Categories"
                    subtitle="Icons, colors & mappings"
                    onPress={() => navigation.navigate('ManageCategories')}
                />
                <DrawerItemRow
                    icon="calendar-clock"
                    iconColor={isDark ? '#f87171' : '#dc2626'}
                    iconBg={isDark ? '#450a0a' : '#fef2f2'}
                    title="Scheduled Payments"
                    subtitle="Recurring bills & approvals"
                    onPress={() => navigation.navigate('ManageSchedules')}
                />
                <DrawerItemRow
                    icon="wallet-travel"
                    iconColor={isDark ? '#38bdf8' : '#0284c7'}
                    iconBg={isDark ? '#082f49' : '#e0f2fe'}
                    title="Category Budgets"
                    subtitle="Monthly, weekly & yearly limits"
                    onPress={() => navigation.navigate('ManageBudgets')}
                />
            </View>

            <View style={[styles.drawerDivider, { backgroundColor: colors.divider }]} />

            {/* ── Section: System & Settings ── */}
            <View style={styles.drawerSection}>
                <Text style={[styles.drawerSectionHeader, { color: colors.textMuted }]}>PREFERENCES & SUPPORT</Text>
                <DrawerItemRow
                    icon="shield-lock-outline"
                    iconColor={isDark ? '#9ca3af' : '#4b5563'}
                    iconBg={isDark ? '#262626' : '#f3f4f6'}
                    title="Security & Backups"
                    subtitle="App lock, Drive sync & CSV"
                    onPress={() => navigation.navigate('Settings')}
                />
                <DrawerItemRow
                    icon="help-circle-outline"
                    iconColor={isDark ? '#9ca3af' : '#6b7280'}
                    iconBg={isDark ? '#262626' : '#f9fafb'}
                    title="Help Center"
                    subtitle="Guides, FAQs & support"
                    onPress={() => navigation.navigate('Help')}
                />
            </View>

            <View style={[styles.drawerDivider, { backgroundColor: colors.divider }]} />

            {/* ── Section: App Updates ── */}
            <View style={styles.drawerSection}>
                <Text style={[styles.drawerSectionHeader, { color: colors.textMuted }]}>APP UPDATES</Text>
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
                            <MaterialCommunityIcons name="download" size={16} color="#ffffff" style={{ marginRight: 6 }} />
                            <Text style={styles.installUpdateBtnText}>Download & Install APK</Text>
                        </TouchableOpacity>
                    </View>
                ) : (
                    <DrawerItemRow
                        icon="cloud-download-outline"
                        iconColor={isDark ? '#60a5fa' : '#2563eb'}
                        iconBg={isDark ? '#172554' : '#eff6ff'}
                        title="Check for Updates"
                        subtitle={isCheckingUpdate ? 'Connecting to GitHub...' : `v${Application.nativeApplicationVersion || '1.1.0'} • Tap to check`}
                        badge={isCheckingUpdate ? 'Checking...' : undefined}
                        onPress={handleCheckForUpdates}
                    />
                )}
            </View>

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
    const { colors } = useAppTheme();
    return (
        <Drawer.Navigator
            drawerContent={(props) => <CustomDrawerContent {...props} />}
            screenOptions={({ navigation, route }) => {
                const routeName = getFocusedRouteNameFromRoute(route) ?? 'Dashboard';
                const screenTitle = routeName === 'Analytics' ? 'Analytics' : routeName === 'Groups' ? 'CleverSplit' : 'Dashboard';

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
                            <View style={{ width: 44, height: 44, borderRadius: 14, marginRight: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, elevation: 1 }}>
                                <Image source={require('../assets/images/icon.png')} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                            </View>
                            <View>
                                <Text style={{ fontSize: 11, color: colors.textMuted, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' }}>CleverCash</Text>
                                <Text style={{ fontSize: 24, color: colors.headerText, fontWeight: '900', letterSpacing: -0.5, marginTop: -2 }}>{screenTitle}</Text>
                            </View>
                        </View>
                    ),
                    headerTitle: () => null,
                    headerRight: () => (
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: 4 }}>
                            <IconButton icon="help-circle-outline" iconColor={colors.textSecondary} size={24} onPress={() => navigation.navigate('Help')} style={{ margin: 0 }} />
                        </View>
                    ),
                    drawerStyle: { width: '80%', backgroundColor: colors.drawerBg },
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
                    headerTitle: 'Security & Backups',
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
                    headerTitle: 'Your Accounts',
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
                    headerTitle: 'Categories',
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
                    headerTitle: 'Scheduled Payments',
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
                    headerTitle: 'Category Budgets',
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
                    headerTitle: 'Help Center',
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
    );
}

export const globalNavigationRef = createNavigationContainerRef<any>();

export function navigate(name: string, params?: any) {
    if (globalNavigationRef.isReady()) {
        globalNavigationRef.navigate(name, params);
    }
}

// ─── 4. ROOT STACK (modals + PostHog) ────────────────────────────
export default function AppNavigator() {
    const { colors, navTheme } = useAppTheme();
    const routeNameRef = useRef<string | undefined>(undefined);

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
            <Stack.Screen name="AddTransaction" component={AddTransactionScreen} options={{ title: 'Log Transaction', presentation: 'modal' }} />
            <Stack.Screen name="AddAccount" component={AddAccountScreen} options={{ title: 'New Account', presentation: 'modal' }} />
            <Stack.Screen name="AddCategory" component={AddCategoryScreen} options={{ title: 'New Category', presentation: 'modal' }} />
            <Stack.Screen name="AddSchedule" component={AddScheduleScreen} options={{ title: 'Schedule Payment', presentation: 'modal' }} />
            <Stack.Screen name="AddTransfer" component={AddTransferScreen} options={{ title: 'Transfer Funds' }} />
            <Stack.Screen name="ManageBudgets" component={ManageBudgetsScreen} options={{ title: 'Category Budgets' }} />
        </Stack.Navigator>
    );

    return (
        <NavigationContainer
            ref={globalNavigationRef}
            theme={navTheme}
            onReady={() => {
                routeNameRef.current = globalNavigationRef.current?.getCurrentRoute()?.name;
            }}
            onStateChange={() => {
                const previousScreen = routeNameRef.current;
                const currentScreen = globalNavigationRef.current?.getCurrentRoute()?.name;
                if (currentScreen && currentScreen !== previousScreen) {
                    posthog?.screen(currentScreen, { previous_screen: previousScreen ?? null });
                }
                routeNameRef.current = currentScreen;
            }}
        >
            {posthog ? (
                <PostHogProvider client={posthog} autocapture={{ captureScreens: false, captureTouches: true, propsToCapture: ['testID'] }}>
                    {navigator}
                </PostHogProvider>
            ) : navigator}
        </NavigationContainer>
    );
}

const styles = StyleSheet.create({
    drawerScrollContainer: {
        flexGrow: 1,
        backgroundColor: '#ffffff',
        paddingBottom: 24,
    },
    drawerHeader: {
        paddingHorizontal: 20,
        paddingTop: 16,
        paddingBottom: 16,
        backgroundColor: '#ffffff',
    },
    drawerLogoWrapper: {
        width: 54,
        height: 54,
        borderRadius: 16,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: '#e5e7eb',
        backgroundColor: '#ffffff',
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
        fontSize: 22,
        fontWeight: '900',
        color: '#111827',
        letterSpacing: -0.5,
    },
    drawerAppSubtitle: {
        fontSize: 12,
        color: '#6b7280',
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
    drawerDivider: {
        height: 1,
        backgroundColor: '#f3f4f6',
        marginHorizontal: 16,
        marginVertical: 6,
    },
    drawerSection: {
        paddingHorizontal: 10,
        paddingVertical: 2,
    },
    drawerSectionHeader: {
        fontSize: 10,
        fontWeight: '800',
        color: '#9ca3af',
        letterSpacing: 1.2,
        marginLeft: 10,
        marginBottom: 6,
        marginTop: 6,
    },
    drawerItemRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 9,
        paddingHorizontal: 10,
        borderRadius: 12,
        marginBottom: 2,
    },
    drawerIconBox: {
        width: 36,
        height: 36,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    drawerItemTextContainer: {
        flex: 1,
    },
    drawerItemTitle: {
        fontSize: 14,
        fontWeight: '700',
        color: '#1f2937',
    },
    drawerItemSubtitle: {
        fontSize: 11,
        color: '#9ca3af',
        marginTop: 1,
    },
    itemBadge: {
        backgroundColor: '#fef3c7',
        paddingHorizontal: 6,
        paddingVertical: 1,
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
        marginHorizontal: 12,
        marginTop: 12,
        marginBottom: 8,
        padding: 14,
        borderRadius: 16,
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
        marginHorizontal: 12,
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        marginBottom: 8,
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
});