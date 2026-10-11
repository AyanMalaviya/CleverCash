// src/screens/AnalyticsScreen.tsx
import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { View, StyleSheet, ScrollView, Dimensions, TouchableOpacity, Modal, Pressable } from 'react-native';
import { Text, Card, Divider, List, Button, Chip, IconButton, Switch, ActivityIndicator } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import { PieChart, LineChart } from 'react-native-gifted-charts';
import DateTimePicker from '@react-native-community/datetimepicker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DraggableFlatList, { ScaleDecorator } from 'react-native-draggable-flatlist';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { getAllTransactions, getAccounts, getCategories, parseTxDate } from '../database/services';
import { Transaction, Category, Account } from '../types/database';
import { MaterialCommunityIcons } from '@expo/vector-icons';

type TimeFilter = "ALL" | "MONTH" | "WEEK" | "DAY" | "CUSTOM";
type WidgetId = 'WEALTH' | 'SUMMARY' | 'CHART' | 'TREND' | 'PEAK_DAY' | 'TOP_EXPENSES';

interface WidgetConfig {
    id: WidgetId;
    title: string;
    visible: boolean;
}

const DEFAULT_LAYOUT: WidgetConfig[] = [
    { id: 'WEALTH', title: 'Period Wealth Flow', visible: true },
    { id: 'SUMMARY', title: 'Summary Stats', visible: true },
    { id: 'CHART', title: 'Category Breakdown', visible: true },
    { id: 'TREND', title: 'Spending Trend', visible: true },
    { id: 'PEAK_DAY', title: 'Highest Spend Day', visible: true },
    { id: 'TOP_EXPENSES', title: 'Top Expenses', visible: true },
];

const { width } = Dimensions.get('window');

