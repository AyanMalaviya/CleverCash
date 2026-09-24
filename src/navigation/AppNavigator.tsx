// src/navigation/AppNavigator.tsx
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NavigationContainer } from '@react-navigation/native';
import { View } from 'react-native';
import { IconButton } from 'react-native-paper';
import DashboardScreen from '../screens/DashboardScreen';
import AddTransactionScreen from '../screens/AddTransactionScreen';
import SettingsScreen from '../screens/SettingsScreen';
import AddAccountScreen from '../screens/AddAccountScreen';
import AddCategoryScreen from '../screens/AddCategoryScreen';
import AddRecurringScreen from '../screens/AddRecurringScreen';
import ManageRecurringScreen from '../screens/ManageRecurringScreen';
import AnalyticsScreen from '../screens/AnalyticsScreen';
import ManageCategoriesScreen from '../screens/ManageCategoriesScreen';
import ManageAccountsScreen from '../screens/ManageAccountsScreen';
import AddTransferScreen from '../screens/AddTransferScreen';

const Stack = createNativeStackNavigator();

export default function AppNavigator() {
    return (
        <NavigationContainer>
            <Stack.Navigator
                // 🚀 Global Brand Styling for ALL screens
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
                        // Override title specifically for the Dashboard
                        title: 'CleverCash', 
                        headerTitleStyle: {
                            fontWeight: '900',      // Extra bold specifically for the logo text
                            fontSize: 22,
                            letterSpacing: 0.5,
                        },
                        // Dashboard-specific Icons
                        headerRight: () => (
                            <View style={{ flexDirection: 'row', marginRight: 4 }}>
                                <IconButton
                                    icon="chart-bar"
                                    iconColor="#ffffff" 
                                    size={24}
                                    onPress={() => navigation.navigate('Analytics')}
                                />
                                <IconButton
                                    icon="cog"
                                    iconColor="#ffffff"
                                    size={24}
                                    onPress={() => navigation.navigate('Settings')}
                                />
                            </View>
                        )
                    })}
                />
                
                {/* 
                  Because of screenOptions above, all these screens automatically 
                  get the beautiful purple header with white text! 
                */}
                <Stack.Screen name="AddTransaction" component={AddTransactionScreen} options={{ title: 'Transaction', presentation: 'modal' }} />
                <Stack.Screen name="AddAccount" component={AddAccountScreen} options={{ title: 'New Account', presentation: 'modal' }} />
                <Stack.Screen name="AddCategory" component={AddCategoryScreen} options={{ title: 'New Category', presentation: 'modal' }} />
                <Stack.Screen name="AddRecurring" component={AddRecurringScreen} options={{ title: 'Automation Form', presentation: 'modal' }} />
                <Stack.Screen name="ManageRecurring" component={ManageRecurringScreen} options={{ title: 'Manage Automations' }} />
                <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
                <Stack.Screen name="ManageCategories" component={ManageCategoriesScreen} options={{ title: 'Manage Categories' }} />
                <Stack.Screen name="Analytics" component={AnalyticsScreen} options={{ title: 'Insights' }} />
                <Stack.Screen name="ManageAccounts" component={ManageAccountsScreen} options={{ title: 'Manage Accounts' }} />
                <Stack.Screen name="AddTransfer" component={AddTransferScreen} options={{ title: 'Transfer Funds' }} />
            </Stack.Navigator>
        </NavigationContainer>
    );
}