// App.tsx
import React, { useEffect } from 'react';
import { StatusBar } from 'react-native'; 
import * as Notifications from 'expo-notifications';
import { DatabaseProvider, useDatabase } from './src/context/DatabaseContext';
import AppNavigator from './src/navigation/AppNavigator';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { PaperProvider, Text, MD3LightTheme } from 'react-native-paper';

// Force OS to show banners & play sounds even when app is open in foreground
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

const brandTheme = {
    ...MD3LightTheme,
    colors: { ...MD3LightTheme.colors, primary: '#6200ee', secondary: '#03dac6' },
};

const RootHarness = () => {
    const { isDbReady, error } = useDatabase();

    // Safely request local notification permissions on boot
    useEffect(() => {
        const requestPermissions = async () => {
            try {
                const { status: existingStatus } = await Notifications.getPermissionsAsync();
                let finalStatus = existingStatus;
                
                if (existingStatus !== 'granted') {
                    const { status } = await Notifications.requestPermissionsAsync();
                    finalStatus = status;
                }
                
                if (finalStatus !== 'granted') {
                    console.log('User denied notification permissions. Local alerts will not work.');
                }
            } catch (err) {
                console.warn('Notification permission request failed. Make sure you are using a Dev Build:', err);
            }
        };
        requestPermissions();
    }, []);

    if (error) {
        return (
            <View style={styles.centerContainer}>
                <Text style={styles.errorText}>Critical Error: {error.message}</Text>
            </View>
        );
    }

    if (!isDbReady) {
        return (
            <View style={styles.centerContainer}>
                <ActivityIndicator size="large" color="#6200ee" />
                <Text style={styles.loadingText}>Initializing local database...</Text>
            </View>
        );
    }

    return (
        <>
            <AppNavigator />
            <StatusBar barStyle="light-content" backgroundColor="#6200ee" />
        </>
    );
};

export default function App() {
    return (
        <DatabaseProvider>
            <PaperProvider theme={brandTheme}>
                <RootHarness />
            </PaperProvider>
        </DatabaseProvider>
    );
}

const styles = StyleSheet.create({
    centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f5f5f5', padding: 20 },
    errorText: { color: '#B00020', fontWeight: 'bold', fontSize: 16 },
    loadingText: { marginTop: 16, fontSize: 16, color: '#666' }
});