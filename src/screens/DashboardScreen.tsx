// src/screens/DashboardScreen.tsx
import React, { useState, useCallback, useMemo } from "react";
import { View, StyleSheet, ScrollView, Alert } from "react-native";
import {
  Text,
  Card,
  FAB,
  Button,
  List,
  Divider,
  SegmentedButtons,
} from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
import { PieChart } from "react-native-gifted-charts";
import { useDatabase } from "../context/DatabaseContext";
import { getAccounts, getAllTransactions, setupTestAccount, deleteTransaction } from '../database/services';
import { IconButton } from 'react-native-paper';
import { Account, Transaction } from "../types/database";

type TimeFilter = "DAY" | "WEEK" | "MONTH";
type AccountFilter = "ALL" | "CASH" | "BANK";

export default function DashboardScreen({ navigation }: any) {
  const { isDbReady } = useDatabase();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);

  // Filter States
  const [timeFilter, setTimeFilter] = useState<TimeFilter>("MONTH");
  const [accountFilter, setAccountFilter] = useState<AccountFilter>("ALL");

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
    setAccounts(fetchedAccounts);
    setTransactions(fetchedTransactions);
  };

  useFocusEffect(
    useCallback(() => {
      loadDashboardData();
    }, [isDbReady]),
  );

  const handleCreateTestAccount = async () => {
    await setupTestAccount();
    await loadDashboardData();
  };

  // Calculate Static Balances for Header
  const cashBalance = accounts
    .filter((a) => a.type === "CASH")
    .reduce((sum, a) => sum + a.balance, 0);
  const bankBalance = accounts
    .filter((a) => a.type === "BANK")
    .reduce((sum, a) => sum + a.balance, 0);

  // Apply Dynamic Filters for Analysis
  const { filteredTransactions, incomeTotal, expenseTotal, dailyAverage } =
    useMemo(() => {
      const now = new Date();

      const filtered = transactions.filter((t) => {
        const tDate = new Date(t.date);

        // 1. Account Filter
        if (accountFilter !== "ALL") {
          const account = accounts.find((a) => a.id === t.account_id);
          if (!account || account.type !== accountFilter) return false;
        }

        // 2. Time Filter
        if (timeFilter === "DAY") {
          return tDate.toDateString() === now.toDateString();
        } else if (timeFilter === "WEEK") {
          const oneWeekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
          return tDate >= oneWeekAgo;
        } else if (timeFilter === "MONTH") {
          return (
            tDate.getMonth() === now.getMonth() &&
            tDate.getFullYear() === now.getFullYear()
          );
        }
        return true;
      });

      const income = filtered
        .filter((t) => t.type === "INCOME")
        .reduce((sum, t) => sum + t.amount, 0);
      const expense = filtered
        .filter((t) => t.type === "EXPENSE")
        .reduce((sum, t) => sum + t.amount, 0);

      // Calculate Average
      let daysDivisor = 1;
      if (timeFilter === "WEEK") daysDivisor = 7;
      if (timeFilter === "MONTH") {
        // Get total days in the current month
        daysDivisor = new Date(
          now.getFullYear(),
          now.getMonth() + 1,
          0,
        ).getDate();
      }
      const average = expense / daysDivisor;

      return {
        filteredTransactions: filtered,
        incomeTotal: income,
        expenseTotal: expense,
        dailyAverage: average,
      };
    }, [transactions, accounts, timeFilter, accountFilter]);

  const chartData = [
    {
      value: expenseTotal > 0 ? expenseTotal : 1,
      color: "#ff3b30",
      text: "Expense",
    },
    {
      value: incomeTotal > 0 ? incomeTotal : 1,
      color: "#34c759",
      text: "Income",
    },
  ];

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
        {/* Side-by-Side Balance Header */}
        <View style={styles.balanceRow}>
          <Card style={[styles.balanceCard, { backgroundColor: "#6200ee" }]}>
            <Card.Content>
              <Text variant="labelLarge" style={styles.balanceLabel}>
                Main Bank
              </Text>
              <Text variant="headlineSmall" style={styles.balanceAmount}>
                ${bankBalance.toFixed(2)}
              </Text>
            </Card.Content>
          </Card>
          <Card style={[styles.balanceCard, { backgroundColor: "#03dac6" }]}>
            <Card.Content>
              <Text variant="labelLarge" style={styles.balanceLabelDark}>
                Cash
              </Text>
              <Text variant="headlineSmall" style={styles.balanceAmountDark}>
                ${cashBalance.toFixed(2)}
              </Text>
            </Card.Content>
          </Card>
        </View>

        <Button 
            mode="text" 
            icon="plus" 
            onPress={() => navigation.navigate('AddAccount')}
            style={{ marginHorizontal: 16, marginBottom: 8 }}
        >
            Add New Account
        </Button>

        {accounts.length === 0 ? (
          <Card style={styles.emptyCard}>
            <Card.Content>
              <Text variant="bodyLarge" style={styles.emptyText}>
                No accounts found. Create one to start tracking.
              </Text>
              <Button
                mode="contained"
                onPress={handleCreateTestAccount}
                style={styles.testBtn}
              >
                Generate Test Accounts
              </Button>
            </Card.Content>
          </Card>
        ) : (
          <>
            {/* Analytical Filters */}
            <View style={styles.filterContainer}>
              <SegmentedButtons
                value={accountFilter}
                onValueChange={(val) => setAccountFilter(val as AccountFilter)}
                buttons={[
                  { value: "ALL", label: "All" },
                  { value: "BANK", label: "Bank" },
                  { value: "CASH", label: "Cash" },
                ]}
                style={styles.segment}
                density="small"
              />
              <SegmentedButtons
                value={timeFilter}
                onValueChange={(val) => setTimeFilter(val as TimeFilter)}
                buttons={[
                  { value: "DAY", label: "Day" },
                  { value: "WEEK", label: "Week" },
                  { value: "MONTH", label: "Month" },
                ]}
                style={styles.segment}
                density="small"
              />
            </View>

            {/* Chart & Averages */}
            <Card style={styles.chartCard}>
              <Card.Content style={styles.chartContainer}>
                <View style={styles.chartHeader}>
                  <Text variant="titleMedium">Analysis</Text>
                  <Text variant="bodySmall" style={styles.avgText}>
                    Avg Expense: ${dailyAverage.toFixed(2)} / day
                  </Text>
                </View>

                {incomeTotal > 0 || expenseTotal > 0 ? (
                  <PieChart
                    data={chartData}
                    donut
                    radius={70}
                    innerRadius={45}
                    showText
                    textColor="black"
                    textSize={10}
                  />
                ) : (
                  <Text variant="bodyMedium" style={styles.noDataText}>
                    No activity in selected period.
                  </Text>
                )}
              </Card.Content>
            </Card>

            {/* Filtered Activity List */}
            <Text variant="titleMedium" style={styles.sectionTitle}>
              Activity ({timeFilter})
            </Text>
            <Card style={styles.listCard}>
              {filteredTransactions.length === 0 ? (
                <Card.Content>
                  <Text variant="bodyMedium" style={styles.noDataText}>
                    No transactions match filters.
                  </Text>
                </Card.Content>
              ) : (
                filteredTransactions.map((t, index) => (
                  <View key={t.id}>
                    <List.Item
                      title={t.title}
                      description={formatDate(t.date)} // Updated format
                      right={() => (
                        <Text
                          style={[
                            styles.transactionAmount,
                            {
                              color:
                                t.type === "EXPENSE" ? "#ff3b30" : "#34c759",
                            },
                          ]}
                        >
                          {t.type === "EXPENSE" ? "-" : "+"}$
                          {t.amount.toFixed(2)}
                        </Text>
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

      <FAB
        icon="plus"
        style={styles.fab}
        onPress={() => navigation.navigate("AddTransaction")}
        label="Add"
      />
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
  chartCard: {
    marginHorizontal: 16,
    marginBottom: 16,
    backgroundColor: "#fff",
  },
  chartContainer: { alignItems: "center", paddingVertical: 10 },
  chartHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    width: "100%",
    marginBottom: 16,
    gap: 10,
  },
  avgText: {
    color: "#ff3b30",
    fontWeight: "bold",
    flexShrink: 1, // Allows text to wrap within its container safely
    textAlign: "right",
    lineHeight: 22, // Prevents bottom descenders (like 'y') from being cut
  },
  noDataText: { color: "#999", fontStyle: "italic", marginVertical: 20 },
  sectionTitle: { marginHorizontal: 16, marginBottom: 8, fontWeight: "bold" },
  listCard: { marginHorizontal: 16, marginBottom: 16, backgroundColor: "#fff" },
  transactionAmount: {
    alignSelf: "center",
    fontWeight: "bold",
    fontSize: 16,
    marginRight: 10,
  },
  bottomPadding: { height: 80 },
  fab: {
    position: "absolute",
    margin: 16,
    right: 0,
    bottom: 0,
    backgroundColor: "#6200ee",
  },
});
