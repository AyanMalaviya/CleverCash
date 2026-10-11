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
    return (
        <Tab.Navigator
            screenOptions={{
                headerShown: false,
                tabBarActiveTintColor: '#6200ee',
                tabBarInactiveTintColor: '#888',
                tabBarStyle: {
                    height: 60,
                    paddingBottom: 8,
                    paddingTop: 8,
                    elevation: 10,
                    borderTopWidth: 0,
                    backgroundColor: '#ffffff',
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
                options={{ tabBarIcon: ({ color }) => <MaterialCommunityIcons name="account-group-outline" size={26} color={color} /> }}
            />
        </Tab.Navigator>
    );
}

// ─── 2. CUSTOM DRAWER CONTENT ─────────────────────────────────────
function DrawerItemRow({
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
                    <Text style={styles.drawerItemTitle}>{title}</Text>
                    {badge && (
                        <View style={styles.itemBadge}>
                            <Text style={styles.itemBadgeText}>{badge}</Text>
                        </View>
                    )}
                </View>
                {subtitle && <Text style={styles.drawerItemSubtitle}>{subtitle}</Text>}
            </View>
            <MaterialCommunityIcons name="chevron-right" size={18} color="#ccc" />
        </TouchableOpacity>
    );
}

function CustomDrawerContent(props: any) {
    const { navigation } = props;

    return (
        <DrawerContentScrollView 
            {...props} 
            contentContainerStyle={styles.drawerScrollContainer}
            showsVerticalScrollIndicator={false}
        >
            {/* ── Brand Header with Official Logo ── */}
            <View style={styles.drawerHeader}>
                <View style={styles.drawerLogoWrapper}>
                    <Image
                        source={require('../assets/images/icon.png')}
                        style={styles.drawerLogoImage}
                        resizeMode="cover"
                    />
                </View>
                <View style={styles.drawerHeaderText}>
                    <Text style={styles.drawerAppTitle}>CleverCash</Text>
                    <Text style={styles.drawerAppSubtitle}>Smart Finance & Splits</Text>
                </View>
                <View style={styles.securityBadge}>
                    <MaterialCommunityIcons name="shield-check" size={13} color="#16a34a" />
                    <Text style={styles.securityBadgeText}>Offline-First & Private</Text>
                </View>
            </View>

            <View style={styles.drawerDivider} />

            {/* ── Section: Main Views ── */}
            <View style={styles.drawerSection}>
                <Text style={styles.drawerSectionHeader}>EXPLORE</Text>
                <DrawerItemRow
                    icon="home-variant-outline"
                    iconColor="#6200ee"
                    iconBg="#f0e6ff"
                    title="Dashboard"
                    subtitle="Overview & quick ledger"
                    onPress={() => navigation.navigate('MainTabs', { screen: 'Dashboard' })}
                />
                <DrawerItemRow
                    icon="chart-pie"
                    iconColor="#2563eb"
                    iconBg="#eff6ff"
                    title="Analytics"
                    subtitle="Spending insights & charts"
                    onPress={() => navigation.navigate('MainTabs', { screen: 'Analytics' })}
                />
                <DrawerItemRow
                    icon="account-group-outline"
                    iconColor="#d97706"
                    iconBg="#fef3c7"
                    title="Split Groups"
                    subtitle="Shared expenses with friends"
                    badge="NEW"
                    onPress={() => navigation.navigate('MainTabs', { screen: 'Groups' })}
                />
            </View>

            <View style={styles.drawerDivider} />

            {/* ── Section: Data Management ── */}
            <View style={styles.drawerSection}>
                <Text style={styles.drawerSectionHeader}>FINANCIAL DATA</Text>
                <DrawerItemRow
                    icon="bank-outline"
                    iconColor="#059669"
                    iconBg="#ecfdf5"
                    title="Accounts"
                    subtitle="Bank, Cash, Credit & IOU"
                    onPress={() => navigation.navigate('ManageAccounts')}
                />
                <DrawerItemRow
                    icon="shape-outline"
                    iconColor="#7c3aed"
                    iconBg="#f5f3ff"
                    title="Categories"
                    subtitle="Icons, colors & mappings"
                    onPress={() => navigation.navigate('ManageCategories')}
                />
                <DrawerItemRow
                    icon="calendar-clock"
                    iconColor="#dc2626"
                    iconBg="#fef2f2"
                    title="Scheduled Payments"
                    subtitle="Recurring bills & approvals"
                    onPress={() => navigation.navigate('ManageSchedules')}
                />
            </View>

            <View style={styles.drawerDivider} />

            {/* ── Section: System & Settings ── */}
            <View style={styles.drawerSection}>
                <Text style={styles.drawerSectionHeader}>PREFERENCES & SUPPORT</Text>
                <DrawerItemRow
                    icon="shield-lock-outline"
                    iconColor="#4b5563"
                    iconBg="#f3f4f6"
                    title="Security & Backups"
                    subtitle="App lock, Drive sync & CSV"
                    onPress={() => navigation.navigate('Settings')}
                />
                <DrawerItemRow
                    icon="help-circle-outline"
                    iconColor="#6b7280"
                    iconBg="#f9fafb"
                    title="Help Center"
                    subtitle="Guides, FAQs & support"
                    onPress={() => navigation.navigate('Help')}
                />
            </View>

            {/* ── Polished Footer ── */}
            <View style={styles.drawerFooter}>
                <Text style={styles.drawerFooterVersion}>CleverCash v1.0.7</Text>
                <Text style={styles.drawerFooterTagline}>Crafted for smart money management</Text>
            </View>
        </DrawerContentScrollView>
    );
}

// ─── 3. DRAWER NAVIGATOR ─────────────────────────────────────────
function DrawerNavigator() {
    return (
        <Drawer.Navigator
            drawerContent={(props) => <CustomDrawerContent {...props} />}
            screenOptions={({ navigation, route }) => {
                const routeName = getFocusedRouteNameFromRoute(route) ?? 'Dashboard';
                const screenTitle = routeName === 'Analytics' ? 'Analytics' : routeName === 'Groups' ? 'Groups' : 'Dashboard';

                return {
                    headerStyle: { backgroundColor: '#f8f9fa' },
                    headerShadowVisible: false,
                    headerTintColor: '#111111',
                    // Branded left: hamburger + logo + title
                    headerLeft: () => (
                        <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, paddingLeft: 16 }}>
                            <TouchableOpacity onPress={() => navigation.toggleDrawer()} style={{ marginRight: 12 }}>
                                <MaterialCommunityIcons name="menu" size={28} color="#111" />
                            </TouchableOpacity>
                            <View style={{ width: 44, height: 44, borderRadius: 14, marginRight: 12, overflow: 'hidden', borderWidth: 1, borderColor: '#eee', backgroundColor: '#fff', elevation: 1 }}>
                                <Image source={require('../assets/images/icon.png')} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                            </View>
                            <View>
                                <Text style={{ fontSize: 11, color: '#888', fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' }}>CleverCash</Text>
                                <Text style={{ fontSize: 24, color: '#111', fontWeight: '900', letterSpacing: -0.5, marginTop: -2 }}>{screenTitle}</Text>
                            </View>
                        </View>
                    ),
                    headerTitle: () => null,
                    headerRight: () => (
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: 4 }}>
                            <IconButton icon="help-circle-outline" iconColor="#888" size={24} onPress={() => navigation.navigate('Help')} style={{ margin: 0 }} />
                        </View>
                    ),
                    drawerStyle: { width: '80%' },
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
                    headerTitleStyle: { fontWeight: '800', fontSize: 18 },
                    headerLeft: () => (
                        <TouchableOpacity style={{ paddingHorizontal: 16 }} onPress={() => navigation.goBack()}>
                            <MaterialCommunityIcons name="arrow-left" size={26} color="#111" />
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
                    headerTitleStyle: { fontWeight: '800', fontSize: 18 },
                    headerLeft: () => (
                        <TouchableOpacity style={{ paddingHorizontal: 16 }} onPress={() => navigation.goBack()}>
                            <MaterialCommunityIcons name="arrow-left" size={26} color="#111" />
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
                    headerTitleStyle: { fontWeight: '800', fontSize: 18 },
                    headerLeft: () => (
                        <TouchableOpacity style={{ paddingHorizontal: 16 }} onPress={() => navigation.goBack()}>
                            <MaterialCommunityIcons name="arrow-left" size={26} color="#111" />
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
                    headerTitleStyle: { fontWeight: '800', fontSize: 18 },
                    headerLeft: () => (
                        <TouchableOpacity style={{ paddingHorizontal: 16 }} onPress={() => navigation.goBack()}>
                            <MaterialCommunityIcons name="arrow-left" size={26} color="#111" />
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
                    headerTitleStyle: { fontWeight: '800', fontSize: 18 },
                    headerLeft: () => (
                        <TouchableOpacity style={{ paddingHorizontal: 16 }} onPress={() => navigation.goBack()}>
                            <MaterialCommunityIcons name="arrow-left" size={26} color="#111" />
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
    const navigationRef = useRef<any>(null);
    const routeNameRef = useRef<string | undefined>(undefined);

    const navigator = (
        <Stack.Navigator
            screenOptions={{
                headerStyle: { backgroundColor: '#ffffff' },
                headerShadowVisible: false,
                headerTintColor: '#111111',
                headerTitleStyle: { fontWeight: '800', fontSize: 18 },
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