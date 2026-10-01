// src/navigation/AppNavigator.tsx
import React, { useRef } from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NavigationContainer } from '@react-navigation/native';
import { View } from 'react-native';
import { IconButton } from 'react-native-paper';
import { PostHogProvider } from 'posthog-react-native';
import { posthog } from '../config/posthog';
import DashboardScreen from '../screens/DashboardScreen';
import AddTransactionScreen from '../screens/AddTransactionScreen';
import SettingsScreen from '../screens/SettingsScreen';
import AddAccountScreen from '../screens/AddAccountScreen';
import AddCategoryScreen from '../screens/AddCategoryScreen';
import AddScheduleScreen from '../screens/AddScheduleScreen'; // NEW
import ManageSchedulesScreen from '../screens/ManageSchedulesScreen'; // NEW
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
                    headerStyle: {
                        backgroundColor: '#6200ee',
                        elevation: 0,
                        shadowOpacity: 0,
                    },
                    headerTintColor: '#ffffff', 
                    headerTitleStyle: {
                        fontWeight: '700', 
                        fontSize: 18,
                    },
                    headerBackTitleVisible: false,
                    animation: 'slide_from_right'
                }}
            >
                <Stack.Screen 
                    name="Dashboard" 
                    component={DashboardScreen} 
                    options={({ navigation }) => ({
                        title: 'CleverCash', 
                        headerTitleStyle: {
                            fontWeight: '900',      
                            fontSize: 22,
                            letterSpacing: 0.5,
                        },
                        headerRight: () => (
                            <View style={{ flexDirection: 'row', marginRight: 4 }}>
                                <IconButton 
                                    icon="help-circle-outline" 
                                    iconColor="#ffffff" 
                                    size={22} 
                                    onPress={() => navigation.navigate("Help")}
                                />
                                <IconButton
                                    icon="chart-bar"
                                    iconColor="#ffffff" 
                                    size={22}
                                    onPress={() => navigation.navigate('Analytics')}
                                />
                                <IconButton
                                    icon="cog"
                                    iconColor="#ffffff"
                                    size={22}
                                    onPress={() => navigation.navigate('Settings')}
                                />
                            </View>
                        )
                    })}
                />
                
                <Stack.Screen name="AddTransaction" component={AddTransactionScreen} options={{ title: 'Transaction', presentation: 'modal' }} />
                <Stack.Screen name="AddAccount" component={AddAccountScreen} options={{ title: 'New Account', presentation: 'modal' }} />
                <Stack.Screen name="AddCategory" component={AddCategoryScreen} options={{ title: 'New Category', presentation: 'modal' }} />
                <Stack.Screen name="Help" component={HelpScreen} options={{ title: 'Help' }} />
                {/* UPDATED ROUTES */}
                <Stack.Screen name="AddSchedule" component={AddScheduleScreen} options={{ title: 'Schedule Payment', presentation: 'modal' }} />
                <Stack.Screen name="ManageSchedules" component={ManageSchedulesScreen} options={{ title: 'Scheduled Payments' }} />
                
                <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
                <Stack.Screen name="ManageCategories" component={ManageCategoriesScreen} options={{ title: 'Manage Categories' }} />
                <Stack.Screen name="Analytics" component={AnalyticsScreen} options={{ title: 'Insights' }} />
                <Stack.Screen name="ManageAccounts" component={ManageAccountsScreen} options={{ title: 'Manage Accounts' }} />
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