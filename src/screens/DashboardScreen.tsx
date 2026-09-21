import { View, StyleSheet } from 'react-native';
import { Text, Card } from 'react-native-paper';
import { useDatabase } from '../context/DatabaseContext';

export default function DashboardScreen() {
    const { isDbReady } = useDatabase();

    return (
        <View style={styles.container}>
            <Card style={styles.card}>
                <Card.Content>
                    <Text variant="titleLarge">Overview</Text>
                    <Text variant="bodyMedium" style={styles.statusText}>
                        Database Status: {isDbReady ? '🟢 Connected' : '🔴 Disconnected'}
                    </Text>
                </Card.Content>
            </Card>
            {/* Analytics charts and recent transactions will go here */}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#f5f5f5',
        padding: 16,
    },
    card: {
        marginBottom: 16,
        elevation: 4,
    },
    statusText: {
        marginTop: 8,
        color: '#666',
    }
});