export default function AnalyticsScreen({ navigation }: any) {
    const [isLoading, setIsLoading] = useState(true);
    const [transactions, setTransactions] = useState<Transaction[]>([]);
    const [accounts, setAccounts] = useState<Account[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    
    const [layout, setLayout] = useState<WidgetConfig[]>(DEFAULT_LAYOUT);
    const [isEditingLayout, setIsEditingLayout] = useState(false);

    const [timeFilter, setTimeFilter] = useState<TimeFilter>("MONTH");
    const [selectedDate, setSelectedDate] = useState(new Date()); 
    const [customStart, setCustomStart] = useState(new Date());
    const [customEnd, setCustomEnd] = useState(new Date());
    const [showStartPicker, setShowStartPicker] = useState(false);
    const [showEndPicker, setShowEndPicker] = useState(false);
    
    const [topExpensesLimit, setTopExpensesLimit] = useState<number>(5);
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

    // --- OPTIMIZATION: Track mounted state ---
    const isMounted = useRef(true);

    useEffect(() => {
        isMounted.current = true;
        return () => {
            isMounted.current = false;
        };
    }, []);

    // Load Layout
    useEffect(() => {
        const loadLayout = async () => {
            try {
                const savedLayout = await AsyncStorage.getItem('@analytics_layout');
                if (savedLayout && isMounted.current) {
                    const parsed = JSON.parse(savedLayout);
                    if (!parsed.find((w: any) => w.id === 'PEAK_DAY')) {
                        parsed.splice(4, 0, { id: 'PEAK_DAY', title: 'Highest Spend Day', visible: true });
                    }
                    setLayout(parsed);
                }
            } catch (e) { 
                if (isMounted.current) console.error("Failed to load layout", e); 
            }
        };
        loadLayout();
    }, []);

    useEffect(() => {
        AsyncStorage.setItem('@analytics_layout', JSON.stringify(layout));
    }, [layout]);

    // --- OPTIMIZATION: Removed timeFilter dependency to stop N+1 database queries! ---
    useFocusEffect(
        useCallback(() => {
            let isActive = true;
            const loadData = async () => {
                try {
                    const fetchedTxs = await getAllTransactions();
                    const fetchedAccs = await getAccounts();
                    const fetchedCats = await getCategories();
                    
                    if (isActive && isMounted.current) {
                        setTransactions(fetchedTxs);
                        setAccounts(fetchedAccs);
                        setCategories(fetchedCats);
                    }
                } catch (error) {
                    if (isMounted.current) console.error("Analytics Load Error:", error);
                } finally {
                    if (isActive && isMounted.current) setIsLoading(false);
                }
            };
            loadData();
            return () => { isActive = false; };
        }, []) 
    );

    // --- OPTIMIZATION: Consolidated State Update to prevent Double Renders ---
    const handleTimeFilterChange = (type: TimeFilter) => {
        setTimeFilter(type);
        if (type !== 'CUSTOM' && type !== 'ALL') {
            setSelectedDate(new Date());
        }
    };

    const shiftPeriod = useCallback((direction: number) => {
        setSelectedDate(prev => {
            const newDate = new Date(prev);
            if (timeFilter === 'DAY') newDate.setDate(newDate.getDate() + direction);
            else if (timeFilter === 'WEEK') newDate.setDate(newDate.getDate() + (direction * 7));
            else if (timeFilter === 'MONTH') newDate.setMonth(newDate.getMonth() + direction);
            return newDate;
        });
    }, [timeFilter]);

    const formatDateStr = useCallback((dateString: string) => {
        const d = parseTxDate(dateString);
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const yyyy = d.getFullYear();
        return `${dd}/${mm}/${yyyy}`;
    }, []);

    const { minDate, maxDate } = useMemo(() => {
        const now = new Date();
        if (transactions.length === 0) return { minDate: now, maxDate: now };
        let earliest = parseTxDate(transactions[0].date);
        let latest = parseTxDate(transactions[0].date);
        transactions.forEach(t => {
            const d = parseTxDate(t.date);
            if (d < earliest) earliest = d;
            if (d > latest) latest = d;
        });
        if (latest < now) latest = now;
        return { minDate: earliest, maxDate: latest };
    }, [transactions]);

    const isPrevDisabled = useMemo(() => {
        if (timeFilter === 'ALL') return true;
        const minD = new Date(minDate); minD.setHours(0,0,0,0);
        if (timeFilter === 'DAY') {
            const startOfDay = new Date(selectedDate); startOfDay.setHours(0,0,0,0);
            return startOfDay <= minD;
        } else if (timeFilter === 'WEEK') {
            const startOfWeek = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000); startOfWeek.setHours(0,0,0,0);
            return startOfWeek <= minD;
        } else if (timeFilter === 'MONTH') {
            return selectedDate.getFullYear() < minDate.getFullYear() || (selectedDate.getFullYear() === minDate.getFullYear() && selectedDate.getMonth() <= minDate.getMonth());
        }
        return false;
    }, [timeFilter, selectedDate, minDate]);

    const isNextDisabled = useMemo(() => {
        if (timeFilter === 'ALL') return true;
        const maxD = new Date(maxDate); maxD.setHours(23,59,59,999);
        if (timeFilter === 'DAY') {
            const startOfDay = new Date(selectedDate); startOfDay.setHours(0,0,0,0);
            return startOfDay >= maxD; 
        } else if (timeFilter === 'WEEK') {
            const endOfWeek = new Date(selectedDate); endOfWeek.setHours(23,59,59,999);
            return endOfWeek >= maxD;
        } else if (timeFilter === 'MONTH') {
            return selectedDate.getFullYear() > maxDate.getFullYear() || (selectedDate.getFullYear() === maxDate.getFullYear() && selectedDate.getMonth() >= maxDate.getMonth());
        }
        return false;
    }, [timeFilter, selectedDate, maxDate]);

    const getPeriodLabel = useCallback(() => {
        if (timeFilter === 'ALL') {
            return 'All Time';
        }
        if (timeFilter === 'DAY') {
            const dd = String(selectedDate.getDate()).padStart(2, '0');
            return `${dd} ${monthNames[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;
        }
        if (timeFilter === 'WEEK') {
            const start = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000);
            const sDD = String(start.getDate()).padStart(2, '0');
            const eDD = String(selectedDate.getDate()).padStart(2, '0');
            return `${sDD} ${monthNames[start.getMonth()]} - ${eDD} ${monthNames[selectedDate.getMonth()]}`;
        }
        if (timeFilter === 'MONTH') {
            return `${monthNames[selectedDate.getMonth()]} ${selectedDate.getFullYear()}`;
        }
        return '';
    }, [timeFilter, selectedDate]);

    const filteredTransactions = useMemo(() => {
        return transactions.filter(t => {
            if (timeFilter === "ALL") return true;
            const tDate = parseTxDate(t.date);
            if (timeFilter === "DAY") {
                return tDate.getFullYear() === selectedDate.getFullYear() && tDate.getMonth() === selectedDate.getMonth() && tDate.getDate() === selectedDate.getDate();
            } else if (timeFilter === "WEEK") {
                const start = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000); start.setHours(0,0,0,0);
                const end = new Date(selectedDate); end.setHours(23,59,59,999);
                return tDate >= start && tDate <= end;
            } else if (timeFilter === "MONTH") {
                return tDate.getMonth() === selectedDate.getMonth() && tDate.getFullYear() === selectedDate.getFullYear();
            } else if (timeFilter === "CUSTOM") {
                const start = new Date(customStart); start.setHours(0, 0, 0, 0);
                const end = new Date(customEnd); end.setHours(23, 59, 59, 999);
                return tDate >= start && tDate <= end;
            }
            return true;
        });
    }, [transactions, timeFilter, customStart, customEnd, selectedDate]);

    // --- OPTIMIZATION: Single-Pass Array Calculation to stop 5x JS Thread Blocking! ---
    const { expenseTransactions, incomeTotal, expenseTotal, netFlow, dailyAverage } = useMemo(() => {
        let income = 0; let expense = 0;
        const expenses: Transaction[] = [];
        
        filteredTransactions.forEach(t => {
            if (t.type === 'INCOME') {
                income += t.amount;
            } else if (t.type === 'EXPENSE') {
                expense += t.amount;
                expenses.push(t);
            }
        });

        let daysToAverage = 1; 
        const now = new Date();
        if (timeFilter === "ALL") {
            const diffTime = Math.max(1, Math.abs(maxDate.getTime() - minDate.getTime()));
            daysToAverage = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) || 1;
        } else if (timeFilter === "WEEK") daysToAverage = 7;
        else if (timeFilter === "MONTH") {
            if (selectedDate.getMonth() === now.getMonth() && selectedDate.getFullYear() === now.getFullYear()) {
                daysToAverage = now.getDate() || 1; 
            } else {
                daysToAverage = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 0).getDate(); 
            }
        } else if (timeFilter === "CUSTOM") {
            const diffTime = Math.abs(customEnd.getTime() - customStart.getTime());
            daysToAverage = Math.ceil(diffTime / (1000 * 60 * 60 * 24)) || 1;
        }

        return { 
            expenseTransactions: expenses, 
            incomeTotal: income, 
            expenseTotal: expense, 
            netFlow: income - expense, 
            dailyAverage: expense / daysToAverage 
        };
    }, [filteredTransactions, timeFilter, selectedDate, customStart, customEnd, minDate, maxDate]);

    const { openingBalance, closingBalance, growthPercentage } = useMemo(() => {
        let currentTotalBal = 0;
        accounts.forEach(a => currentTotalBal += a.balance);

        let startOfPeriod = new Date(); let endOfPeriod = new Date();
        if (timeFilter === 'ALL') {
            startOfPeriod = new Date(minDate); startOfPeriod.setHours(0,0,0,0);
            endOfPeriod = new Date(maxDate); endOfPeriod.setHours(23,59,59,999);
        } else if (timeFilter === 'DAY') {
            startOfPeriod = new Date(selectedDate); startOfPeriod.setHours(0,0,0,0);
            endOfPeriod = new Date(selectedDate); endOfPeriod.setHours(23,59,59,999);
        } else if (timeFilter === 'WEEK') {
            startOfPeriod = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000); startOfPeriod.setHours(0,0,0,0);
            endOfPeriod = new Date(selectedDate); endOfPeriod.setHours(23,59,59,999);
        } else if (timeFilter === 'MONTH') {
            startOfPeriod = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1); startOfPeriod.setHours(0,0,0,0);
            endOfPeriod = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 0); endOfPeriod.setHours(23,59,59,999);
        } else if (timeFilter === 'CUSTOM') {
            startOfPeriod = new Date(customStart); startOfPeriod.setHours(0,0,0,0);
            endOfPeriod = new Date(customEnd); endOfPeriod.setHours(23,59,59,999);
        }

        let futureImpact = 0; let periodImpact = 0;
        transactions.forEach(t => {
            const tDate = parseTxDate(t.date);
            let affectedBalance = 0;
            if (t.type === 'INCOME') affectedBalance += t.amount;
            if (t.type === 'EXPENSE') affectedBalance -= t.amount;

            if (tDate > endOfPeriod) futureImpact += affectedBalance;
            else if (tDate >= startOfPeriod && tDate <= endOfPeriod) periodImpact += affectedBalance;
        });

        const closingBal = currentTotalBal - futureImpact;
        const openingBal = closingBal - periodImpact; 
        const growth = openingBal !== 0 ? ((closingBal - openingBal) / Math.abs(openingBal)) * 100 : 0;
        return { openingBalance: openingBal, closingBalance: closingBal, growthPercentage: growth };
    }, [accounts, transactions, timeFilter, selectedDate, customStart, customEnd, minDate, maxDate]);

    // Now securely using the pre-filtered expense array!
    const categoryData = useMemo(() => {
        const totals: Record<number, number> = {};
        expenseTransactions.forEach(t => {
            const catId = t.category_id || 0;
            totals[catId] = (totals[catId] || 0) + t.amount;
        });
        const data = Object.keys(totals).map(key => {
            const catId = Number(key);
            const cat = categories.find(c => c.id === catId);
            return { value: totals[catId], color: cat?.color || '#999', text: cat?.name || 'Other', icon: cat?.icon || 'help-circle' };
        }).sort((a, b) => b.value - a.value);

        return data.length > 0 ? data : [{ value: 1, color: '#f0f0f0', text: 'No Data' }];
    }, [expenseTransactions, categories]);

    const trendData = useMemo(() => {
        if (timeFilter === 'ALL') {
            const expensesByMonth: Record<string, { label: string; value: number }> = {};
            expenseTransactions.forEach(t => {
                const d = parseTxDate(t.date);
                const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                const label = `${monthNames[d.getMonth()]} '${String(d.getFullYear()).slice(-2)}`;
                if (!expensesByMonth[key]) expensesByMonth[key] = { label, value: 0 };
                expensesByMonth[key].value += t.amount;
            });
            const sortedKeys = Object.keys(expensesByMonth).sort();
            const monthlyData = sortedKeys.map(k => ({
                label: expensesByMonth[k].label,
                value: expensesByMonth[k].value,
                dataPointText: expensesByMonth[k].value > 0 ? `₹${expensesByMonth[k].value >= 1000 ? (expensesByMonth[k].value / 1000).toFixed(1) + 'k' : expensesByMonth[k].value.toFixed(0)}` : '',
            }));
            if (monthlyData.length > 12) {
                monthlyData.forEach((pt, idx) => { if (idx % Math.ceil(monthlyData.length / 6) !== 0 && idx !== monthlyData.length - 1) pt.label = ''; });
            }
            return monthlyData.length > 0 ? monthlyData : [{ label: 'N/A', value: 0 }];
        }

        if (timeFilter === 'DAY') {
            const hourlyData = Array.from({length: 24}, (_, i) => ({ label: `${i}h`, value: 0, dataPointText: '' }));
            expenseTransactions.forEach(t => { const h = parseTxDate(t.date).getHours(); hourlyData[h].value += t.amount; });
            hourlyData.forEach(pt => { if (pt.value > 0) pt.dataPointText = `₹${pt.value >= 1000 ? (pt.value/1000).toFixed(1)+'k' : pt.value.toFixed(0)}`; });
            hourlyData.forEach((pt, idx) => { if (idx % 6 !== 0 && idx !== 23) pt.label = ''; });
            return hourlyData;
        }

        let startDate = new Date(); let endDate = new Date();
        if (timeFilter === "WEEK") {
            startDate = new Date(selectedDate.getTime() - 6 * 24 * 60 * 60 * 1000); endDate = new Date(selectedDate);
        } else if (timeFilter === "MONTH") {
            startDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
            endDate = new Date(selectedDate.getFullYear(), selectedDate.getMonth() + 1, 0);
            if (endDate > new Date()) endDate = new Date(); 
        } else if (timeFilter === "CUSTOM") {
            startDate = new Date(customStart); endDate = new Date(customEnd);
        }
        startDate.setHours(0,0,0,0);
        
        const expensesByDate: Record<string, number> = {};
        expenseTransactions.forEach(t => {
            const d = parseTxDate(t.date); d.setHours(0,0,0,0);
            expensesByDate[d.toISOString()] = (expensesByDate[d.toISOString()] || 0) + t.amount;
        });

        const continuousData = []; let currentDate = new Date(startDate);
        while (currentDate <= endDate) {
            const iso = currentDate.toISOString();
            const amount = expensesByDate[iso] || 0;
            const dd = String(currentDate.getDate()).padStart(2, '0');
            const mm = String(currentDate.getMonth() + 1).padStart(2, '0');
            continuousData.push({
                label: timeFilter === 'WEEK' ? `${dd}/${mm}` : dd, 
                value: amount,
                dataPointText: amount > 0 ? `₹${amount >= 1000 ? (amount/1000).toFixed(1)+'k' : amount.toFixed(0)}` : '',
            });
            currentDate.setDate(currentDate.getDate() + 1);
        }

        if (continuousData.length > 15) {
            continuousData.forEach((pt, idx) => { if (idx % Math.ceil(continuousData.length / 6) !== 0) pt.label = ''; });
        }
        return continuousData.length > 0 ? continuousData : [{ label: 'N/A', value: 0 }];
    }, [expenseTransactions, timeFilter, selectedDate, customStart, customEnd, minDate, maxDate]);

    const chartMaxValue = useMemo(() => {
        const peak = Math.max(...trendData.map(d => d.value), 100); return peak * 1.3; 
    }, [trendData]);

    const topExpenses = useMemo(() => {
        return [...expenseTransactions].sort((a, b) => b.amount - a.amount).slice(0, topExpensesLimit);
    }, [expenseTransactions, topExpensesLimit]);

    const peakDayInfo = useMemo(() => {
        if (expenseTransactions.length === 0) return null;

        const grouped: Record<string, { total: number, transactions: Transaction[], dateStr: string }> = {};
        expenseTransactions.forEach(t => {
            const d = parseTxDate(t.date);
            const dKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; 
            if (!grouped[dKey]) grouped[dKey] = { total: 0, transactions: [], dateStr: t.date };
            grouped[dKey].total += t.amount;
            grouped[dKey].transactions.push(t);
        });

        let maxKey = Object.keys(grouped)[0];
        for (const key in grouped) {
            if (grouped[key].total > grouped[maxKey].total) maxKey = key;
        }
        
        grouped[maxKey].transactions.sort((a,b) => b.amount - a.amount);
        return grouped[maxKey];
    }, [expenseTransactions]);

    if (isLoading) {
        return (
            <View style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
                <ActivityIndicator size="large" color="#6200ee" />
            </View>
        );
    }

    const renderWealthFlow = () => {
        if (filteredTransactions.length === 0 || accounts.length === 0) return null;
        return (
            <Card style={styles.wealthCard} key="WEALTH">
                <View style={styles.wealthHeader}>
                    <Text variant="labelSmall" style={styles.wealthTitle}>PERIOD WEALTH FLOW</Text>
                    <View style={[styles.growthPill, { backgroundColor: growthPercentage >= 0 ? '#e8f5e9' : '#ffebee' }]}>
                        <MaterialCommunityIcons name={growthPercentage >= 0 ? "trending-up" : "trending-down"} size={14} color={growthPercentage >= 0 ? "#34c759" : "#ff3b30"} />
                        <Text style={[styles.growthText, { color: growthPercentage >= 0 ? "#34c759" : "#ff3b30" }]}>
                            {Math.abs(growthPercentage).toFixed(1)}%
                        </Text>
                    </View>
                </View>
                <View style={styles.wealthRow}>
                    <View style={styles.wealthCol}>
                        <Text variant="bodySmall" style={styles.wealthLabel}>Opening</Text>
                        <Text variant="titleMedium" style={styles.wealthValue}>₹{openingBalance.toFixed(0)}</Text>
                    </View>
                    <View style={styles.wealthArrowCol}>
                        <MaterialCommunityIcons name="arrow-right-thin" size={24} color="#ccc" />
                        <Text style={{fontSize: 10, color: netFlow >= 0 ? '#34c759' : '#ff3b30', fontWeight: 'bold'}}>
                            {netFlow >= 0 ? '+' : ''}{netFlow.toFixed(0)}
                        </Text>
                    </View>
                    <View style={styles.wealthColRight}>
                        <Text variant="bodySmall" style={styles.wealthLabel}>Closing</Text>
                        <Text variant="titleMedium" style={styles.wealthValue}>₹{closingBalance.toFixed(0)}</Text>
                    </View>
                </View>
            </Card>
        );
    };

    const renderSummary = () => (
        <View key="SUMMARY">
            <View style={styles.summaryGrid}>
                <Card style={[styles.gridCard, { backgroundColor: '#1C1C1E' }]}>
                    <Card.Content style={{ padding: 16 }}>
                        <Text variant="labelMedium" style={{ color: 'rgba(255,255,255,0.7)', letterSpacing: 0.5, fontWeight: 'bold' }}>NET FLOW</Text>
                        <Text variant="headlineSmall" style={{ color: '#fff', fontWeight: '900', marginTop: 4 }} numberOfLines={1} adjustsFontSizeToFit>
                            {netFlow >= 0 ? '+' : '-'}₹{Math.abs(netFlow).toFixed(0)}
                        </Text>
                    </Card.Content>
                </Card>
                <Card style={[styles.gridCard, { backgroundColor: '#fff', borderWidth: 1, borderColor: '#eee' }]}>
                    <Card.Content style={{ padding: 16 }}>
                        <Text variant="labelMedium" style={{ color: '#888', letterSpacing: 0.5, fontWeight: 'bold' }}>DAILY AVG</Text>
                        <Text variant="headlineSmall" style={{ color: '#111', fontWeight: '900', marginTop: 4 }} numberOfLines={1} adjustsFontSizeToFit>
                            ₹{dailyAverage.toFixed(0)}
                        </Text>
                    </Card.Content>
                </Card>
            </View>

            <View style={styles.rowStats}>
                <View style={styles.statBox}>
                    <View style={[styles.statIconBg, { backgroundColor: '#e8f5e9' }]}>
                        <MaterialCommunityIcons name="arrow-bottom-left" size={20} color="#34c759" />
                    </View>
                    <View style={{ marginLeft: 12, flexShrink: 1 }}>
                        <Text variant="labelSmall" style={{ color: '#888', fontWeight: 'bold' }}>INCOME</Text>
                        <Text variant="titleMedium" style={{ fontWeight: '900', color: '#111' }} numberOfLines={1}>₹{incomeTotal.toFixed(0)}</Text>
                    </View>
                </View>
                <View style={styles.statBox}>
                    <View style={[styles.statIconBg, { backgroundColor: '#ffebee' }]}>
                        <MaterialCommunityIcons name="arrow-top-right" size={20} color="#ff3b30" />
                    </View>
                    <View style={{ marginLeft: 12, flexShrink: 1 }}>
                        <Text variant="labelSmall" style={{ color: '#888', fontWeight: 'bold' }}>EXPENSE</Text>
                        <Text variant="titleMedium" style={{ fontWeight: '900', color: '#111' }} numberOfLines={1}>₹{expenseTotal.toFixed(0)}</Text>
                    </View>
                </View>
            </View>
        </View>
    );

    const renderChart = () => (
        <View key="CHART">
            <Text variant="labelSmall" style={styles.sectionTitle}>Where did your money go?</Text>
            <Card style={styles.chartCard}>
                <Card.Content style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12 }}>
                    <View style={{ flex: 0.45, alignItems: 'center' }}>
                        <PieChart 
                            data={categoryData} donut radius={55} innerRadius={35} 
                            centerLabelComponent={() => (
                                <View style={{justifyContent: 'center', alignItems: 'center'}}>
                                    <Text style={{fontSize: 9, color: '#999'}}>Total</Text>
                                    <Text style={{fontSize: 14, fontWeight: '900', color: '#333'}}>₹{expenseTotal >= 1000 ? (expenseTotal/1000).toFixed(1) + 'k' : expenseTotal.toFixed(0)}</Text>
                                </View>
                            )}
                        />
                    </View>
                    <View style={{ flex: 0.55, paddingLeft: 8 }}>
                        {categoryData.slice(0, 4).map((item, idx) => (
                            <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 4 }}>
                                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: item.color, marginRight: 8 }} />
                                <View style={{ flex: 1 }}>
                                    <Text variant="labelSmall" numberOfLines={1} style={{ color: '#555' }}>{item.text}</Text>
                                </View>
                                <Text variant="labelMedium" style={{ fontWeight: 'bold', color: '#333' }}>₹{item.value.toFixed(0)}</Text>
                            </View>
                        ))}
                    </View>
                </Card.Content>
            </Card>
        </View>
    );

    const renderTrend = () => (
        <View key="TREND">
            <Text variant="labelSmall" style={styles.sectionTitle}>
                {timeFilter === 'DAY' ? 'Hourly Spending Trend' : 'Spending Trend'}
            </Text>
            <Card style={styles.chartCard}>
                <Card.Content style={{ paddingLeft: 0, paddingRight: 16, paddingTop: 20 }}>
                    <LineChart
                        data={trendData} maxValue={chartMaxValue} color="#ff3b30" thickness={3}
                        dataPointsColor="#ff3b30" dataPointsRadius={4} textShiftY={-12} textColor="#888" textFontSize={10}
                        hideRules hideYAxisText yAxisThickness={0} xAxisThickness={0} width={width - 50} height={140} curved
                        initialSpacing={20} endSpacing={20} areaChart startFillColor="rgba(255, 59, 48, 0.2)" endFillColor="rgba(255, 59, 48, 0.0)"
                    />
                </Card.Content>
            </Card>
        </View>
    );

    const renderPeakDay = () => {
        if (!peakDayInfo || timeFilter === 'DAY') return null;
        return (
            <View key="PEAK_DAY" style={{ marginBottom: 24 }}>
                <Text variant="labelSmall" style={styles.sectionTitle}>Highest Spend Day</Text>
                <Card style={[styles.chartCard, { marginBottom: 0, overflow: 'hidden' }]}>
                    <View style={{ backgroundColor: '#ffebee', padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <View>
                            <Text style={{ color: '#ff3b30', fontWeight: 'bold', fontSize: 12, textTransform: 'uppercase' }}>{formatDateStr(peakDayInfo.dateStr)}</Text>
                            <Text style={{ color: '#ff3b30', fontWeight: '900', fontSize: 24 }}>₹{peakDayInfo.total.toFixed(0)}</Text>
                        </View>
                        <MaterialCommunityIcons name="alert-decagram-outline" size={36} color="#ff3b30" style={{ opacity: 0.5 }} />
                    </View>
                    <Card.Content style={{ padding: 0 }}>
                        {peakDayInfo.transactions.map((t, idx) => {
                            const cat = categories.find(c => c.id === t.category_id);
                            return (
                                <View key={t.id}>
                                    <List.Item
                                        title={t.title}
                                        description={cat?.name || 'Uncategorized'}
                                        titleStyle={{ fontSize: 14, fontWeight: '700', color: '#333' }}
                                        descriptionStyle={{ fontSize: 11, color: '#888' }}
                                        style={{ paddingVertical: 6, paddingHorizontal: 16 }}
                                        left={() => (
                                          <View style={[styles.transactionIconBox, { backgroundColor: cat?.color ? cat.color + '15' : '#f0f0f0' }]}>
                                              <MaterialCommunityIcons name={(cat?.icon || "receipt") as any} size={18} color={cat?.color || "#999"} />
                                          </View>
                                        )}
                                        right={() => <Text style={{ alignSelf: 'center', fontWeight: '900', color: '#ff3b30', fontSize: 14 }}>-₹{t.amount.toFixed(0)}</Text>}
                                    />
                                    {idx < peakDayInfo.transactions.length - 1 && <Divider style={{ marginLeft: 64, backgroundColor: '#f0f0f0' }} />}
                                </View>
                            );
                        })}
                    </Card.Content>
                </Card>
            </View>
        );
    };

    const renderTopExpenses = () => (
        <View key="TOP_EXPENSES">
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingHorizontal: 4 }}>
                <Text variant="labelSmall" style={styles.sectionTitleNoPad}>Top Expenses</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Text style={{fontSize: 10, color: '#888', marginRight: 4, fontWeight: 'bold'}}>SHOW:</Text>
                    {[5, 10, 20].map(val => (
                        <TouchableOpacity 
                            key={val} 
                            onPress={() => setTopExpensesLimit(val)}
                            style={{ 
                                backgroundColor: topExpensesLimit === val ? '#6200ee' : '#f0f0f0',
                                paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10, marginLeft: 4
                            }}
                        >
                            <Text style={{ fontSize: 10, fontWeight: 'bold', color: topExpensesLimit === val ? '#fff' : '#666' }}>
                                {val}
                            </Text>
                        </TouchableOpacity>
                    ))}
                </View>
            </View>
            <Card style={styles.listCard}>
                {topExpenses.length === 0 ? (
                    <Text style={{ padding: 16, textAlign: 'center', color: '#999' }}>No expenses to show.</Text>
                ) : (
                    topExpenses.map((t, index) => {
                        const cat = categories.find(c => c.id === t.category_id);
                        return (
                            <View key={t.id}>
                                <List.Item
                                    title={t.title} titleStyle={{ fontSize: 14, fontWeight: '700', color: '#333' }}
                                    description={`${formatDateStr(t.date)} • ${cat?.name || 'Uncategorized'}`} 
                                    descriptionStyle={{ fontSize: 11, color: '#888' }}
                                    style={{ paddingVertical: 6, paddingHorizontal: 12 }}
                                    left={() => (
                                      <View style={[styles.transactionIconBox, { backgroundColor: cat?.color ? cat.color + '15' : '#f0f0f0' }]}>
                                          <MaterialCommunityIcons name={(cat?.icon || "receipt") as any} size={18} color={cat?.color || "#999"} />
                                      </View>
                                    )}
                                    right={() => <Text style={{ alignSelf: 'center', fontWeight: '900', color: '#ff3b30', fontSize: 14 }}>-₹{t.amount.toFixed(0)}</Text>}
                                />
                                {index < topExpenses.length - 1 && <Divider style={{ marginLeft: 56, backgroundColor: '#f0f0f0' }} />}
                            </View>
                        );
                    })
                )}
            </Card>
        </View>
    );

    return (
        <View style={styles.container}>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                
                <View style={styles.subHeaderArea}>
                    <Text style={styles.subHeaderText}>Your Analytics</Text>
                    <TouchableOpacity activeOpacity={0.7} style={styles.editLayoutBtnSmall} onPress={() => setIsEditingLayout(true)}>
                        <MaterialCommunityIcons name="tune-variant" size={14} color="#6200ee" />
                        <Text style={styles.editLayoutText}>Edit Layout</Text>
                    </TouchableOpacity>
                </View>

                {/* FILTERS (Always Sticky at Top) */}
                <View style={[styles.filterSection, { paddingHorizontal: 16 }]}>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
                        {(['ALL', 'MONTH', 'WEEK', 'DAY', 'CUSTOM'] as TimeFilter[]).map((type) => (
                            <Chip key={type} selected={timeFilter === type} onPress={() => handleTimeFilterChange(type)}
                                style={[styles.filterChip, timeFilter === type && { backgroundColor: '#6200ee' }]}
                                textStyle={[styles.filterChipText, timeFilter === type && { color: '#fff' }]}>
                                {type === 'ALL' ? 'All Time' : type.charAt(0) + type.slice(1).toLowerCase()}
                            </Chip>
                        ))}
                    </View>

                    {timeFilter === 'ALL' && (
                        <View style={{ alignItems: 'center', marginBottom: 8 }}>
                            <Text variant="labelMedium" style={{ color: '#666', fontWeight: '500' }}>
                                Showing lifetime analytics ({filteredTransactions.length} transactions)
                            </Text>
                        </View>
                    )}

                    {['DAY', 'WEEK', 'MONTH'].includes(timeFilter) && (
                        <View style={styles.dateControlRow}>
                            <IconButton icon="chevron-left" size={20} iconColor={isPrevDisabled ? "#ccc" : "#333"} disabled={isPrevDisabled} onPress={() => shiftPeriod(-1)} style={{ margin: 0 }} />
                            <Text variant="labelLarge" style={{ fontWeight: 'bold', width: 150, textAlign: 'center', color: '#333' }} numberOfLines={1} adjustsFontSizeToFit>
                                {getPeriodLabel()}
                            </Text>
                            <IconButton icon="chevron-right" size={20} iconColor={isNextDisabled ? "#ccc" : "#333"} disabled={isNextDisabled} onPress={() => shiftPeriod(1)} style={{ margin: 0 }} />
                        </View>
                    )}

                    {timeFilter === 'CUSTOM' && (
                      <View style={styles.customDateRow}>
                        <Button mode="outlined" compact onPress={() => setShowStartPicker(true)} textColor="#333" style={styles.customDateBtn}>{formatDateStr(customStart.toISOString())}</Button>
                        <Text style={{alignSelf: 'center', marginHorizontal: 8, color: '#888'}}>to</Text>
                        <Button mode="outlined" compact onPress={() => setShowEndPicker(true)} textColor="#333" style={styles.customDateBtn}>{formatDateStr(customEnd.toISOString())}</Button>
                      </View>
                    )}
                </View>

                {filteredTransactions.length === 0 ? (
                    <View style={styles.emptyStateContainer}>
                        <View style={styles.emptyIconCircle}>
                            <MaterialCommunityIcons name="chart-pie-outline" size={48} color="#ccc" />
                        </View>
                        <Text variant="titleMedium" style={styles.emptyStateTitle}>No Data Found</Text>
                        <Text variant="bodyMedium" style={styles.emptyStateText}>
                            {transactions.length > 0 && timeFilter !== 'ALL'
                                ? `No transactions found for the selected ${timeFilter.toLowerCase()} period, but you have ${transactions.length} total transaction${transactions.length === 1 ? '' : 's'} recorded.`
                                : 'There are no transactions logged for this specific time period.'}
                        </Text>
                        {transactions.length > 0 && timeFilter !== 'ALL' && (
                            <Button
                                mode="contained"
                                onPress={() => handleTimeFilterChange('ALL')}
                                style={{ marginTop: 16, backgroundColor: '#6200ee' }}
                                textColor="#fff"
                            >
                                View All Time ({transactions.length})
                            </Button>
                        )}
                    </View>
                ) : (
                    <View style={{ paddingHorizontal: 16 }}>
                        {/* DYNAMIC LAYOUT ENGINE */}
                        {layout.filter(w => w.visible).map(widget => {
                            switch(widget.id) {
                                case 'WEALTH': return renderWealthFlow();
                                case 'SUMMARY': return renderSummary();
                                case 'CHART': return renderChart();
                                case 'TREND': return renderTrend();
                                case 'PEAK_DAY': return renderPeakDay();
                                case 'TOP_EXPENSES': return renderTopExpenses();
                                default: return null;
                            }
                        })}
                    </View>
                )}
                
                <View style={{ height: 60 }} />
                
                {showStartPicker && ( <DateTimePicker value={customStart} mode="date" display="default" onValueChange={(e: any, date?: Date) => { setShowStartPicker(false); if (date) setCustomStart(date); }} onDismiss={() => setShowStartPicker(false)} /> )}
                {showEndPicker && ( <DateTimePicker value={customEnd} mode="date" display="default" onValueChange={(e: any, date?: Date) => { setShowEndPicker(false); if (date) setCustomEnd(date); }} onDismiss={() => setShowEndPicker(false)} /> )}
            </ScrollView>

            {/* EDIT LAYOUT MODAL */}
            <Modal visible={isEditingLayout} animationType="fade" transparent={true} onRequestClose={() => setIsEditingLayout(false)}>
                <GestureHandlerRootView style={{ flex: 1 }}>
                    <Pressable style={styles.modalBackdrop} onPress={() => setIsEditingLayout(false)} />
                    <View style={styles.bottomSheetContainer}>
                        <View style={styles.modalHandleBar} />
                        <View style={styles.editLayoutHeader}>
                            <Text variant="titleMedium" style={{ fontWeight: 'bold' }}>Customize Analytics</Text>
                            <Text variant="labelSmall" style={{ color: '#666', marginTop: 2 }}>Drag to reorder. Toggle to hide sections.</Text>
                        </View>
                        
                        <View style={{ height: 350 }}>
                            <DraggableFlatList
                                data={layout}
                                onDragEnd={({ data }) => setLayout(data)}
                                keyExtractor={(item) => item.id}
                                showsVerticalScrollIndicator={false}
                                renderItem={({ item, drag, isActive }) => (
                                    <ScaleDecorator>
                                        <View style={[styles.editRow, isActive && { backgroundColor: '#f0f0f0', transform: [{ scale: 1.02 }] }]}>
                                            <TouchableOpacity onLongPress={drag} style={styles.dragHandle}>
                                                <MaterialCommunityIcons name="drag-horizontal" size={24} color="#ccc" />
                                            </TouchableOpacity>
                                            <Text style={{ flex: 1, fontSize: 14, color: '#333', fontWeight: '500', marginRight: 8 }} numberOfLines={1}>
                                                {item.title}
                                            </Text>
                                            <Switch
                                                value={item.visible}
                                                color="#6200ee"
                                                onValueChange={(val) => {
                                                    const newLayout = layout.map(w => w.id === item.id ? { ...w, visible: val } : w);
                                                    setLayout(newLayout);
                                                }}
                                            />
                                        </View>
                                    </ScaleDecorator>
                                )}
                            />
                        </View>
                        <Button mode="contained" buttonColor="#333" style={{ marginTop: 12, borderRadius: 8 }} onPress={() => setIsEditingLayout(false)}>
                            Done
                        </Button>
                    </View>
                </GestureHandlerRootView>
            </Modal>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#f8f9fa' },
    subHeaderArea: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
    subHeaderText: { color: '#888', fontWeight: 'bold', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1 },
    editLayoutBtnSmall: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f0e6ff', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12 },
    editLayoutText: { marginLeft: 4, color: '#6200ee', fontWeight: 'bold', fontSize: 12 },

    filterSection: { paddingTop: 8, paddingBottom: 8 },
    filterChip: { backgroundColor: '#f0f0f0', borderRadius: 8 },
    filterChipText: { color: '#555', fontSize: 12, fontWeight: 'bold' },
    
    dateControlRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginBottom: 16, backgroundColor: '#fff', borderRadius: 16, alignSelf: 'center', paddingHorizontal: 8, elevation: 1 },
    customDateRow: { flexDirection: 'row', marginBottom: 16, justifyContent: 'center', gap: 8 },
    customDateBtn: { borderRadius: 8, backgroundColor: '#fff', borderColor: '#ccc', flex: 1 },

    wealthCard: { backgroundColor: '#fff', borderRadius: 20, padding: 16, marginBottom: 20, elevation: 1, borderWidth: 1, borderColor: '#eee' },
    wealthHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
    wealthTitle: { color: '#888', fontWeight: 'bold', letterSpacing: 0.5 },
    growthPill: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 12 },
    growthText: { fontSize: 11, fontWeight: 'bold', marginLeft: 4 },
    wealthRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    wealthCol: { flex: 1 },
    wealthArrowCol: { flex: 0.5, alignItems: 'center', justifyContent: 'center' },
    wealthColRight: { flex: 1, alignItems: 'flex-end' },
    wealthLabel: { color: '#888', marginBottom: 2 },
    wealthValue: { fontWeight: '900', color: '#111', fontSize: 18 },

    summaryGrid: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
    gridCard: { flex: 1, borderRadius: 20, elevation: 1 },
    
    rowStats: { flexDirection: 'row', backgroundColor: '#fff', borderRadius: 20, padding: 16, marginBottom: 24, elevation: 1 },
    statBox: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
    statIconBg: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    
    sectionTitle: { fontWeight: 'bold', color: '#888', marginBottom: 8, marginLeft: 4, letterSpacing: 0.5, textTransform: 'uppercase' },
    sectionTitleNoPad: { color: '#888', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: 0.5 },
    chartCard: { backgroundColor: '#fff', borderRadius: 20, marginBottom: 24, elevation: 1, overflow: 'visible' },
    
    listCard: { backgroundColor: '#fff', borderRadius: 20, marginBottom: 24, overflow: 'hidden', elevation: 1 },
    transactionIconBox: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginRight: 10, alignSelf: 'center' },
    
    emptyStateContainer: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', borderRadius: 20, padding: 32, marginTop: 12, elevation: 1, marginHorizontal: 16 },
    emptyIconCircle: { width: 80, height: 80, borderRadius: 40, backgroundColor: '#f5f5f5', alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
    emptyStateTitle: { fontWeight: 'bold', color: '#333', marginBottom: 8 },
    emptyStateText: { textAlign: 'center', color: '#888', marginBottom: 4, lineHeight: 22 },

    modalBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.5)' },
    bottomSheetContainer: { marginTop: 'auto', backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, elevation: 5 },
    modalHandleBar: { width: 40, height: 4, backgroundColor: '#ddd', borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
    editLayoutHeader: { marginBottom: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: '#f0f0f0' },
    editRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, backgroundColor: '#fff', borderRadius: 12, paddingHorizontal: 8, marginBottom: 4 },
    dragHandle: { paddingRight: 12, paddingVertical: 4, justifyContent: 'center' }
});