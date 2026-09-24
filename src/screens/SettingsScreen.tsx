// src/screens/SettingsScreen.tsx
import React, { useState } from 'react';
import { StyleSheet, Alert, ScrollView } from 'react-native';
import { List, Card, Text, Button, Divider, Dialog, Portal, TextInput as PaperInput } from 'react-native-paper';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import * as SQLite from 'expo-sqlite';
import { encryptBackup, decryptBackup } from '../database/security';
import { factoryResetDatabase, setupDefaultCategories } from '../database/services';
import { initializeDatabase } from '../database/db'; 

export default function SettingsScreen({ navigation }: any) {
    const [isExporting, setIsExporting] = useState(false);
    const [isRestoring, setIsRestoring] = useState(false);
    const [isResetting, setIsResetting] = useState(false);
    
    // Export States
    const [showExportDialog, setShowExportDialog] = useState(false);
    const [exportPassword, setExportPassword] = useState('');

    // Restore States
    const [showRestoreDialog, setShowRestoreDialog] = useState(false);
    const [restorePassword, setRestorePassword] = useState('');
    const [selectedBackupUri, setSelectedBackupUri] = useState<string | null>(null);

    // Reset States
    const [showResetDialog, setShowResetDialog] = useState(false);
    const [resetConfirmText, setResetConfirmText] = useState('');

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
                type: '*/*' 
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
            const encryptedData = await FileSystem.readAsStringAsync(selectedBackupUri, { encoding: FileSystem.EncodingType.UTF8 });
            const decryptedBase64 = await decryptBackup(encryptedData, restorePassword);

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

    // --- SECURE RESET LOGIC ---
    const executeHardReset = async () => {
        if (resetConfirmText.trim().toLowerCase() !== 'confirm') {
            Alert.alert("Action Cancelled", "You did not type 'confirm' correctly.");
            return;
        }

        setIsResetting(true);
        try {
            await factoryResetDatabase();
            await initializeDatabase();
            await setupDefaultCategories();
            
            setShowResetDialog(false);
            setResetConfirmText('');
            Alert.alert("Success", "Your database has been wiped clean!");
        } catch (e) {
            console.error("Failed to factory reset", e);
            Alert.alert("Error", "Failed to reset database.");
        } finally {
            setIsResetting(false);
        }
    };

    return (
        <ScrollView style={styles.container}>
            <Text variant="titleLarge" style={styles.header}>Data Management</Text>
            
            <Button 
                mode="contained" 
                buttonColor="#ff3b30"
                icon="delete-alert" 
                onPress={() => setShowResetDialog(true)}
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
                        title="Scheduled Payments"
                        description="Set up automated recurring transactions."
                        left={props => <List.Icon {...props} icon="calendar-clock" color="#ff9800" />}
                        right={props => <List.Icon {...props} icon="chevron-right" />}
                        onPress={() => navigation.navigate('ManageSchedules')}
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

            <Portal>
                {/* Export Password Dialog */}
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

                {/* NEW: Secure Wipe Dialog */}
                <Dialog visible={showResetDialog} onDismiss={() => { setShowResetDialog(false); setResetConfirmText(''); }}>
                    <Dialog.Title style={{ color: '#ff3b30' }}>FACTORY RESET</Dialog.Title>
                    <Dialog.Content>
                        <Text variant="bodyMedium" style={{ marginBottom: 12, fontWeight: 'bold' }}>
                            Are you absolutely sure? This will wipe all accounts, categories, and transactions permanently.
                        </Text>
                        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
                            To proceed, please type the word <Text style={{fontWeight: 'bold', color: '#ff3b30'}}>confirm</Text> below.
                        </Text>
                        <PaperInput
                            label="Type 'confirm'"
                            value={resetConfirmText}
                            onChangeText={setResetConfirmText}
                            mode="outlined"
                            autoCapitalize="none"
                        />
                    </Dialog.Content>
                    <Dialog.Actions>
                        <Button onPress={() => { setShowResetDialog(false); setResetConfirmText(''); }}>Cancel</Button>
                        <Button 
                            mode="contained" 
                            buttonColor="#ff3b30" 
                            onPress={executeHardReset} 
                            loading={isResetting}
                            disabled={resetConfirmText.trim().toLowerCase() !== 'confirm'}
                        >
                            Wipe Everything
                        </Button>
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