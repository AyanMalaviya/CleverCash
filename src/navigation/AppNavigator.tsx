import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { NavigationContainer } from '@react-navigation/native';
import { IconButton } from 'react-native-paper';
import DashboardScreen from '../screens/DashboardScreen';
import AddTransactionScreen from '../screens/AddTransactionScreen';
import SettingsScreen from '../screens/SettingsScreen';
import AddAccountScreen from '../screens/AddAccountScreen';
import AddCategoryScreen from '../screens/AddCategoryScreen';
import AddRecurringScreen from '../screens/AddRecurringScreen';
import ManageRecurringScreen from '../screens/ManageRecurringScreen';

const Stack = createNativeStackNavigator();

export default function AppNavigator() {
    return (
        <NavigationContainer>
            <Stack.Navigator>
                <Stack.Screen 
                    name="Dashboard" 
                    component={DashboardScreen} 
                    options={({ navigation }) => ({
                        title: 'Overview',
                        headerRight: () => (
                            <IconButton
                                icon="cog"
                                onPress={() => navigation.navigate('Settings')}
                            />
                        )
                    })}
                />
                <Stack.Screen 
                    name="AddTransaction" 
                    component={AddTransactionScreen} 
                    options={{ title: 'New Transaction', presentation: 'modal' }}
                />
                <Stack.Screen 
                    name="AddAccount" 
                    component={AddAccountScreen} 
                    options={{ title: 'New Account', presentation: 'modal' }}
                />
                <Stack.Screen 
                    name="AddCategory" 
                    component={AddCategoryScreen} 
                    options={{ title: 'New Category', presentation: 'modal' }}
                />
                <Stack.Screen 
                    name="AddRecurring" 
                    component={AddRecurringScreen} 
                    options={{ title: 'Automations', presentation: 'modal' }}
                />
                <Stack.Screen 
                    name="ManageRecurring" 
                    component={ManageRecurringScreen} 
                    options={{ title: 'Manage Automations' }}
                />
                <Stack.Screen 
                    name="Settings" 
                    component={SettingsScreen} 
                    options={{ title: 'Settings' }}
                />
            </Stack.Navigator>
        </NavigationContainer>
    );
}