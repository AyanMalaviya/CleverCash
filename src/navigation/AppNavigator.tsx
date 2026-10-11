// src/navigation/AppNavigator.tsx
import React, { useRef } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet } from 'react-native';
import { NavigationContainer, getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createDrawerNavigator, DrawerContentScrollView } from '@react-navigation/drawer';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { IconButton } from 'react-native-paper';
import { PostHogProvider } from 'posthog-react-native';
import { posthog } from '../config/posthog';
import { useAppTheme } from '../context/ThemeContext';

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

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const Drawer = createDrawerNavigator();

// ─── 1. BOTTOM TABS (3 main screens) ─────────────────────────────
function BottomTabs() {
    const { colors } = useAppTheme();
    return (
        <Tab.Navigator
            screenOptions={{
                headerShown: false,
                tabBarActiveTintColor: colors.tabBarActive,
                tabBarInactiveTintColor: colors.tabBarInactive,
                tabBarStyle: {
                    height: 60,
                    paddingBottom: 8,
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
                    tabBarIcon: ({ color }) => <MaterialCommunityIcons name="account-group-outline" size={26} color={color} />,
                    tabBarBadge: 'Soon',
                    tabBarBadgeStyle: {
                        fontSize: 9,
                        fontWeight: '800',
                        backgroundColor: '#f59e0b',
                        color: '#ffffff',
                    },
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

    return (
        <DrawerContentScrollView 
            {...props} 
            contentContainerStyle={[styles.drawerScrollContainer, { backgroundColor: colors.drawerBg }]}
            showsVerticalScrollIndicator={false}
        >
            {/* ── Brand Header with Official Logo ── */}
            <View style={[styles.drawerHeader, { backgroundColor: colors.drawerBg }]}>
                <View style={[styles.drawerLogoWrapper, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                    <Image
                        source={require('../assets/images/icon.png')}
                        style={styles.drawerLogoImage}
                        resizeMode="cover"
                    />
                </View>
                <View style={styles.drawerHeaderText}>
                    <Text style={[styles.drawerAppTitle, { color: colors.text }]}>CleverCash</Text>
                    <Text style={[styles.drawerAppSubtitle, { color: colors.textSecondary }]}>Smart Finance & Splits</Text>
                </View>
                <View style={[styles.securityBadge, { backgroundColor: isDark ? colors.successLight : '#ecfdf5', borderColor: isDark ? colors.success : '#d1fae5' }]}>
                    <MaterialCommunityIcons name="shield-check" size={13} color={colors.success} />
                    <Text style={[styles.securityBadgeText, { color: colors.success }]}>Offline-First & Private</Text>
                </View>
            </View>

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
                    badge="SOON"
                    onPress={() => navigation.navigate('MainTabs', { screen: 'Groups' })}
                />
            </View>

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

            {/* ── Polished Footer ── */}
            <View style={[styles.drawerFooter, { borderTopColor: colors.divider }]}>
                <Text style={[styles.drawerFooterVersion, { color: colors.textSecondary }]}>CleverCash v1.0.7</Text>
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
                const screenTitle = routeName === 'Analytics' ? 'Analytics' : routeName === 'Groups' ? 'Groups' : 'Dashboard';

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

// ─── 4. ROOT STACK (modals + PostHog) ────────────────────────────
export default function AppNavigator() {
    const { colors, navTheme } = useAppTheme();
    const navigationRef = useRef<any>(null);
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
        </Stack.Navigator>
    );

    return (
        <NavigationContainer
            ref={navigationRef}
            theme={navTheme}
            onReady={() => {
                routeNameRef.current = navigationRef.current?.getCurrentRoute()?.name;
            }}
            onStateChange={() => {
                const previousScreen = routeNameRef.current;
                const currentScreen = navigationRef.current?.getCurrentRoute()?.name;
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
});