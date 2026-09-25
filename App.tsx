// App.tsx
import React, { useEffect } from 'react';
import { StatusBar, View, ActivityIndicator, StyleSheet } from 'react-native'; 
import * as Notifications from 'expo-notifications';
import { DatabaseProvider, useDatabase } from './src/context/DatabaseContext';
import AppNavigator from './src/navigation/AppNavigator';
import { PaperProvider, Text, MD3LightTheme } from 'react-native-paper';

// --- NEW IMPORT FOR NOTIFICATION ACTIONS ---
import { setupNotificationCategories, scheduleDelayNotification } from './src/services/NotificationService';

// Force OS to show banners & play sounds even when app is open in foreground
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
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

    // Safely request local notification permissions on boot and setup action listeners
    useEffect(() => {
        const setupNotifications = async () => {
            try {
                const { status: existingStatus } = await Notifications.getPermissionsAsync();
                let finalStatus = existingStatus;
                
                if (existingStatus !== 'granted') {
                    const { status } = await Notifications.requestPermissionsAsync();
                    finalStatus = status;
                }
                
                if (finalStatus !== 'granted') {
                    console.log('User denied notification permissions. Local alerts will not work.');
                } else {
                    // --- NEW: Register the custom buttons (Accept/Delay) once permissions are granted ---
                    await setupNotificationCategories();
                }
            } catch (err) {
                console.warn('Notification permission request failed. Make sure you are using a Dev Build:', err);
            }
        };
        
        setupNotifications();

        // --- NEW: Listen for when a user clicks a button in the notification bar ---
        const responseListener = Notifications.addNotificationResponseReceivedListener(async (response) => {
            const action = response.actionIdentifier;
            
            // This grabs the custom data object we attached in NotificationService
            const data = response.notification.request.content.data as { 
                type?: string; 
                title: string; 
                amount: number 
            };

            if (!data) return;

            if (action === 'ACCEPT') {
                // The user clicked "Pay Now ✅"
                console.log(`Accepted payment for ${data.title} of ₹${data.amount}`);
                                
            } else if (action === 'DELAY_1H') {
                // The user clicked "Remind in 1 Hour ⏰"
                console.log(`Delaying ${data.title} for 1 hour.`);
                await scheduleDelayNotification(data.title, data.amount);
            }
        });

        return () => {
            responseListener.remove(); 
        };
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