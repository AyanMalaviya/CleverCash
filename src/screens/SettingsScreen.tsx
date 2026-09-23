import React, { useState } from 'react';
import { StyleSheet, Alert, ScrollView } from 'react-native';
import { List, Card, Text, Button, Divider, Dialog, Portal, TextInput as PaperInput } from 'react-native-paper';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import { encryptBackup, decryptBackup } from '../database/security';
import { factoryResetDatabase, setupDefaultCategories } from '../database/services';
import { initializeDatabase } from '../database/db'; // Import this to rebuild the tables

export default function SettingsScreen({ navigation }: any) {
    const [isExporting, setIsExporting] = useState(false);
    const [isRestoring, setIsRestoring] = useState(false);
    
    // Export States
    const [showExportDialog, setShowExportDialog] = useState(false);
    const [exportPassword, setExportPassword] = useState('');

    // Restore States
    const [showRestoreDialog, setShowRestoreDialog] = useState(false);
    const [restorePassword, setRestorePassword] = useState('');
    const [selectedBackupUri, setSelectedBackupUri] = useState<string | null>(null);

    // --- EXPORT LOGIC ---
    const handleExportDatabase = async () => {
        if (!exportPassword || exportPassword.length < 4) {
            Alert.alert("Error", "Please enter a password of at least 4 characters.");
            return;
        }

        setShowExportDialog(false);
        setIsExporting(true);
        try {
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${FileSystem.documentDirectory}SQLite`;
            const dbPath = `${dbDir}/${dbName}`;
            
            const fileInfo = await FileSystem.getInfoAsync(dbPath);
            if (!fileInfo.exists) {
                Alert.alert("Error", "Database file not found.");
                setIsExporting(false);
                return;
            }

            const dbBase64 = await FileSystem.readAsStringAsync(dbPath, { encoding: FileSystem.EncodingType.Base64 });
            const encryptedData = await encryptBackup(dbBase64, exportPassword);
            
            const backupFileName = `FinanceBackup_${new Date().getTime()}.enc`;
            const backupUri = `${FileSystem.documentDirectory}${backupFileName}`;
            
            await FileSystem.writeAsStringAsync(backupUri, encryptedData, { encoding: FileSystem.EncodingType.UTF8 });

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
            setExportPassword('');
        }
    };

    // --- RESTORE LOGIC ---
    const handleSelectBackupFile = async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                copyToCacheDirectory: true,
                type: '*/*' // Allows selecting .enc files
            });

            if (!result.canceled && result.assets && result.assets.length > 0) {
                setSelectedBackupUri(result.assets[0].uri);
                setShowRestoreDialog(true);
            }
        } catch (error) {
            console.error("Document picking failed", error);
        }
    };

    const handleRestoreDatabase = async () => {
        if (!restorePassword || !selectedBackupUri) {
            Alert.alert("Error", "Password is required to restore.");
            return;
        }

        setShowRestoreDialog(false);
        setIsRestoring(true);

        try {
            // 1. Read the encrypted JSON string from the selected file
            const encryptedData = await FileSystem.readAsStringAsync(selectedBackupUri, { encoding: FileSystem.EncodingType.UTF8 });
            
            // 2. Decrypt it back to SQLite Base64 using the user's password
            const decryptedBase64 = await decryptBackup(encryptedData, restorePassword);

            // 3. Overwrite the active SQLite database
            const dbName = 'finance_tracker.db';
            const dbDir = SQLite.defaultDatabaseDirectory || `${FileSystem.documentDirectory}SQLite`;
            const dbPath = `${dbDir}/${dbName}`;

            await FileSystem.writeAsStringAsync(dbPath, decryptedBase64, { encoding: FileSystem.EncodingType.Base64 });

            Alert.alert(
                "Restore Successful", 
                "Your data has been restored successfully! Please completely close and restart the app to load your restored data."
            );
        } catch (error) {
            console.error(error);
            Alert.alert("Restore Failed", "Incorrect password or corrupted backup file.");
        } finally {
            setIsRestoring(false);
            setRestorePassword('');
            setSelectedBackupUri(null);
        }
    };

    const hardResetApp = async () => {
        Alert.alert(
            "FACTORY RESET",
            "Are you absolutely sure? This will wipe all accounts, categories, and transactions permanently.",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Wipe Everything",
                    style: "destructive",
                    onPress: async () => {
                        try {
                            // 1. Destroy all data internally
                            await factoryResetDatabase();
                            
                            // 2. Instantly rebuild the empty tables
                            await initializeDatabase();
                            
                            // 3. Inject the clean default categories
                            await setupDefaultCategories();
                            
                            Alert.alert("Success", "Your database has been wiped clean!");
                        } catch (e) {
                            console.error("Failed to factory reset", e);
                            Alert.alert("Error", "Failed to reset database.");
                        }
                    }
                }
            ]
        );
    };

    return (
        <ScrollView style={styles.container}>
            <Text variant="titleLarge" style={styles.header}>Data Management</Text>
            <Button 
                mode="contained" 
                buttonColor="#ff3b30"
                icon="delete-alert" 
                onPress={hardResetApp}
                style={{ marginBottom: 16 }}
            >
                Hard Reset Database
            </Button>
            <Card style={styles.card}>
                <Card.Content>
                    <List.Item
                        title="Export Secure Backup"
                        description="Save an encrypted .enc file to Google Drive."
                        left={props => <List.Icon {...props} icon="database-export" color="#6200ee" />}
                        onPress={() => setShowExportDialog(true)}
                    />
                    <Divider style={styles.divider} />
                    <List.Item
                        title="Restore Backup"
                        description="Load data from a previous .enc backup file."
                        left={props => <List.Icon {...props} icon="database-import" color="#ff9800" />}
                        onPress={handleSelectBackupFile}
                        disabled={isRestoring || isExporting}
                    />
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

            <Text variant="titleLarge" style={[styles.header, { marginTop: 24 }]}>Customization</Text>
            <Card style={styles.card}>
                <Card.Content>
                    <List.Item
                        title="Manage Accounts"
                        description="Edit account names or manually adjust balances."
                        left={props => <List.Icon {...props} icon="wallet-outline" color="#4caf50" />}
                        right={props => <List.Icon {...props} icon="chevron-right" />}
                        onPress={() => navigation.navigate('ManageAccounts')}
                    />
                    <Divider style={{ marginVertical: 8 }} />
                    <List.Item
                        title="Manage Categories"
                        description="View, add, or edit your transaction categories."
                        left={props => <List.Icon {...props} icon="shape-outline" color="#2196f3" />}
                        right={props => <List.Icon {...props} icon="chevron-right" />}
                        onPress={() => navigation.navigate('ManageCategories')}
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

            {/* Export Password Dialog */}
            <Portal>
                <Dialog visible={showExportDialog} onDismiss={() => setShowExportDialog(false)}>
                    <Dialog.Title>Secure Your Backup</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
                            Enter a password to encrypt this file. You will need it to restore your data.
                        </Text>
                        <PaperInput
                            label="Encryption Password"
                            value={exportPassword}
                            onChangeText={setExportPassword}
                            secureTextEntry
                            mode="outlined"
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => setShowExportDialog(false)}>Cancel</Button>
                        <Button mode="contained" onPress={handleExportDatabase} loading={isExporting}>Encrypt</Button>
                    </Dialog.Actions>
                </Dialog>

                {/* Restore Password Dialog */}
                <Dialog visible={showRestoreDialog} onDismiss={() => setShowRestoreDialog(false)}>
                    <Dialog.Title>Restore Database</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
                            Enter the password you used to encrypt this backup file.
                        </Text>
                        <PaperInput
                            label="Decryption Password"
                            value={restorePassword}
                            onChangeText={setRestorePassword}
                            secureTextEntry
                            mode="outlined"
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowRestoreDialog(false); setSelectedBackupUri(null); }}>Cancel</Button>
                        <Button mode="contained" onPress={handleRestoreDatabase} loading={isRestoring}>Decrypt & Restore</Button>
                    </Dialog.Actions>
                </Dialog>
            </Portal>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f5f5f5', padding: 16 },
    header: { marginBottom: 16, fontWeight: 'bold' },
    card: { marginBottom: 16, backgroundColor: '#fff' },
    divider: { marginVertical: 0 }
});