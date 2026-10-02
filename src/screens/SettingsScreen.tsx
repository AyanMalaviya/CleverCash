// src/screens/SettingsScreen.tsx
import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, Alert } from 'react-native';
import { Text, Card, Button, List, Divider, TouchableRipple } from 'react-native-paper';
import { MaterialCommunityIcons } from '@expo/vector-icons';

// Reusable Action Square for the 2x2 Grid
const ActionSquare = ({ icon, label, color, onPress, disabled = false }: any) => (
    <TouchableRipple
        onPress={onPress}
        disabled={disabled}
        style={[styles.square, disabled && { opacity: 0.4 }]}
        borderless
    >
        <View style={styles.squareContent}>
            <MaterialCommunityIcons name={icon} size={28} color={color} style={{ marginBottom: 8 }} />
            <Text variant="labelMedium" style={{ textAlign: 'center', color: '#555', fontWeight: 'bold' }}>{label}</Text>
        </View>
    </TouchableRipple>
);

// Reusable Section Header with Icon
const SectionHeader = ({ icon, title }: { icon: string, title: string }) => (
    <View style={styles.sectionHeader}>
        <MaterialCommunityIcons name={icon as any} size={20} color="#6200ee" style={{ marginRight: 8 }} />
        <Text variant="titleMedium" style={{ fontWeight: 'bold', color: '#333' }}>{title}</Text>
    </View>
);

export default function SettingsScreen({ navigation }: any) {
    // Mock state for Google Drive Auth - replace with your actual auth state
    const [accessToken, setAccessToken] = useState<string | null>(null);
    const [isProcessing, setIsProcessing] = useState(false);

    const handleBackup = (type: 'Cloud' | 'Local') => {
        Alert.alert(`${type} Backup`, `Triggering ${type.toLowerCase()} export...`);
    };

    const handleRestore = (type: 'Cloud' | 'Local') => {
        Alert.alert(`${type} Restore`, `Triggering ${type.toLowerCase()} restore...`);
    };

    const handleFactoryReset = () => {
        Alert.alert(
            "Factory Reset",
            "Are you absolutely sure? This will permanently delete ALL data.",
            [
                { text: "Cancel", style: "cancel" },
                { text: "Delete Everything", style: "destructive", onPress: () => console.log('Wiping DB...') }
            ]
        );
    };

    return (
        <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
            
            <View style={styles.header}>
                <Text variant="headlineMedium" style={{ fontWeight: 'bold', color: '#333' }}>Settings</Text>
            </View>

            {/* --- 1. BACKUP & SYNC --- */}
            <SectionHeader icon="shield-sync-outline" title="Backup & Sync" />
            <Card style={styles.card}>
                <Card.Content>
                    {/* Google Drive Status Row */}
                    {!accessToken ? (
                        <Button 
                            mode="contained-tonal" 
                            icon="google-drive" 
                            onPress={() => setAccessToken('mock_token')} 
                            style={{ marginBottom: 16 }}
                        >
                            Connect Google Drive
                        </Button>
                    ) : (
                        <View style={styles.authRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                <MaterialCommunityIcons name="check-circle" color="#34c759" size={20} />
                                <Text style={{ marginLeft: 8, color: '#333', fontWeight: 'bold' }}>Drive Connected</Text>
                            </View>
                            <Button mode="text" compact textColor="#ff3b30" onPress={() => setAccessToken(null)}>
                                Disconnect
                            </Button>
                        </View>
                    )}

                    {/* 2x2 Action Grid */}
                    <View style={styles.gridRow}>
                        <ActionSquare 
                            icon="cloud-upload" label="Cloud Backup" color="#4285F4" 
                            disabled={!accessToken} onPress={() => handleBackup('Cloud')} 
                        />
                        <ActionSquare 
                            icon="database-export" label="Local Backup" color="#6200ee" 
                            onPress={() => handleBackup('Local')} 
                        />
                    </View>
                    <View style={styles.gridRow}>
                        <ActionSquare 
                            icon="cloud-download" label="Cloud Restore" color="#ff9800" 
                            disabled={!accessToken} onPress={() => handleRestore('Cloud')} 
                        />
                        <ActionSquare 
                            icon="database-import" label="Local Restore" color="#4caf50" 
                            onPress={() => handleRestore('Local')} 
                        />
                    </View>

                    {accessToken && (
                        <Button mode="text" textColor="#ff3b30" style={{ marginTop: 12 }} onPress={() => {}}>
                            Delete Cloud Data
                        </Button>
                    )}
                </Card.Content>
            </Card>

            {/* --- 2. CUSTOMIZATION --- */}
            <SectionHeader icon="palette-swatch-outline" title="App Customization" />
            <Card style={styles.card}>
               <List.Item 
                    title="Manage Accounts" 
                    description="Edit balances or remove accounts"
                    left={props => <List.Icon {...props} icon="wallet-outline" color="#6200ee" />} 
                    right={props => <List.Icon {...props} icon="chevron-right" color="#ccc" />}
                    onPress={() => navigation.navigate('ManageAccounts')} 
                />
               <Divider style={{ marginHorizontal: 16 }} />
               <List.Item 
                    title="Manage Categories" 
                    description="Customize icons and colors"
                    left={props => <List.Icon {...props} icon="shape-outline" color="#03dac6" />} 
                    right={props => <List.Icon {...props} icon="chevron-right" color="#ccc" />}
                    onPress={() => navigation.navigate('ManageCategories')} 
                />
            </Card>

            {/* --- 3. AUTOMATIONS --- */}
            <SectionHeader icon="robot-outline" title="Automations" />
            <Card style={styles.card}>
               <List.Item 
                    title="Scheduled Payments" 
                    description="Manage recurring income and expenses" 
                    left={props => <List.Icon {...props} icon="calendar-clock-outline" color="#ff9800" />} 
                    right={props => <List.Icon {...props} icon="chevron-right" color="#ccc" />}
                    onPress={() => navigation.navigate('ManageRecurring')} 
                />
            </Card>

            {/* --- 4. DANGER ZONE --- */}
            <SectionHeader icon="alert-circle-outline" title="Danger Zone" />
            <Card style={[styles.card, { borderColor: '#ffcdc9', backgroundColor: '#fff3f2' }]}>
               <List.Item 
                    title="Factory Reset" 
                    description="Erase all data permanently from device" 
                    titleStyle={{ color: '#ff3b30', fontWeight: 'bold' }} 
                    descriptionStyle={{ color: '#ff8a80' }}
                    left={props => <List.Icon {...props} icon="delete-forever-outline" color="#ff3b30" />} 
                    onPress={handleFactoryReset} 
                />
            </Card>

            <View style={{ height: 60 }} />
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f5f5f5' },
    header: { padding: 24, paddingBottom: 16 },
    
    sectionHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, marginBottom: 8, marginTop: 12 },
    card: { marginHorizontal: 16, marginBottom: 24, backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: '#eee' },
    
    authRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: '#f0f0f0' },
    
    gridRow: { flexDirection: 'row', gap: 12, marginBottom: 12 },
    square: { flex: 1, backgroundColor: '#f8f9fa', borderRadius: 12, borderWidth: 1, borderColor: '#eee', overflow: 'hidden' },
    squareContent: { padding: 16, alignItems: 'center', justifyContent: 'center', minHeight: 90 },
});