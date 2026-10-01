// src/screens/AnalyticsScreen.tsx
import React, { useState, useCallback, useMemo } from 'react';
import { View, StyleSheet, ScrollView, Dimensions, Keyboard } from 'react-native';
import { Text, Card, Divider, List, TextInput, Button } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { PieChart, LineChart } from 'react-native-gifted-charts';
import { getAllTransactions, getCategories } from '../database/services';
import { Transaction, Category } from '../types/database';
import { MaterialCommunityIcons } from '@expo/vector-icons';

type DaysFilter = number | null; 

const { width } = Dimensions.get('window');

export default function AnalyticsScreen({ navigation }: any) {
    const [transactions, setTransactions] = useState<Transaction[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    
    const [daysInput, setDaysInput] = useState<string>('30');
    const [activeDaysFilter, setActiveDaysFilter] = useState<number | null>(30);

    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadData = async () => {
                const fetchedTxs = await getAllTransactions();
                const fetchedCats = await getCategories();
                if (isActive) {
                    setTransactions(fetchedTxs);
                    setCategories(fetchedCats);
                }
            };
            loadData();
            return () => { isActive = false; };
        }, [])
    );

    const handleApplyFilter = () => {
        Keyboard.dismiss();
        if (daysInput.trim() === '' || daysInput.toLowerCase() === 'all') {
            setActiveDaysFilter(null);
            setDaysInput('All');
            return;
        }

        const parsed = parseInt(daysInput, 10);
        if (isNaN(parsed) || parsed <= 0) {
            setDaysInput('30');
            setActiveDaysFilter(30);
        } else {
            setActiveDaysFilter(parsed);
        }
    };

    const filteredTransactions = useMemo(() => {
        if (activeDaysFilter === null) return transactions; 

        const now = new Date();
        const cutoffDate = new Date(now.getTime() - activeDaysFilter * 24 * 60 * 60 * 1000);
        cutoffDate.setHours(0, 0, 0, 0);

        return transactions.filter(t => {
            const tDate = new Date(t.date);
            return tDate >= cutoffDate;
        });
    }, [transactions, activeDaysFilter]);

    const minTransactionsRequired = useMemo(() => {
        if (activeDaysFilter === null) return 7; 
        return Math.min(activeDaysFilter + 2, 7);
    }, [activeDaysFilter]);

    const { incomeTotal, expenseTotal, netFlow, dailyAverage } = useMemo(() => {
        let income = 0;
        let expense = 0;

        filteredTransactions.forEach(t => {
            if (t.type === 'INCOME') income += t.amount;
            else if (t.type === 'EXPENSE') expense += t.amount;
        });

        let daysToAverage = activeDaysFilter;
        if (activeDaysFilter === null && filteredTransactions.length > 0) {
            const firstDate = new Date(Math.min(...filteredTransactions.map(t => new Date(t.date).getTime())));
            const diffTime = Math.abs(new Date().getTime() - firstDate.getTime());
            daysToAverage = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) || 1;
        } else if (activeDaysFilter === null) {
            daysToAverage = 1;
        }

        return {
            incomeTotal: income,
            expenseTotal: expense,
            netFlow: income - expense,
            dailyAverage: expense / (daysToAverage || 1)
        };
    }, [filteredTransactions, activeDaysFilter]);

    const categoryData = useMemo(() => {
        const expenses = filteredTransactions.filter(t => t.type === 'EXPENSE');
        const totals: Record<number, number> = {};
        
        expenses.forEach(t => {
            const catId = t.category_id || 0;
            totals[catId] = (totals[catId] || 0) + t.amount;
        });

        const data = Object.keys(totals).map(key => {
            const catId = Number(key);
            const cat = categories.find(c => c.id === catId);
            return {
                value: totals[catId],
                color: cat?.color || '#999',
                text: cat?.name || 'Other',
                icon: cat?.icon || 'help-circle'
            };
        }).sort((a, b) => b.value - a.value);

        return data.length > 0 ? data : [{ value: 1, color: '#e0e0e0', text: 'No Data' }];
    }, [filteredTransactions, categories]);

    // --- UPGRADED: DD-MM Formatting & Headroom Prep ---
    const trendData = useMemo(() => {
        const expenses = filteredTransactions.filter(t => t.type === 'EXPENSE');
        
        let startDate = new Date();
        let endDate = new Date();
        
        if (activeDaysFilter !== null) {
            startDate = new Date(endDate.getTime() - activeDaysFilter * 24 * 60 * 60 * 1000);
        } else if (expenses.length > 0) {
            startDate = new Date(Math.min(...expenses.map(t => new Date(t.date).getTime())));
        }
        
        startDate.setHours(0,0,0,0);
        
        const expensesByDate: Record<string, number> = {};
        expenses.forEach(t => {
            const d = new Date(t.date);
            d.setHours(0,0,0,0);
            expensesByDate[d.toISOString()] = (expensesByDate[d.toISOString()] || 0) + t.amount;
        });

        const continuousData = [];
        let currentDate = new Date(startDate);
        
        while (currentDate <= endDate) {
            const iso = currentDate.toISOString();
            const amount = expensesByDate[iso] || 0;
            
            // --- NEW: Strict DD-MM formatting ---
            const dd = String(currentDate.getDate()).padStart(2, '0');
            const mm = String(currentDate.getMonth() + 1).padStart(2, '0');
            const yy = String(currentDate.getFullYear()).slice(-2);
            
            let labelText = '';
            if (activeDaysFilter === null || activeDaysFilter > 60) {
                // Monthly grouping label: MM-YY (e.g. 10-24)
                labelText = currentDate.getDate() === 1 ? `${mm}-${yy}` : '';
            } else {
                // Daily label: DD-MM (e.g. 01-10)
                labelText = `${dd}-${mm}`;
            }

            continuousData.push({
                label: labelText,
                value: amount,
                dataPointText: amount > 0 ? `₹${amount >= 1000 ? (amount/1000).toFixed(1)+'k' : amount.toFixed(0)}` : '',
            });
            
            currentDate.setDate(currentDate.getDate() + 1);
        }

        // Thin out labels to prevent overlapping
        if (continuousData.length > 15) {
            continuousData.forEach((pt, idx) => {
                if (idx % Math.ceil(continuousData.length / 6) !== 0) {
                    pt.label = ''; 
                }
            });
        }
        
        return continuousData.length > 0 ? continuousData : [{ label: 'N/A', value: 0 }];
    }, [filteredTransactions, activeDaysFilter]);

    const topExpenses = useMemo(() => {
        return filteredTransactions
            .filter(t => t.type === 'EXPENSE')
            .sort((a, b) => b.amount - a.amount)
            .slice(0, 5);
    }, [filteredTransactions]);

    // --- NEW: Calculate 30% Headroom for the chart so the peak text never clips! ---
    const chartMaxValue = useMemo(() => {
        const peak = Math.max(...trendData.map(d => d.value), 100);
        return peak * 1.3; 
    }, [trendData]);


    return (
        <ScrollView style={styles.container} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            
            <Text variant="headlineSmall" style={styles.header}>Analytics</Text>

            <View style={styles.filterContainer}>
                <Text variant="bodyMedium" style={{ color: '#555', fontWeight: 'bold' }}>Analyze the last</Text>
                <TextInput
                    value={daysInput}
                    onChangeText={setDaysInput}
                    keyboardType="numeric"
                    mode="outlined"
                    dense
                    style={styles.daysInput}
                    maxLength={4}
                    onSubmitEditing={handleApplyFilter} 
                />
                <Text variant="bodyMedium" style={{ color: '#555', fontWeight: 'bold' }}>days</Text>
                
                {parseInt(daysInput) !== activeDaysFilter && daysInput.toLowerCase() !== 'all' && (
                    <Button mode="text" compact textColor="#6200ee" onPress={handleApplyFilter} style={{ marginLeft: 'auto' }}>
                        Apply
                    </Button>
                )}
            </View>

            {filteredTransactions.length < minTransactionsRequired ? (
                <View style={styles.emptyStateContainer}>
                    <View style={styles.emptyIconCircle}>
                        <MaterialCommunityIcons name="chart-pie-outline" size={48} color="#6200ee" />
                    </View>
                    <Text variant="titleMedium" style={styles.emptyStateTitle}>Not Enough Data</Text>
                    <Text variant="bodyMedium" style={styles.emptyStateText}>
                        You need at least <Text style={{fontWeight: 'bold'}}>{minTransactionsRequired}</Text> transactions in the last {activeDaysFilter ? activeDaysFilter : 'few'} days to generate meaningful analytics.
                    </Text>
                    <Text variant="bodySmall" style={{ color: '#999', marginBottom: 20 }}>
                        (You currently have {filteredTransactions.length})
                    </Text>
                    
                    <Button 
                        mode="contained" 
                        icon="plus" 
                        buttonColor="#6200ee"
                        onPress={() => navigation.navigate('AddTransaction')}
                    >
                        Log a Transaction
                    </Button>
                </View>
            ) : (
                <>
                    <View style={styles.summaryGrid}>
                        <Card style={[styles.gridCard, { backgroundColor: '#6200ee' }]}>
                            <Card.Content>
                                <Text variant="labelMedium" style={{ color: 'rgba(255,255,255,0.7)' }}>Net Cash Flow</Text>
                                <Text variant="titleLarge" style={{ color: '#fff', fontWeight: 'bold', fontSize: 20 }} numberOfLines={1} adjustsFontSizeToFit>
                                    {netFlow >= 0 ? '+' : '-'}₹{Math.abs(netFlow).toFixed(0)}
                                </Text>
                            </Card.Content>
                        </Card>
                        <Card style={[styles.gridCard, { backgroundColor: '#fff' }]}>
                            <Card.Content>
                                <Text variant="labelMedium" style={{ color: '#888' }}>Avg Daily Spend</Text>
                                <Text variant="titleLarge" style={{ color: '#ff3b30', fontWeight: 'bold', fontSize: 20 }} numberOfLines={1} adjustsFontSizeToFit>
                                    ₹{dailyAverage.toFixed(0)}
                                </Text>
                            </Card.Content>
                        </Card>
                    </View>

                    <View style={styles.rowStats}>
                        <View style={styles.statBox}>
                            <MaterialCommunityIcons name="arrow-down-circle" size={24} color="#34c759" />
                            <View style={{ marginLeft: 8, flexShrink: 1 }}>
                                <Text variant="labelSmall" style={{ color: '#888' }}>Income</Text>
                                <Text variant="titleMedium" style={{ fontWeight: 'bold' }} numberOfLines={1}>₹{incomeTotal.toFixed(0)}</Text>
                            </View>
                        </View>
                        <View style={styles.statBox}>
                            <MaterialCommunityIcons name="arrow-up-circle" size={24} color="#ff3b30" />
                            <View style={{ marginLeft: 8, flexShrink: 1 }}>
                                <Text variant="labelSmall" style={{ color: '#888' }}>Expenses</Text>
                                <Text variant="titleMedium" style={{ fontWeight: 'bold' }} numberOfLines={1}>₹{expenseTotal.toFixed(0)}</Text>
                            </View>
                        </View>
                    </View>

                    <Text variant="titleMedium" style={styles.sectionTitle}>Where did your money go?</Text>
                    <Card style={styles.chartCard}>
                        <Card.Content style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <View style={{ flex: 0.5, alignItems: 'center' }}>
                                <PieChart 
                                    data={categoryData} 
                                    donut 
                                    radius={60} 
                                    innerRadius={40} 
                                    centerLabelComponent={() => (
                                        <View style={{justifyContent: 'center', alignItems: 'center'}}>
                                            <Text style={{fontSize: 10, color: '#999'}}>Total</Text>
                                            <Text style={{fontSize: 12, fontWeight: 'bold'}}>₹{expenseTotal >= 1000 ? (expenseTotal/1000).toFixed(1) + 'k' : expenseTotal.toFixed(0)}</Text>
                                        </View>
                                    )}
                                />
                            </View>
                            <View style={{ flex: 0.5 }}>
                                {categoryData.slice(0, 4).map((item, idx) => (
                                    <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                                        <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: item.color, marginRight: 8 }} />
                                        <View style={{ flex: 1 }}>
                                            <Text variant="labelMedium" numberOfLines={1}>{item.text}</Text>
                                            <Text variant="bodySmall" style={{ color: '#888' }}>₹{item.value.toFixed(0)}</Text>
                                        </View>
                                    </View>
                                ))}
                            </View>
                        </Card.Content>
                    </Card>

                    <Text variant="titleMedium" style={styles.sectionTitle}>Daily Trend ({activeDaysFilter || 'All'} days)</Text>
                    <Card style={styles.chartCard}>
                        <Card.Content>
                            <LineChart
                                data={trendData}
                                maxValue={chartMaxValue} // --- CRITICAL FIX: 30% Headroom so text never clips!
                                color="#ff3b30"
                                thickness={3}
                                dataPointsColor="#ff3b30"
                                dataPointsRadius={4}
                                textShiftY={-12}
                                textColor="#666"
                                textFontSize={10}
                                hideRules
                                hideYAxisText
                                yAxisThickness={0}
                                xAxisThickness={0}
                                width={width - 70}
                                height={140}
                                curved
                                initialSpacing={20} // Prevents clipping on the left
                                endSpacing={20} // Prevents clipping on the right
                                areaChart 
                                startFillColor="rgba(255, 59, 48, 0.2)"
                                endFillColor="rgba(255, 59, 48, 0.0)"
                            />
                        </Card.Content>
                    </Card>

                    <Text variant="titleMedium" style={styles.sectionTitle}>Top Expenses</Text>
                    <Card style={styles.listCard}>
                        {topExpenses.length === 0 ? (
                            <Text style={{ padding: 16, textAlign: 'center', color: '#999' }}>No expenses to show.</Text>
                        ) : (
                            topExpenses.map((t, index) => {
                                const cat = categories.find(c => c.id === t.category_id);
                                return (
                                    <View key={t.id}>
                                        <List.Item
                                            title={t.title}
                                            description={cat?.name || 'Uncategorized'}
                                            left={props => <List.Icon {...props} icon={cat?.icon || "receipt"} color={cat?.color || "#999"} />}
                                            right={() => <Text style={{ alignSelf: 'center', fontWeight: 'bold', color: '#ff3b30' }}>-₹{t.amount.toFixed(0)}</Text>}
                                        />
                                        {index < topExpenses.length - 1 && <Divider />}
                                    </View>
                                );
                            })
                        )}
                    </Card>
                </>
            )}
            
            <View style={{ height: 60 }} />
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f5f5f5', padding: 16 },
    header: { fontWeight: 'bold', marginBottom: 16, color: '#333' },
    filterContainer: { 
        flexDirection: 'row', 
        alignItems: 'center', 
        backgroundColor: '#fff', 
        padding: 12, 
        borderRadius: 12, 
        marginBottom: 16, 
        borderWidth: 1, 
        borderColor: '#eee' 
    },
    daysInput: { width: 60, height: 40, marginHorizontal: 12, textAlign: 'center', backgroundColor: '#f8f9fa' },
    summaryGrid: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
    gridCard: { flex: 1, borderRadius: 16 },
    rowStats: { flexDirection: 'row', backgroundColor: '#fff', borderRadius: 16, padding: 16, marginBottom: 24, borderWidth: 1, borderColor: '#eee' },
    statBox: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
    sectionTitle: { fontWeight: 'bold', color: '#333', marginBottom: 12, marginLeft: 4 },
    chartCard: { backgroundColor: '#fff', borderRadius: 16, marginBottom: 24, borderWidth: 1, borderColor: '#eee', overflow: 'visible' }, // Ensure chart text doesn't bleed out
    listCard: { backgroundColor: '#fff', borderRadius: 16, marginBottom: 24, overflow: 'hidden', borderWidth: 1, borderColor: '#eee' },
    
    emptyStateContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#fff',
        borderRadius: 16,
        padding: 32,
        marginTop: 20,
        borderWidth: 1,
        borderColor: '#eee'
    },
    emptyIconCircle: {
        width: 80,
        height: 80,
        borderRadius: 40,
        backgroundColor: '#f0e6ff',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16
    },
    emptyStateTitle: {
        fontWeight: 'bold',
        color: '#333',
        marginBottom: 8
    },
    emptyStateText: {
        textAlign: 'center',
        color: '#666',
        marginBottom: 4,
        lineHeight: 22
    }
});