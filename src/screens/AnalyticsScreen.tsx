// src/screens/AnalyticsScreen.tsx
import React, { useState, useCallback, useMemo } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { Text, Card, Divider } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { PieChart } from 'react-native-gifted-charts';
import { getAllTransactions } from '../database/services';
import { Transaction } from '../types/database';

export default function AnalyticsScreen() {
    const [transactions, setTransactions] = useState<Transaction[]>([]);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadData = async () => {
                const fetched = await getAllTransactions();
                if (isActive) setTransactions(fetched);
            };
            loadData();
            return () => { isActive = false; };
        }, [])
    );

    const { incomeTotal, expenseTotal, dailyAverage } = useMemo(() => {
        const now = new Date();
        const currentMonthTxs = transactions.filter(t => {
            const tDate = new Date(t.date);
            return tDate.getMonth() === now.getMonth() && tDate.getFullYear() === now.getFullYear();
        });

        const income = currentMonthTxs.filter(t => t.type === 'INCOME').reduce((sum, t) => sum + t.amount, 0);
        const expense = currentMonthTxs.filter(t => t.type === 'EXPENSE').reduce((sum, t) => sum + t.amount, 0);

        const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
        const average = expense / daysInMonth;

        return { incomeTotal: income, expenseTotal: expense, dailyAverage: average };
    }, [transactions]);

    const chartData = [
        { value: expenseTotal > 0 ? expenseTotal : 1, color: "#ff3b30", text: "Expense" },
        { value: incomeTotal > 0 ? incomeTotal : 1, color: "#34c759", text: "Income" },
    ];

    return (
        <ScrollView style={styles.container}>
            <Text variant="titleLarge" style={styles.header}>Current Month Overview</Text>
            
            <Card style={styles.chartCard}>
                <Card.Content style={styles.chartContainer}>
                    <Text variant="titleMedium" style={{ marginBottom: 16 }}>Income vs Expenses</Text>
                    {incomeTotal > 0 || expenseTotal > 0 ? (
                        <PieChart data={chartData} donut radius={70} innerRadius={45} showText textColor="black" textSize={10} />
                    ) : (
                        <Text variant="bodyMedium" style={styles.noDataText}>No activity this month.</Text>
                    )}
                </Card.Content>
            </Card>

            <Card style={styles.statCard}>
                <Card.Content>
                    <View style={styles.statRow}>
                        <Text variant="bodyLarge">Total Income</Text>
                        <Text variant="titleMedium" style={{ color: '#34c759' }}>₹{incomeTotal.toFixed(2)}</Text>
                    </View>
                    <Divider style={styles.divider} />
                    <View style={styles.statRow}>
                        <Text variant="bodyLarge">Total Expense</Text>
                        <Text variant="titleMedium" style={{ color: '#ff3b30' }}>₹{expenseTotal.toFixed(2)}</Text>
                    </View>
                    <Divider style={styles.divider} />
                    <View style={styles.statRow}>
                        <Text variant="bodyLarge">Average Daily Expense</Text>
                        <Text variant="titleMedium" style={{ color: '#ff9800' }}>₹{dailyAverage.toFixed(2)} / day</Text>
                    </View>
                </Card.Content>
            </Card>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f5f5f5', padding: 16 },
    header: { marginBottom: 16, fontWeight: 'bold' },
    chartCard: { marginBottom: 16, backgroundColor: '#fff' },
    chartContainer: { alignItems: 'center', paddingVertical: 10 },
    statCard: { backgroundColor: '#fff', marginBottom: 30 },
    statRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8 },
    divider: { marginVertical: 4 },
    noDataText: { color: '#999', fontStyle: 'italic', marginVertical: 20 },
});