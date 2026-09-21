import { StatusBar } from 'expo-status-bar';
import { DatabaseProvider, useDatabase } from './src/context/DatabaseContext';
import AppNavigator from './src/navigation/AppNavigator';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { PaperProvider, Text, MD3LightTheme } from 'react-native-paper';

const RootHarness = () => {
    const { isDbReady, error } = useDatabase();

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
            <StatusBar style="auto" />
        </>
    );
};

export default function App() {
    return (
        <DatabaseProvider>
            <PaperProvider theme={MD3LightTheme}>
                <RootHarness />
            </PaperProvider>
        </DatabaseProvider>
    );
}

const styles = StyleSheet.create({
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: '#f5f5f5',
        padding: 20,
    },
    errorText: {
        color: '#B00020',
        fontWeight: 'bold',
        fontSize: 16,
    },
    loadingText: {
        marginTop: 16,
        fontSize: 16,
        color: '#666',
    }
});