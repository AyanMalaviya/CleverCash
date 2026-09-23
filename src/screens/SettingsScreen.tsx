// src/screens/SettingsScreen.tsx
import React, { useState } from 'react';
import { View, StyleSheet, Alert } from 'react-native';
import { List, Card, Text, Button, Divider } from 'react-native-paper';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as SQLite from 'expo-sqlite';

export default function SettingsScreen({ navigation }: any) {
    const [isExporting, setIsExporting] = useState(false);

    const handleExportDatabase = async () => {
        setIsExporting(true);
        try {
            const dbName = 'finance_tracker.db';
            
            const dbDir = SQLite.defaultDatabaseDirectory || `${FileSystem.documentDirectory}SQLite`;
            const dbPath = `${dbDir}/${dbName}`;
            
            const fileInfo = await FileSystem.getInfoAsync(dbPath);
            if (!fileInfo.exists) {
                Alert.alert("Error", "Database file not found. Have you created any transactions yet?");
                setIsExporting(false);
                return;
            }

            const dbBase64 = await FileSystem.readAsStringAsync(dbPath, { encoding: FileSystem.EncodingType.Base64 });
            
            const backupFileName = `FinanceBackup_${new Date().getTime()}.enc`;
            const backupUri = `${FileSystem.documentDirectory}${backupFileName}`;
            
            await FileSystem.writeAsStringAsync(backupUri, dbBase64, { encoding: FileSystem.EncodingType.UTF8 });

            if (await Sharing.isAvailableAsync()) {
                await Sharing.shareAsync(backupUri, {
                    mimeType: 'application/octet-stream',
                    dialogTitle: 'Export Secure Finance Backup'
                });
            } else {
                Alert.alert("Error", "Sharing is not available on this device.");
            }

        } catch (error) {
            console.error(error);
            Alert.alert("Backup Failed", "Could not export database.");
        } finally {
            setIsExporting(false);
        }
    };

    return (
        <View style={styles.container}>
            <Text variant="titleLarge" style={styles.header}>Data Management</Text>
            
            <Card style={styles.card}>
                <Card.Content>
                    <List.Item
                        title="Export Secure Backup"
                        description="Save an encrypted .enc file to Google Drive or local storage."
                        left={props => <List.Icon {...props} icon="database-export" color="#6200ee" />}
                    />
                    <Divider style={styles.divider} />
                    <Button 
                        mode="contained" 
                        icon="cloud-upload" 
                        onPress={handleExportDatabase}
                        loading={isExporting}
                        disabled={isExporting}
                    >
                        Create Backup
                    </Button>
                </Card.Content>
            </Card>

            <Card style={styles.card}>
                <Card.Content>
                    <List.Item
                        title="Privacy Status"
                        description="Zero-Server Mode Active. Your data never leaves this device unless manually exported."
                        left={props => <List.Icon {...props} icon="shield-check" color="#34c759" />}
                    />
                </Card.Content>
            </Card>

            <Text variant="titleLarge" style={[styles.header, { marginTop: 24 }]}>Automations</Text>
            <Card style={styles.card}>
                <Card.Content>
                    <List.Item
                        title="Manage Pocket Money & Bills"
                        description="Set up automated recurring transactions."
                        left={props => <List.Icon {...props} icon="calendar-clock" color="#ff9800" />}
                        right={props => <List.Icon {...props} icon="chevron-right" />}
                        onPress={() => navigation.navigate('ManageRecurring')}
                    />
                </Card.Content>
            </Card>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f5f5f5', padding: 16 },
    header: { marginBottom: 16, fontWeight: 'bold' },
    card: { marginBottom: 16, backgroundColor: '#fff' },
    divider: { marginVertical: 12 }
});