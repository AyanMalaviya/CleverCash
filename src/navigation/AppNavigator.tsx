// src/navigation/AppNavigator.tsx
import React, { useRef } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NavigationContainer } from '@react-navigation/native';
import { View, Text, Image } from 'react-native';
import { IconButton } from 'react-native-paper';
import { PostHogProvider } from 'posthog-react-native';
import { posthog } from '../config/posthog';

// Screen Imports
import DashboardScreen from '../screens/DashboardScreen';
import AddTransactionScreen from '../screens/AddTransactionScreen';
import SettingsScreen from '../screens/SettingsScreen';
import AddAccountScreen from '../screens/AddAccountScreen';
import AddCategoryScreen from '../screens/AddCategoryScreen';
import AddScheduleScreen from '../screens/AddScheduleScreen'; 
import ManageSchedulesScreen from '../screens/ManageSchedulesScreen'; 
import AnalyticsScreen from '../screens/AnalyticsScreen';
import ManageCategoriesScreen from '../screens/ManageCategoriesScreen';
import ManageAccountsScreen from '../screens/ManageAccountsScreen';
import AddTransferScreen from '../screens/AddTransferScreen';
import HelpScreen from '../screens/HelpScreen';

const Stack = createNativeStackNavigator();

export default function AppNavigator() {
    const navigationRef = useRef<any>(null);
    const routeNameRef = useRef<string | undefined>(undefined);

    const navigator = (
            <Stack.Navigator
                screenOptions={{
                    // --- PREMIUM GLOBAL LIGHT HEADER ---
                    headerStyle: {
                        backgroundColor: '#ffffff',
                    },
                    headerShadowVisible: false, 
                    headerTintColor: '#111111', 
                    headerTitleStyle: {
                        fontWeight: '800', 
                        fontSize: 18,
                        letterSpacing: 0.5,
                    },
                    headerBackTitleVisible: false,
                    animation: 'slide_from_right'
                }}
            >
                <Stack.Screen 
                    name="Dashboard" 
                    component={DashboardScreen} 
                    options={({ navigation }) => ({
                        headerTitle: () => null, 
                        headerStyle: {
                            backgroundColor: '#f8f9fa', 
                        },
                        headerShadowVisible: false,
                        
                        // --- BEAUTIFUL CUSTOM BRANDED LEFT HEADER ---
                        headerLeft: () => (
                            <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
                                {/* Updated to use your actual app icon */}
                                <View style={{ width: 44, height: 44, borderRadius: 14, marginRight: 12, overflow: 'hidden', borderWidth: 1, borderColor: '#eee', backgroundColor: '#fff', elevation: 1 }}>
                                    <Image 
                                        source={require('../assets/images/icon.png')} 
                                        style={{ width: '100%', height: '100%' }}
                                        resizeMode="cover"
                                    />
                                </View>
                                <View>
                                    <Text style={{ fontSize: 11, color: '#888', fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' }}>CleverCash</Text>
                                    <Text style={{ fontSize: 24, color: '#111', fontWeight: '900', letterSpacing: -0.5, marginTop: -2 }}>Dashboard</Text>
                                </View>
                            </View>
                        ),

                        // --- MODERN RIGHT ACTIONS ---
                        headerRight: () => (
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: 4 }}>
                                <IconButton 
                                    icon="help-circle-outline" 
                                    iconColor="#888" 
                                    size={24} 
                                    onPress={() => navigation.navigate("Help")}
                                    style={{ margin: 0 }}
                                />
                                <IconButton
                                    icon="chart-donut"
                                    iconColor="#888" 
                                    size={24}
                                    onPress={() => navigation.navigate('Analytics')}
                                    style={{ margin: 0 }}
                                />
                                <IconButton
                                    icon="cog"
                                    iconColor="#6200ee" 
                                    size={22}
                                    style={{ backgroundColor: '#f0e6ff', marginLeft: 4, borderRadius: 12 }} 
                                    onPress={() => navigation.navigate('Settings')}
                                />
                            </View>
                        )
                    })}
                />
                
                {/* CLEAN MODALS & SCREENS */}
                <Stack.Screen name="AddTransaction" component={AddTransactionScreen} options={{ title: 'Log Transaction', presentation: 'modal' }} />
                <Stack.Screen name="AddAccount" component={AddAccountScreen} options={{ title: 'New Account', presentation: 'modal' }} />
                <Stack.Screen name="AddCategory" component={AddCategoryScreen} options={{ title: 'New Category', presentation: 'modal' }} />
                <Stack.Screen name="AddSchedule" component={AddScheduleScreen} options={{ title: 'Schedule Payment', presentation: 'modal' }} />
                
                <Stack.Screen name="Help" component={HelpScreen} options={{ title: 'Help Center' }} />
                <Stack.Screen name="ManageSchedules" component={ManageSchedulesScreen} options={{ title: 'Scheduled Payments' }} />
                <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
                <Stack.Screen name="ManageCategories" component={ManageCategoriesScreen} options={{ title: 'Categories' }} />
                <Stack.Screen name="Analytics" component={AnalyticsScreen} options={{ title: 'Deep Insights' }} />
                <Stack.Screen name="ManageAccounts" component={ManageAccountsScreen} options={{ title: 'Your Accounts' }} />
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
                <PostHogProvider
                    client={posthog}
                    autocapture={{
                        captureScreens: false,
                        captureTouches: true,
                        propsToCapture: ['testID'],
                    }}
                >
                    {navigator}
                </PostHogProvider>
            ) : navigator}
        </NavigationContainer>
    );
}