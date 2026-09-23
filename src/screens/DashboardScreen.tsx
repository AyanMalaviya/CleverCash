// src/screens/DashboardScreen.tsx
import React, { useState, useCallback, useMemo } from "react";
import { View, StyleSheet, ScrollView, Alert } from "react-native";
import { Text, Card, FAB, Button, List, Divider, SegmentedButtons, IconButton } from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
import { PieChart } from "react-native-gifted-charts";
import DateTimePicker from '@react-native-community/datetimepicker';
import { useDatabase } from "../context/DatabaseContext";
import { getAccounts, getAllTransactions, setupTestAccount, deleteTransaction, getCategories } from '../database/services';
import { Account, Transaction, Category } from "../types/database";

type TimeFilter = "DAY" | "WEEK" | "MONTH" | "CUSTOM";
type AccountFilter = "ALL" | "CASH" | "BANK";

export default function DashboardScreen({ navigation }: any) {
  const { isDbReady } = useDatabase();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  // Filters
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("MONTH");
  const [accountFilter, setAccountFilter] = useState<AccountFilter>("ALL");
  
  // Custom Date States
  const [customStart, setCustomStart] = useState(new Date());
  const [customEnd, setCustomEnd] = useState(new Date());
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);

  const formatDate = (dateString: string) => {
    const d = new Date(dateString);
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const yyyy = d.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  };

  const loadDashboardData = async () => {
    if (!isDbReady) return;
    const fetchedAccounts = await getAccounts();
    const fetchedTransactions = await getAllTransactions();
    const fetchedCategories = await getCategories();
    
    setAccounts(fetchedAccounts);
    setTransactions(fetchedTransactions);
    setCategories(fetchedCategories);
  };

  useFocusEffect(
    useCallback(() => {
      loadDashboardData();
    }, [isDbReady])
  );

  const cashBalance = accounts.filter((a) => a.type === "CASH").reduce((sum, a) => sum + a.balance, 0);
  const bankBalance = accounts.filter((a) => a.type === "BANK").reduce((sum, a) => sum + a.balance, 0);

  // Apply Dynamic Filters for Analysis
  const filteredTransactions = useMemo(() => {
    const now = new Date();

    return transactions.filter((t) => {
      const tDate = new Date(t.date);

      if (accountFilter !== "ALL") {
        const account = accounts.find((a) => a.id === t.account_id);
        if (!account || account.type !== accountFilter) return false;
      }

      if (timeFilter === "DAY") {
        return tDate.toDateString() === now.toDateString();
      } else if (timeFilter === "WEEK") {
        const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
        return tDate >= oneWeekAgo;
      } else if (timeFilter === "MONTH") {
        return tDate.getMonth() === now.getMonth() && tDate.getFullYear() === now.getFullYear();
      } else if (timeFilter === "CUSTOM") {
        const start = new Date(customStart);
        start.setHours(0, 0, 0, 0);
        const end = new Date(customEnd);
        end.setHours(23, 59, 59, 999);
        return tDate >= start && tDate <= end;
      }
      return true;
    });
  }, [transactions, accounts, timeFilter, accountFilter, customStart, customEnd]);

  // Generate Category Pie Chart Data dynamically
  const categoryChartData = useMemo(() => {
    const expenseTxs = filteredTransactions.filter((t) => t.type === "EXPENSE");
    const totals: Record<string, number> = {};
    
    expenseTxs.forEach((t) => {
      const catId = t.category_id ? t.category_id.toString() : 'uncategorized';
      totals[catId] = (totals[catId] || 0) + t.amount;
    });

    const data = Object.keys(totals).map(catId => {
      if (catId === 'uncategorized') return { value: totals[catId], color: '#999', text: 'Other' };
      const cat = categories.find(c => c.id.toString() === catId);
      return {
        value: totals[catId],
        color: cat?.color || '#999',
        text: cat?.name || 'Other'
      };
    });

    return data.sort((a, b) => b.value - a.value); // Sort largest expenses first
  }, [filteredTransactions, categories]);

  const handleDeleteTransaction = (id: number) => {
    Alert.alert("Delete Transaction", "Are you sure? This will adjust your balance.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
          await deleteTransaction(id);
          await loadDashboardData();
      }}
    ]);
  };

  return (
    <View style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        <View style={styles.balanceRow}>
          <Card style={[styles.balanceCard, { backgroundColor: "#6200ee" }]}>
            <Card.Content>
              <Text variant="labelLarge" style={styles.balanceLabel}>Main Bank</Text>
              <Text variant="headlineSmall" style={styles.balanceAmount}>₹{bankBalance.toFixed(2)}</Text>
            </Card.Content>
          </Card>
          <Card style={[styles.balanceCard, { backgroundColor: "#03dac6" }]}>
            <Card.Content>
              <Text variant="labelLarge" style={styles.balanceLabelDark}>Cash</Text>
              <Text variant="headlineSmall" style={styles.balanceAmountDark}>₹{cashBalance.toFixed(2)}</Text>
            </Card.Content>
          </Card>
        </View>
        <Button 
            mode="outlined" 
            icon="swap-horizontal" 
            onPress={() => navigation.navigate('AddTransfer')}
            style={{ marginHorizontal: 16, marginBottom: 16 }}
        >
            Transfer Money
        </Button>
        <Button mode="text" icon="plus" onPress={() => navigation.navigate('AddAccount')} style={{ marginHorizontal: 16, marginBottom: 8 }}>
            Add New Account
        </Button>
        

        {accounts.length === 0 ? (
          <Card style={styles.emptyCard}>
            <Card.Content>
              <Text variant="bodyLarge" style={styles.emptyText}>No accounts found. Create one to start tracking.</Text>
              <Button mode="contained" onPress={async () => { await setupTestAccount(); await loadDashboardData(); }} style={styles.testBtn}>Generate Test Accounts</Button>
            </Card.Content>
          </Card>
        ) : (
          <>
            <View style={styles.filterContainer}>
              <SegmentedButtons
                value={accountFilter}
                onValueChange={(val) => setAccountFilter(val as AccountFilter)}
                buttons={[ { value: "ALL", label: "All" }, { value: "BANK", label: "Bank" }, { value: "CASH", label: "Cash" } ]}
                style={styles.segment} density="small"
              />
              <SegmentedButtons
                value={timeFilter}
                onValueChange={(val) => setTimeFilter(val as TimeFilter)}
                buttons={[ { value: "DAY", label: "Day" }, { value: "WEEK", label: "Week" }, { value: "MONTH", label: "Month" }, { value: "CUSTOM", label: "Dates" } ]}
                style={styles.segment} density="small"
              />
            </View>

            {/* Custom Date Pickers rendering */}
            {timeFilter === 'CUSTOM' && (
              <View style={styles.customDateRow}>
                <Button mode="outlined" onPress={() => setShowStartPicker(true)} style={{flex: 1}}>
                  {formatDate(customStart.toISOString())}
                </Button>
                <Text style={{alignSelf: 'center', marginHorizontal: 8}}>to</Text>
                <Button mode="outlined" onPress={() => setShowEndPicker(true)} style={{flex: 1}}>
                  {formatDate(customEnd.toISOString())}
                </Button>
              </View>
            )}

            {showStartPicker && (
                <DateTimePicker value={customStart} mode="date" display="default" onValueChange={(e, date) => { setShowStartPicker(false); if (date) setCustomStart(date); }} onDismiss={() => setShowStartPicker(false)} />
            )}
            {showEndPicker && (
                <DateTimePicker value={customEnd} mode="date" display="default" onValueChange={(e, date) => { setShowEndPicker(false); if (date) setCustomEnd(date); }} onDismiss={() => setShowEndPicker(false)} />
            )}

            <Card style={styles.chartCard}>
              <Card.Content style={styles.chartContainer}>
                <Text variant="titleMedium" style={{ marginBottom: 16, alignSelf: 'flex-start' }}>Category Breakdown</Text>
                {categoryChartData.length > 0 ? (
                  <PieChart data={categoryChartData} donut radius={70} innerRadius={45} showText textColor="white" textSize={10} textBackgroundColor="rgba(0,0,0,0.5)" textBackgroundRadius={12} />
                ) : (
                  <Text variant="bodyMedium" style={styles.noDataText}>No expenses to chart in this period.</Text>
                )}
              </Card.Content>
            </Card>

            <Text variant="titleMedium" style={styles.sectionTitle}>Filtered Activity</Text>
            <Card style={styles.listCard}>
              {filteredTransactions.length === 0 ? (
                <Card.Content><Text variant="bodyMedium" style={styles.noDataText}>No transactions match filters.</Text></Card.Content>
              ) : (
                filteredTransactions.map((t, index) => (
                  <View key={t.id}>
                    <List.Item
                      title={t.title}
                      description={formatDate(t.date)}
                      right={() => (
                        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                          <Text style={[styles.transactionAmount, { color: t.type === 'EXPENSE' ? '#ff3b30' : '#34c759' }]}>
                              {t.type === 'EXPENSE' ? '-' : '+'}₹{t.amount.toFixed(2)}
                          </Text>
                          <IconButton icon="pencil-outline" iconColor="#6200ee" size={20} onPress={() => navigation.navigate('AddTransaction', { transactionToEdit: t })} />
                          <IconButton icon="trash-can-outline" iconColor="#ff3b30" size={20} onPress={() => handleDeleteTransaction(t.id)} />
                      </View>
                      )}
                    />
                    {index < filteredTransactions.length - 1 && <Divider />}
                  </View>
                ))
              )}
            </Card>
          </>
        )}
        <View style={styles.bottomPadding} />
      </ScrollView>
      <FAB icon="plus" style={styles.fab} onPress={() => navigation.navigate("AddTransaction")} label="Add" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#f5f5f5" },
  balanceRow: { flexDirection: "row", padding: 16, gap: 12 },
  balanceCard: { flex: 1 },
  balanceLabel: { color: "#e0e0e0", marginBottom: 4 },
  balanceAmount: { color: "#ffffff", fontWeight: "bold" },
  balanceLabelDark: { color: "#333", marginBottom: 4 },
  balanceAmountDark: { color: "#000", fontWeight: "bold" },
  emptyCard: { marginHorizontal: 16, marginTop: 10 },
  emptyText: { textAlign: "center", marginBottom: 16, color: "#666" },
  testBtn: { alignSelf: "center" },
  filterContainer: { paddingHorizontal: 16, marginBottom: 16, gap: 10 },
  segment: { flex: 1 },
  customDateRow: { flexDirection: 'row', paddingHorizontal: 16, marginBottom: 16, justifyContent: 'center' },
  chartCard: { marginHorizontal: 16, marginBottom: 16, backgroundColor: "#fff" },
  chartContainer: { alignItems: "center", paddingVertical: 10 },
  noDataText: { color: "#999", fontStyle: "italic", marginVertical: 20 },
  sectionTitle: { marginHorizontal: 16, marginBottom: 8, fontWeight: "bold" },
  listCard: { marginHorizontal: 16, marginBottom: 16, backgroundColor: "#fff" },
  transactionAmount: { alignSelf: "center", fontWeight: "bold", fontSize: 16, marginRight: 10 },
  bottomPadding: { height: 80 },
  fab: { position: "absolute", margin: 16, right: 0, bottom: 0, backgroundColor: "#6200ee" },
});